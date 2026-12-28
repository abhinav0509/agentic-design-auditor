// The server and its database can be far apart: live, one crossing takes about a quarter of a second
// (D-107). This counts the crossings a page needs, through a small proxy in front of the test database.
import { InMemoryBlobStore } from '@beacon/core/testing';
import { asApp, createReportLink, savePageScan } from '@beacon/db';
import { createTestDb, farAway, seedOrg, type FarDb, type TestDb } from '@beacon/db/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { handleAppRequest, type AppDeps } from './app-route.ts';
import { handleReportRequest } from './report-route.ts';

const ORG = '00000000-0000-4000-8000-0000000000e1';
const TOKEN = 'Abcdefghijklmnopqrstuvwxyz0123456789_-FGHIJ';
const clock = { now: () => new Date('2026-12-29T10:00:00Z') };

let db: TestDb;
let far: FarDb;
let site: string;
let crop: string;
const blobs = new InMemoryBlobStore();

beforeAll(async () => {
  db = await createTestDb('crossings');
  const seed = await seedOrg(db.sql, ORG);
  site = seed['site'] ?? '';
  const run = seed['run'] ?? '';
  crop = await blobs.put(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]), 'image/png');
  const about = {
    page_url: 'https://example.test/',
    impact: 'serious',
    target: 'a',
    html: '<a></a>',
  };
  await asApp(db.sql, ORG, (tx) =>
    savePageScan(tx, {
      orgId: ORG,
      runId: run,
      url: 'https://example.test/',
      served: '<html></html>',
      text: '',
      findings: [],
      reported: [{ ...about, engine_rule: 'link-name', help: 'Links need text', tags: [] }],
      crops: { a: crop },
    }),
  );
  await db.sql`update scan_runs set status = 'ready', started_at = now(), finished_at = now() where id = ${run}`;
  await asApp(db.sql, ORG, (tx) =>
    createReportLink(tx, {
      orgId: ORG,
      runId: run,
      token: TOKEN,
      expiresAt: new Date('2027-01-05T00:00:00Z'),
    }),
  );
  far = await farAway(db);
});
afterAll(async () => {
  await far.close();
  await db.drop();
});

/** The first call connects and prepares its statements; the second is what a visitor waits for. */
async function count(ask: () => Promise<{ status: number } | null>): Promise<number> {
  expect((await ask())?.status).toBe(200);
  const before = far.crossings();
  expect((await ask())?.status).toBe(200);
  return far.crossings() - before;
}

it('NFR-04: a report asks its questions together, not one by one', async () => {
  const deps = { sql: far.sql, blobs, clock };
  expect(await count(() => handleReportRequest(deps, `/r/${TOKEN}`))).toBeLessThanOrEqual(8);
});

it('NFR-04: a picture in a report needs few crossings', async () => {
  const deps = { sql: far.sql, blobs, clock };
  const path = `/r/${TOKEN}/crops/${crop.slice('blob://'.length)}`;
  expect(await count(() => handleReportRequest(deps, path))).toBeLessThanOrEqual(6);
});

it('NFR-04: the demo page asks its questions together too', async () => {
  const deps = {
    sql: far.sql,
    blobs,
    clock,
    baseUrl: 'https://app.test',
    demo: { orgId: ORG, siteId: site },
  } as unknown as AppDeps;
  const demo = () =>
    handleAppRequest(deps, {
      method: 'GET',
      path: '/demo',
      host: 'app.test',
      cookie: null,
      origin: null,
      body: '',
    });
  expect(await count(demo)).toBeLessThanOrEqual(9);
});

it('NFR-04: the first report on a new connection does not wait once for every question', async () => {
  const cold = await farAway(db);
  try {
    const res = await handleReportRequest({ sql: cold.sql, blobs, clock }, `/r/${TOKEN}`);
    expect(res.status).toBe(200);
    expect(cold.crossings()).toBeLessThanOrEqual(20);
  } finally {
    await cold.close();
  }
});
