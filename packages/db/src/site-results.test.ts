// What people decided about one site (FR-42), counted from real decisions, never by hand.
import type { DecisionInput } from '@beacon/core';
import { makeProposal } from '@beacon/core/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { decideProposal, editApproveProposal } from './decisions.ts';
import { saveProposal } from './proposals.ts';
import { siteResults } from './site-results.ts';
import { asApp, createTestDb, seedOrg, type TestDb } from './test-db.ts';

const AT = '2026-10-30T09:00:00.000Z'; // before the example proposal expires
let db: TestDb;
let n = 0;
beforeAll(async () => {
  db = await createTestDb('site_results');
});
afterAll(async () => {
  await db.drop();
});

/** An organisation whose one site has one finished scan and nothing decided. */
async function site() {
  const orgId = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  const ids = await seedOrg(db.sql, orgId);
  const runId = await scan({ orgId, siteId: ids['site'] ?? '' }, '09:00', '09:05');
  // The seed's own run holds a row in every table; it is moved out of the way, to another site.
  const [away] = await db.sql<{ id: string }[]>`
    insert into sites (org_id, base_url) values (${orgId}, 'https://away.test/') returning id`;
  await db.sql`update scan_runs set site_id = ${away?.id ?? ''} where id = ${ids['run'] ?? ''}`;
  return { orgId, siteId: ids['site'] ?? '', runId, user: ids['user'] ?? '' };
}
async function scan(s: { orgId: string; siteId: string }, from: string, to: string | null) {
  const at = (t: string) => `2026-10-29T${t}:00Z`;
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version, started_at, finished_at)
    values (${s.orgId}, ${s.siteId}, ${to ? 'ready' : 'scanning'}, 'abc', 'a1', 'p1', 'm1', '{}',
      'axe-4.14.0', ${at(from)}, ${to && at(to)})
    returning id`;
  return run?.id ?? '';
}
type Site = Awaited<ReturnType<typeof site>>;

async function finding(s: Site, rule = 'image-alt', runId = s.runId) {
  const url = `https://example.test/${String(++n)}`;
  const [page] = await db.sql<{ id: string }[]>`
    insert into pages (org_id, run_id, url) values (${s.orgId}, ${runId}, ${url}) returning id`;
  const [f] = await db.sql<{ id: string }[]>`
    insert into findings (org_id, run_id, page_id, fingerprint, rule_id, impact, selector, html_snippet)
    values (${s.orgId}, ${runId}, ${page?.id ?? ''}, ${url}, ${rule}, 'critical', 'img', '<img>')
    returning id`;
  return f?.id ?? '';
}
const newId = () => `00000000-0000-4000-8000-${String(900_000 + ++n).padStart(12, '0')}`;

async function fix(
  s: Site,
  o: { title?: string; status?: 'pending' | 'blocked' | 'awaiting_input'; kind?: string } = {},
) {
  const id = newId();
  const proposal = makeProposal({
    proposal_id: id,
    run_id: s.runId,
    ...(o.title ? { title: o.title } : {}),
  });
  const findingId = await finding(s);
  await asApp(db.sql, s.orgId, (tx) =>
    saveProposal(tx, { orgId: s.orgId, findingId, proposal, status: o.status ?? 'pending' }),
  );
  if (o.kind) await db.sql`update proposals set kind = ${o.kind} where id = ${id}`;
  return id;
}
const decide = (s: Site, proposalId: string, input: Partial<DecisionInput>) =>
  asApp(db.sql, s.orgId, (tx) =>
    decideProposal(tx, {
      orgId: s.orgId,
      proposalId,
      userId: s.user,
      input: { key: 'k', expectedVersion: 1, ...input } as DecisionInput,
      at: AT,
    }),
  );
const only = async (s: Site) => {
  const rows = await siteResults(db.sql, s);
  expect(rows).toHaveLength(1);
  return rows[0];
};

