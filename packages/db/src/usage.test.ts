// Per-organisation usage over a window (NFR-05, D-071): scans started and model spend, the inputs
// to the daily limits in the hosted app. Model spend outside a run (an answer, an edit) counts too.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { recordModelUsage } from './reviews.ts';
import { asApp, createTestDb, seedOrg, type TestDb } from './test-db.ts';
import { usageSince } from './usage.ts';

const ORG = '00000000-0000-4000-8000-0000000000f3';
const OTHER = '00000000-0000-4000-8000-0000000000f4';
const SINCE = new Date('2026-12-11T08:00:00Z');
let db: TestDb;

async function startRun(org: string, startedAt: Date): Promise<string> {
  const [row] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version, started_at)
    select ${org}, id, 'ready', 'none', 'none', 'none', 'none', '{}', 'test', ${startedAt}
    from sites where org_id = ${org} limit 1
    returning id`;
  return row?.id ?? '';
}

beforeAll(async () => {
  db = await createTestDb('usage');
  await seedOrg(db.sql, ORG);
  await seedOrg(db.sql, OTHER);
});
afterAll(async () => {
  await db.drop();
});

it('NFR-05: usage counts this organisation’s scans and spend inside the window only', async () => {
  const run = await startRun(ORG, new Date('2026-12-11T09:00:00Z'));
  await startRun(ORG, new Date('2026-12-12T07:59:00Z'));
  await startRun(ORG, new Date('2026-12-11T07:59:00Z')); // before the window
  await startRun(OTHER, new Date('2026-12-11T09:00:00Z'));
  const usage = { inputTokens: 1000, outputTokens: 200, costMicros: 40_000 };
  await asApp(db.sql, ORG, (tx) => recordModelUsage(tx, { orgId: ORG, runId: run, usage }));
  await asApp(db.sql, ORG, (tx) => recordModelUsage(tx, { orgId: ORG, usage }));
  await asApp(db.sql, OTHER, (tx) => recordModelUsage(tx, { orgId: OTHER, usage }));
  await db.sql`
    insert into usage_ledger (org_id, kind, units, cost_micros, created_at)
    values (${ORG}, 'model', 1, 999999, ${new Date('2026-12-11T07:00:00Z')})`;

  expect(await asApp(db.sql, ORG, (tx) => usageSince(tx, SINCE))).toEqual({
    scans: 2,
    costMicros: 80_001, // seedOrg's own ledger row costs 1
  });
});
