// Reviewer decisions (FR-11, FR-13, FR-16, D-051). core's decide() is pure; this loads its inputs,
// then writes its result under a version check, so a retry replays, a stale request is refused and
// of two concurrent approvals exactly one wins. Callers pass a transaction that runs as the app role
// with app.org_id set.
import {
  decide,
  DomainError,
  parseProposal,
  type ColourOp,
  type DecisionInput,
  type DecisionResult,
  type EditOp,
  type Proposal,
  type RecordedDecision,
  type Status,
} from '@beacon/core';
import type { Sql, TransactionSql } from 'postgres';
import { saveProposal, type SaveProposalInput } from './proposals.ts';
import type { FixJobInput } from './scans.ts';

/**
 * The operator user for an org until sign-in exists (FR-01): created through the migration
 * connection, since the app role may not create users, and made a reviewer of the org.
 */
export async function ensureOperator(
  sql: Sql,
  { orgId, email }: { orgId: string; email: string },
): Promise<string> {
  const [user] = await sql<{ id: string }[]>`
    insert into users (email, name) values (${email}, 'Operator')
    on conflict (email) do update set email = excluded.email
    returning id`;
  if (!user) throw new Error('operator user not created');
  await sql`
    insert into memberships (org_id, user_id, role) values (${orgId}, ${user.id}, 'reviewer')
    on conflict (org_id, user_id) do nothing`;
  return user.id;
}

export async function decideProposal(
  tx: TransactionSql,
  input: { orgId: string; proposalId: string; userId: string; input: DecisionInput; at: string },
): Promise<DecisionResult> {
  const { orgId, proposalId, userId, at } = input;
  const [p] = await tx<{ id: string; status: Status; version: number; expires_at: Date }[]>`
    select id, status, version, expires_at from proposals where id = ${proposalId}`;
  if (!p) throw new DomainError('NOT_FOUND', `no proposal ${proposalId}`);
  const prior = await tx<
    {
      action: RecordedDecision['action'];
      key: string;
      request_hash: string;
      expected_version: number;
      reason: string | null;
      decided_at: Date;
    }[]
  >`
    select action, idempotency_key as key, encode(request_hash, 'hex') as request_hash,
      expected_version, reason, decided_at
    from decisions where proposal_id = ${proposalId} order by decided_at`;

  const result = decide(
    {
      state: { id: p.id, status: p.status, version: p.version },
      expires_at: p.expires_at.toISOString(),
      decisions: prior.map((d) => ({
        proposal_id: p.id,
        user_id: userId,
        action: d.action,
        key: d.key,
        request_hash: d.request_hash,
        expected_version: d.expected_version,
        reason: d.reason,
        answer: null,
        edits: null,
        decided_at: d.decided_at.toISOString(),
      })),
    },
    input.input,
    { userId, at },
  );
  if (result.replayed) return result;

  // The version check settles races: a concurrent winner has already moved the version on.
  const moved = await tx`
    update proposals set status = ${result.state.status}, version = ${result.state.version}
    where id = ${proposalId} and version = ${input.input.expectedVersion}`;
  if (moved.count === 0)
    throw new DomainError('VERSION_CONFLICT', 'another decision on this proposal was saved first');

  const d = result.decision;
  await tx`
    insert into decisions (org_id, proposal_id, user_id, action, idempotency_key, expected_version,
      request_hash, reason, answer, decided_at)
    values (${orgId}, ${proposalId}, ${userId}, ${d.action}, ${d.key}, ${d.expected_version},
      decode(${d.request_hash}, 'hex'), ${d.reason}, ${d.answer}, ${d.decided_at})`;
  for (const e of result.events)
    await tx`
      insert into proposal_events (org_id, proposal_id, from_status, to_status, actor_type,
        actor_id, reason)
      values (${orgId}, ${proposalId}, ${e.from_status}, ${e.to_status}, ${e.actor_type},
        ${e.actor_id}, ${e.reason})`;
  return result;
}

/**
 * Edit then approve (FR-24, addendum 1.1, D-061). The caller has already run the edited revision
 * through the guard, the verifier and the risk classifier; this stores the outcome in one
 * transaction: the proposal is superseded (decideProposal: version, idempotency, audit), and the
 * revision becomes the next attempt for the same finding, approved. A replay returns the stored
 * revision.
 */
