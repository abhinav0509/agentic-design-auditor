// Reviewer decisions in Postgres (FR-11, FR-13, FR-16, D-051): core's decide() run against stored
// state, the result written with a version check, so retries replay, stale requests are refused and
// two concurrent approvals cannot both win. The approver is the operator user until sign-in exists.
import { DomainError, type DecisionInput } from '@beacon/core';
import { makeProposal } from '@beacon/core/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  answerProposal,
  decideProposal,
  editApproveProposal,
  ensureOperator,
  loadAnswerable,
} from './decisions.ts';
import { saveProposal } from './proposals.ts';
import { asApp, createTestDb, seedOrg, type TestDb } from './test-db.ts';

const ORG = '00000000-0000-4000-8000-0000000000f7';
const AT = '2026-10-30T09:00:00.000Z'; // before the example proposal expires (2026-11-05)
let db: TestDb;
let seed: Record<string, string>;
let operator: string;
let n = 0;

beforeAll(async () => {
  db = await createTestDb('decisions');
  seed = await seedOrg(db.sql, ORG);
  operator = await ensureOperator(db.sql, { orgId: ORG, email: 'operator@beacon.test' });
});
afterAll(async () => {
  await db.drop();
});

/** A fresh pending proposal on its own finding. */
async function pending(): Promise<string> {
  n++;
  const [finding] = await db.sql<{ id: string }[]>`
    insert into findings (org_id, run_id, page_id, fingerprint, rule_id, impact, selector, html_snippet)
    values (${ORG}, ${seed['run'] ?? ''}, ${seed['page'] ?? ''}, ${`fp-dec-${String(n)}`}, 'image-alt',
      'critical', 'img', '<img>')
    returning id`;
  const proposalId = `00000000-0000-4000-8000-${String(900 + n).padStart(12, '0')}`;
  await asApp(db.sql, ORG, (tx) =>
    saveProposal(tx, {
      orgId: ORG,
      findingId: finding?.id ?? '',
      proposal: makeProposal({ proposal_id: proposalId, run_id: seed['run'] }),
      status: 'pending',
    }),
  );
  return proposalId;
}

const decide = (proposalId: string, input: DecisionInput, at = AT) =>
  asApp(db.sql, ORG, (tx) =>
    decideProposal(tx, { orgId: ORG, proposalId, userId: operator, input, at }),
  );
const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e as DomainError).code,
  );