it('FR-42: counts each fix once, by what a person decided about it', async () => {
  const s = await site();
  await decide(s, await fix(s), { action: 'approve' });
  await decide(s, await fix(s), { action: 'approve' });
  await decide(s, await fix(s, { title: 'Name the logo' }), {
    action: 'reject',
    reason: 'Not our logo',
  });
  await decide(s, await fix(s, { title: 'Name the map' }), { action: 'reject' });
  await fix(s); // still waiting
  const edited = await fix(s);
  await asApp(db.sql, s.orgId, (tx) =>
    editApproveProposal(tx, {
      orgId: s.orgId,
      proposalId: edited,
      userId: s.user,
      input: {
        action: 'edit_approve',
        key: 'k',
        expectedVersion: 1,
        edits: [{ index: 0, value: 'x' }],
      },
      at: AT,
      revision: {
        proposal: makeProposal({ proposal_id: newId(), run_id: s.runId }),
        ops: [{ op: 'set_attr', at: 0, name: 'alt', value: 'x' }],
      },
    }),
  );
  await fix(s, { status: 'blocked' }); // the guard stopped it, so nobody was ever offered it

  expect(await only(s)).toMatchObject({
    offered: 6, // the edited one counts once, not again as its new version
    accepted: 2,
    edited: 1,
    rejected: [
      { title: 'Name the logo', reason: 'Not our logo' },
      { title: 'Name the map', reason: null },
    ],
    undecided: 1,
  });
});

it('FR-42: counts questions apart from fixes, and fixes undone later', async () => {
  const s = await site();
  const asked = await fix(s, { status: 'awaiting_input', kind: 'needs_input' });
  await fix(s, { status: 'awaiting_input', kind: 'needs_input' });
  await decide(s, asked, { action: 'answer', answer: 'A mug' });
  const undone = await fix(s);
  await decide(s, undone, { action: 'approve' });
  await db.sql`update proposals set status = 'reverted' where id = ${undone}`;

  expect(await only(s)).toMatchObject({
    questions: 2,
    answered: 1,
    offered: 1,
    accepted: 1,
    undone: 1,
  });
});

it('FR-42: counts pages, problems and working fixes from the address alone, but never advice', async () => {
  const s = await site();
  const f = await finding(s);
  await finding(s, 'vague-link'); // Tenji's own advice is not a problem (FR-39)
  await db.sql`
    insert into pages (org_id, run_id, url, scan_error)
    values (${s.orgId}, ${s.runId}, 'https://example.test/broken', 'SCAN_FAILED')`;
  for (const verified of [true, false])
    await db.sql`
      insert into fix_previews (org_id, run_id, finding_id, rule_id, title, rationale, before_html,
        after_html, verified)
      values (${s.orgId}, ${s.runId}, ${verified ? f : await finding(s)}, 'image-alt', 't', 'r', '<img>', '<img>', ${verified})`;
  expect(await only(s)).toMatchObject({
    pages: 4, // one for each finding, and the broken one
    pagesFailed: 1,
    problems: 2,
    previews: 1,
    seconds: 300,
    offered: 0,
  });
});

it('FR-42: gives the cost of a scan, and none when another scan ran at the same time', async () => {
  const s = await site();
  const spend = (at: string, micros: number) => db.sql`
    insert into usage_ledger (org_id, run_id, kind, units, cost_micros, created_at)
    values (${s.orgId}, null, 'model', 1, ${micros}, ${`2026-10-29T${at}:00Z`})`;
  await spend('09:01', 200_000);
  await spend('09:04', 190_000);
  await spend('10:30', 5_000_000); // after this scan
  expect((await only(s))?.costMicros).toBe(390_000);

  await scan(s, '09:04', '09:09');
  expect((await siteResults(db.sql, s)).map((r) => r.costMicros)).toEqual([null, null]);
});

it('FR-42: lists scans oldest first, one still running included, and only this site’s', async () => {
  const s = await site();
  const other = await site();
  await decide(other, await fix(other), { action: 'approve' });
  await scan(s, '11:00', null);
  const rows = await siteResults(db.sql, s);
  expect(rows.map((r) => [r.status, r.seconds, r.accepted])).toEqual([
    ['ready', 300, 0],
    ['scanning', null, 0],
  ]);
});