export async function editApproveProposal(
  tx: TransactionSql,
  input: {
    orgId: string;
    proposalId: string;
    userId: string;
    input: DecisionInput & { action: 'edit_approve' };
    at: string;
    revision: { proposal: Proposal; ops: (EditOp | ColourOp)[] };
  },
): Promise<{ revisionId: string; replayed: boolean }> {
  const { orgId, proposalId, userId, at } = input;
  const decided = await decideProposal(tx, { orgId, proposalId, userId, input: input.input, at });
  if (decided.replayed) {
    const [stored] = await tx<{ id: string }[]>`
      select id from proposals where supersedes_id = ${proposalId}`;
    if (!stored) throw new Error(`edit of ${proposalId} replayed without its revision`);
    return { revisionId: stored.id, replayed: true };
  }

  const [old] = await tx<{ run_id: string; finding_id: string; attempt: number }[]>`
    select run_id, finding_id, attempt from proposals where id = ${proposalId}`;
  if (!old) throw new DomainError('NOT_FOUND', `no proposal ${proposalId}`);
  const p = input.revision.proposal;
  // (new) -> pending -> approved: the revision passed its checks and the reviewer approved it.
  await tx`
    insert into proposals (id, org_id, run_id, finding_id, attempt, supersedes_id, version, kind,
      status, schema_version, payload, risk_level, confidence, base_commit_sha, base_content_hash,
      target_file_hash, expires_at, edit_ops)
    values (${p.proposal_id}, ${orgId}, ${old.run_id}, ${old.finding_id}, ${old.attempt + 1},
      ${proposalId}, 2, ${p.kind}, 'approved', ${p.schema_version}, ${tx.json(p)},
      ${p.risk?.level ?? null}, ${p.confidence}, ${p.base.commit_sha}, ${p.base.content_hash},
      ${p.base.content_hash}, ${p.expires_at}, ${tx.json(input.revision.ops)})`;
  for (const [from, to] of [
    [null, 'pending'],
    ['pending', 'approved'],
  ] as const)
    await tx`
      insert into proposal_events (org_id, proposal_id, from_status, to_status, actor_type, actor_id)
      values (${orgId}, ${p.proposal_id}, ${from}, ${to}, 'user', ${userId})`;
  return { revisionId: p.proposal_id, replayed: false };
}

/** A question from the agent with what its next attempt needs: the finding, the page, the site. */
export async function loadAnswerable(
  tx: TransactionSql,
  proposalId: string,
): Promise<
  | (Pick<FixJobInput, 'finding' | 'page'> & {
      proposal: Proposal;
      status: Status;
      version: number;
      siteUrl: string;
    })
  | null
> {
  const [r] = await tx<
    {
      payload: unknown;
      status: Status;
      version: number;
      rule_id: string;
      engine_rule: string | null;
      impact: string;
      selector: string;
      html_snippet: string;
      url: string;
      served_html: string;
      rendered_html: string | null;
      visible_text: string;
      base_url: string;
    }[]
  >`
    select p.payload, p.status, p.version, f.rule_id, f.engine_rule, f.impact, f.selector,
      f.html_snippet, g.url, g.served_html, g.rendered_html, g.visible_text, s.base_url
    from proposals p
      join findings f on f.id = p.finding_id
      join pages g on g.id = f.page_id
      join scan_runs r on r.id = p.run_id
      join sites s on s.id = r.site_id
    where p.id = ${proposalId}`;
  if (!r) return null;
  return {
    proposal: parseProposal(r.payload),
    status: r.status,
    version: r.version,
    siteUrl: r.base_url,
    finding: {
      page_url: r.url,
      rule_id: r.rule_id,
      engine_rule: r.engine_rule ?? r.rule_id,
      impact: r.impact,
      target: r.selector,
      html: r.html_snippet,
    },
    page: { url: r.url, served: r.served_html, rendered: r.rendered_html, text: r.visible_text },
  };
}

/**
 * Answering an agent question (addendum 1.3, D-064). The caller has already run the fixer again
 * with the answer; this stores the outcome in one transaction: the question is answered
 * (decideProposal: version, idempotency, audit) and the new attempt follows it for the same
 * finding. A replay returns the stored attempt.
 */
export async function answerProposal(
  tx: TransactionSql,
  input: {
    orgId: string;
    proposalId: string;
    userId: string;
    input: DecisionInput & { action: 'answer' };
    at: string;
    /** null: only a replay can succeed, and it returns the attempt stored the first time. */
    next: Omit<SaveProposalInput, 'orgId' | 'findingId' | 'supersedes'> | null;
  },
): Promise<{ nextId: string; replayed: boolean }> {
  const { orgId, proposalId, userId, at } = input;
  const decided = await decideProposal(tx, { orgId, proposalId, userId, input: input.input, at });
  if (decided.replayed) {
    const [stored] = await tx<{ id: string }[]>`
      select id from proposals where supersedes_id = ${proposalId}`;
    if (!stored) throw new Error(`answer to ${proposalId} replayed without its next attempt`);
    return { nextId: stored.id, replayed: true };
  }
  // Thrown inside the caller's transaction, so the decision above is rolled back with it.
  if (!input.next) throw new Error(`answer to ${proposalId} came without its next attempt`);
  const [old] = await tx<{ finding_id: string; attempt: number }[]>`
    select finding_id, attempt from proposals where id = ${proposalId}`;
  if (!old) throw new DomainError('NOT_FOUND', `no proposal ${proposalId}`);
  const { id } = await saveProposal(tx, {
    ...input.next,
    orgId,
    findingId: old.finding_id,
    supersedes: { id: proposalId, attempt: old.attempt },
  });
  return { nextId: id, replayed: false };
}
