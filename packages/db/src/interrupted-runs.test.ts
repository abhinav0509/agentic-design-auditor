// A restart ends every scan the process was running (D-070, D-071). At start-up the app marks
// those runs failed, so the site page stops showing them as running and a new scan can start.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { failInterruptedRuns } from './scans.ts';
import { createTestDb, seedOrg, type TestDb } from './test-db.ts';

const ORG = '00000000-0000-4000-8000-0000000000f1';
const OTHER = '00000000-0000-4000-8000-0000000000f2';
const AT = new Date('2026-12-12T08:00:00Z');
let db: TestDb;

async function run(org: string, status: string): Promise<string> {
  const [row] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version, started_at)
    select ${org}, id, ${status}, 'none', 'none', 'none', 'none', '{}', 'test', ${AT}
    from sites where org_id = ${org} limit 1
    returning id`;
  return row?.id ?? '';
}

beforeAll(async () => {
  db = await createTestDb('interrupted_runs');
  await seedOrg(db.sql, ORG);
  await seedOrg(db.sql, OTHER);
});
afterAll(async () => {
  await db.drop();
});

it('NFR-03: start-up fails every unfinished run, in every organisation, and leaves finished ones', async () => {
  const seeded = await db.sql<{ id: string }[]>`select id from scan_runs where status = 'queued'`;
  const unfinished = [
    ...seeded.map((r) => r.id),
    await run(ORG, 'queued'),
    await run(ORG, 'scanning'),
    await run(ORG, 'fixing'),
    await run(OTHER, 'verifying'),
  ];
  const finished = [
    await run(ORG, 'ready'),
    await run(ORG, 'failed'),
    await run(OTHER, 'canceled'),
  ];

  expect(await failInterruptedRuns(db.sql, AT)).toBe(unfinished.length);

  const rows = await db.sql<{ id: string; status: string; finished_at: Date | null }[]>`
    select id, status, finished_at from scan_runs where id = any(${[...unfinished, ...finished]})`;
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const id of unfinished)
    expect(byId.get(id)).toMatchObject({ status: 'failed', finished_at: AT });
  expect(finished.map((id) => byId.get(id)?.status)).toEqual(['ready', 'failed', 'canceled']);
  expect(await failInterruptedRuns(db.sql, AT)).toBe(0);
});