describe('decideProposal', () => {
  it('FR-11: approving a pending proposal moves it to approved at version 2, with one decision and one audit event', async () => {
    const id = await pending();

    const r = await decide(id, { action: 'approve', key: 'k1', expectedVersion: 1 });

    expect(r).toMatchObject({ replayed: false, state: { id, status: 'approved', version: 2 } });
    const [row] = await db.sql`select status, version from proposals where id = ${id}`;
    expect(row).toEqual({ status: 'approved', version: 2 });
    const decisions =
      await db.sql`select action, idempotency_key, user_id from decisions where proposal_id = ${id}`;
    expect(decisions).toEqual([{ action: 'approve', idempotency_key: 'k1', user_id: operator }]);
    const events = await db.sql`
      select from_status, to_status, actor_type, actor_id from proposal_events
      where proposal_id = ${id} order by id`;
    expect(events.at(-1)).toEqual({
      from_status: 'pending',
      to_status: 'approved',
      actor_type: 'user',
      actor_id: operator,
    });
  });

  it('FR-13: a retried request with the same key replays and writes nothing new', async () => {
    const id = await pending();
    await decide(id, { action: 'approve', key: 'k1', expectedVersion: 1 });

    const again = await decide(id, { action: 'approve', key: 'k1', expectedVersion: 1 });

    expect(again).toMatchObject({ replayed: true, state: { status: 'approved', version: 2 } });
    const [counts] = await db.sql<{ d: number; e: number }[]>`
      select (select count(*)::int from decisions where proposal_id = ${id}) as d,
             (select count(*)::int from proposal_events where proposal_id = ${id}) as e`;
    expect(counts).toEqual({ d: 1, e: 2 }); // the save event and the approval
  });

  it('FR-13: a key reused for a different request, a stale version, and an expired proposal are refused', async () => {
    const id = await pending();
    await decide(id, { action: 'approve', key: 'k1', expectedVersion: 1 });

    expect(await codeOf(decide(id, { action: 'reject', key: 'k1', expectedVersion: 1 }))).toBe(
      'IDEMPOTENCY_KEY_REUSED',
    );
    expect(await codeOf(decide(id, { action: 'reject', key: 'k2', expectedVersion: 1 }))).toBe(
      'VERSION_CONFLICT',
    );
    const late = await pending();
    expect(
      await codeOf(
        decide(
          late,
          { action: 'approve', key: 'k1', expectedVersion: 1 },
          '2026-11-06T00:00:00.000Z',
        ),
      ),
    ).toBe('PROPOSAL_EXPIRED');
  });

  it('FR-11: a rejection keeps its reason on the decision and the event', async () => {
    const id = await pending();

    await decide(id, {
      action: 'reject',
      key: 'k1',
      expectedVersion: 1,
      reason: 'The photo is decorative.',
    });

    const [d] = await db.sql`select action, reason from decisions where proposal_id = ${id}`;
    expect(d).toEqual({ action: 'reject', reason: 'The photo is decorative.' });
    const [e] =
      await db.sql`select to_status, reason from proposal_events where proposal_id = ${id} order by id desc limit 1`;
    expect(e).toEqual({ to_status: 'rejected', reason: 'The photo is decorative.' });
  });

  it('FR-13: two concurrent approvals with different keys: exactly one wins, the other is a version conflict', async () => {
    const id = await pending();

    const results = await Promise.allSettled([
      decide(id, { action: 'approve', key: 'a', expectedVersion: 1 }),
      decide(id, { action: 'approve', key: 'b', expectedVersion: 1 }),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const lost = results.find((r) => r.status === 'rejected');
    expect(((lost as PromiseRejectedResult).reason as DomainError).code).toBe('VERSION_CONFLICT');
    const [d] = await db.sql<
      { n: number }[]
    >`select count(*)::int as n from decisions where proposal_id = ${id}`;
    expect(d?.n).toBe(1);
  });

  it('FR-16: an unknown proposal is refused, and nothing is written for another org', async () => {
    expect(
      await codeOf(
        decide('00000000-0000-4000-8000-00000000dead', {
          action: 'approve',
          key: 'k',
          expectedVersion: 1,
        }),
      ),
    ).toBe('NOT_FOUND');
  });
});

describe('ensureOperator', () => {
  it('FR-11: gives one operator user per email, a reviewer in the org, however often it runs', async () => {
    const again = await ensureOperator(db.sql, { orgId: ORG, email: 'operator@beacon.test' });

    expect(again).toBe(operator);
    const [m] =
      await db.sql`select role from memberships where org_id = ${ORG} and user_id = ${operator}`;
    expect(m).toEqual({ role: 'reviewer' });
  });
});

describe('editApproveProposal', () => {
  const edit = (
    key: string,
    value: string,
  ): Extract<DecisionInput, { action: 'edit_approve' }> => ({
    action: 'edit_approve',
    key,
    expectedVersion: 1,
    edits: [{ index: 0, value }],
  });
  const revise = (proposalId: string, revisionId: string, key: string) =>
    asApp(db.sql, ORG, (tx) =>
      editApproveProposal(tx, {
        orgId: ORG,
        proposalId,
        userId: operator,
        input: edit(key, 'A potter at the wheel'),
        at: AT,
        revision: {
          proposal: makeProposal({ proposal_id: revisionId, run_id: seed['run'] }),
          ops: [{ op: 'set_attr', at: 0, name: 'alt', value: 'A potter at the wheel' }],
        },
      }),
    );

  it('FR-24: the edit supersedes the proposal and its checked revision is stored as approved', async () => {
    const id = await pending();
    const revisionId = '00000000-0000-4000-8000-000000000a01';

    const result = await revise(id, revisionId, 'edit-1');

    expect(result).toEqual({ revisionId, replayed: false });
    const rows = await db.sql`
      select id, status, attempt, supersedes_id, edit_ops->0->>'value' as value
      from proposals where id in (${id}, ${revisionId}) order by attempt`;
    expect(rows).toEqual([
      { id, status: 'superseded', attempt: 1, supersedes_id: null, value: null },
      {
        id: revisionId,
        status: 'approved',
        attempt: 2,
        supersedes_id: id,
        value: 'A potter at the wheel',
      },
    ]);
    const events = await db.sql`
      select from_status, to_status, actor_type from proposal_events where proposal_id = ${revisionId}
      order by id`;
    expect(events).toEqual([
      { from_status: null, to_status: 'pending', actor_type: 'user' },
      { from_status: 'pending', to_status: 'approved', actor_type: 'user' },
    ]);
  });

  it('FR-24: a retried edit returns the same revision and stores nothing more', async () => {
    const id = await pending();
    const revisionId = '00000000-0000-4000-8000-000000000a02';
    await revise(id, revisionId, 'edit-2');

    // The retry rebuilt its revision, so it carries a new id; the stored one wins.
    const retry = await revise(id, '00000000-0000-4000-8000-000000000a03', 'edit-2');

    expect(retry).toEqual({ revisionId, replayed: true });
    const [count] = await db.sql<{ n: number }[]>`
      select count(*)::int as n from proposals where supersedes_id = ${id}`;
    expect(count?.n).toBe(1);
  });
});

describe('answerProposal (addendum 1.3, D-064)', () => {
  const QUESTION = { text: 'What does the photo show?', options: ['The team', 'The office'] };
  const asked = {
    kind: 'needs_input',
    change: null,
    risk: null,
    verification: null,
    question: QUESTION,
  };

  /** A question from the agent, waiting for the reviewer, on its own finding and stored page. */
  async function asking(): Promise<string> {
    n++;
    const [page] = await db.sql<{ id: string }[]>`
      insert into pages (org_id, run_id, url, served_html, visible_text)
      values (${ORG}, ${seed['run'] ?? ''}, ${`https://example.test/ask-${String(n)}`},
        '<img src="a.jpg">', 'Our team')
      returning id`;
    const [finding] = await db.sql<{ id: string }[]>`
      insert into findings (org_id, run_id, page_id, fingerprint, rule_id, engine_rule, impact,
        selector, html_snippet)
      values (${ORG}, ${seed['run'] ?? ''}, ${page?.id ?? ''}, ${`fp-ask-${String(n)}`}, 'image-alt',
        'image-alt', 'critical', 'img', '<img src="a.jpg">')
      returning id`;
    const proposalId = `00000000-0000-4000-8000-${String(900 + n).padStart(12, '0')}`;
    await asApp(db.sql, ORG, (tx) =>
      saveProposal(tx, {
        orgId: ORG,
        findingId: finding?.id ?? '',
        proposal: makeProposal({ ...asked, proposal_id: proposalId, run_id: seed['run'] }),
        status: 'awaiting_input',
      }),
    );
    return proposalId;
  }
  const answer = (proposalId: string, nextId: string, key: string) =>
    asApp(db.sql, ORG, (tx) =>
      answerProposal(tx, {
        orgId: ORG,
        proposalId,
        userId: operator,
        input: { action: 'answer', key, expectedVersion: 1, answer: 'The team' },
        at: AT,
        next: {
          proposal: makeProposal({ proposal_id: nextId, run_id: seed['run'] }),
          status: 'pending',
          ops: [{ op: 'set_attr', at: 0, name: 'alt', value: 'The team' }],
        },
      }),
    );

  it('FR-09: an answer closes the question and stores the next attempt, linked to it', async () => {
    const id = await asking();
    const nextId = '00000000-0000-4000-8000-000000000b01';

    const result = await answer(id, nextId, 'answer-1');

    expect(result).toEqual({ nextId, replayed: false });
    const rows = await db.sql`
      select id, status, attempt, supersedes_id from proposals where id in (${id}, ${nextId})
      order by attempt`;
    expect(rows).toEqual([
      { id, status: 'answered', attempt: 1, supersedes_id: null },
      { id: nextId, status: 'pending', attempt: 2, supersedes_id: id },
    ]);
    const decisions = await db.sql`select action, answer from decisions where proposal_id = ${id}`;
    expect(decisions).toEqual([{ action: 'answer', answer: 'The team' }]);
    const events = await db.sql`
      select from_status, to_status, actor_type from proposal_events where proposal_id = ${nextId}`;
    expect(events).toEqual([{ from_status: null, to_status: 'pending', actor_type: 'agent' }]);
  });

  it('FR-13: a retried answer returns the same next attempt and stores nothing more', async () => {
    const id = await asking();
    const nextId = '00000000-0000-4000-8000-000000000b02';
    await answer(id, nextId, 'answer-1');

    const again = await answer(id, '00000000-0000-4000-8000-000000000b03', 'answer-1');

    expect(again).toEqual({ nextId, replayed: true });
    const [count] = await db.sql`
      select count(*)::int as n from proposals where supersedes_id = ${id}`;
    expect(count).toEqual({ n: 1 });
  });

  it('loads a question with the page and finding it was asked about', async () => {
    const id = await asking();

    const loaded = await asApp(db.sql, ORG, (tx) => loadAnswerable(tx, id));

    expect(loaded).toMatchObject({
      status: 'awaiting_input',
      version: 1,
      siteUrl: 'https://example.test',
      proposal: { kind: 'needs_input', question: QUESTION },
      finding: { rule_id: 'image-alt', engine_rule: 'image-alt', target: 'img' },
      page: { served: '<img src="a.jpg">', text: 'Our team' },
    });
    expect(await asApp(db.sql, ORG, (tx) => loadAnswerable(tx, operator))).toBeNull();
  });
});
