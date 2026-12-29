// Weekly checks (FR-21, D-118): the owner turns them on, a scheduler calls one protected address, and
// the site's page says what is new. No model runs, so watching a site has no model cost.
import { InMemoryBlobStore } from '@beacon/core/testing';
import { asApp, dueForCheck, savePageScan, signInGitHubUser, startSession } from '@beacon/db';
import { createTestDb, type TestDb } from '@beacon/db/testing';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { handleAppRequest, type AppDeps } from './app-route.ts';
import { createAppServer } from './server.ts';

const NOW = new Date('2026-12-30T10:00:00Z');
const BASE = 'https://app.example.test';
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000);
let db: TestDb;
let orgId: string;
let site: string;
let weekly = true;

const deps = (): AppDeps => ({
  sql: db.sql,
  clock: { now: () => NOW },
  baseUrl: BASE,
  verifySite: () => Promise.resolve({ ok: false }),
  ...(weekly ? { weekly: { token: 't'.repeat(40), run: () => Promise.resolve(false) } } : {}),
});
const call = async (method: string, path: string, origin = BASE, who = 'ada') => {
  const res = await handleAppRequest(deps(), {
    method,
    path,
    origin: method === 'GET' ? null : origin,
    host: 'app.example.test',
    cookie: `beacon_session=session-${who}`,
    body: '',
  });
  return { status: res?.status, to: res?.headers['location'], body: String(res?.body) };
};
const watched = async () =>
  (await db.sql<{ watched: boolean }[]>`select watched from sites where id = ${site}`)[0]?.watched;
async function scan(at: Date, rules: string[], status = 'ready') {
  const [row] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version, started_at)
    values (${orgId}, ${site}, ${status}, 'none', 'v1', 'none', 'none', '{}', 'axe', ${at}) returning id`;
  const page_url = 'https://acme.test/';
  await asApp(db.sql, orgId, (tx) =>
    savePageScan(tx, {
      orgId,
      runId: row?.id ?? '',
      url: page_url,
      served: '<html></html>',
      text: '',
      findings: [],
      reported: rules.map((engine_rule) => ({
        page_url,
        engine_rule,
        impact: 'serious',
        target: 'a',
        html: '<a></a>',
        help: engine_rule,
        tags: [],
      })),
    }),
  );
}

beforeAll(async () => {
  db = await createTestDb('watch');
  for (const [i, login] of ['ada', 'bo'].entries()) {
    const who = await signInGitHubUser(db.sql, {
      githubId: 800 + i,
      login,
      email: `${login}@example.test`,
      name: login,
    });
    if (login === 'ada') orgId = who.orgId;
    await startSession(db.sql, {
      userId: who.userId,
      token: `session-${login}`,
      at: NOW,
      expiresAt: new Date('2027-01-05T00:00:00Z'),
    });
  }
}, 60_000);
beforeEach(async () => {
  weekly = true;
  const [row] = await db.sql<{ id: string }[]>`
    insert into sites (org_id, base_url, ownership_verified_at)
    values (${orgId}, 'https://acme.test/', ${ago(1)}) returning id`;
  await db.sql`update sites set deleted_at = now() where id <> ${row?.id ?? ''}`;
  site = row?.id ?? '';
});
afterAll(async () => {
  await db.drop();
});

it('FR-21: the owner turns weekly checks on and off, and nobody else can', async () => {
  expect((await call('GET', `/sites/${site}`)).body).toContain('Check every week');
  expect((await call('POST', `/sites/${site}/watch`, 'https://evil.test')).status).toBe(403);
  expect((await call('POST', `/sites/${site}/watch`, BASE, 'bo')).status).toBe(404);
  expect(await watched()).toBe(false);

  expect((await call('POST', `/sites/${site}/watch`)).to).toBe(`/sites/${site}?done=watching`);
  expect(await watched()).toBe(true);
  expect((await call('GET', `/sites/${site}`)).body).toContain('Stop weekly checks');

  await call('POST', `/sites/${site}/watch`);
  expect(await watched()).toBe(false);
});

it('FR-04: a site with no fresh proof cannot be watched, and the page says when watching has paused', async () => {
  await db.sql`update sites set ownership_verified_at = ${ago(31)} where id = ${site}`;
  expect((await call('POST', `/sites/${site}/watch`)).to).toBe(`/sites/${site}?done=prove_first`);
  await db.sql`update sites set watched = true where id = ${site}`;
  expect((await call('GET', `/sites/${site}`)).body).toContain('Weekly checks are paused');
  expect(await dueForCheck(db.sql, NOW)).toBeNull();
});

it('FR-21: a site is due a week after its last scan, whatever became of it', async () => {
  expect(await dueForCheck(db.sql, NOW)).toBeNull();
  await db.sql`update sites set watched = true where id = ${site}`;
  const due = { orgId, siteId: site, siteUrl: 'https://acme.test/' };
  expect(await dueForCheck(db.sql, NOW)).toEqual(due);
  await scan(ago(8), []);
  expect(await dueForCheck(db.sql, NOW)).toEqual(due);
  await scan(ago(2), [], 'failed');
  expect(await dueForCheck(db.sql, NOW)).toBeNull();
});

it('FR-21: the page says what is new since the scan before', async () => {
  await scan(ago(8), ['rule-a', 'rule-b']);
  expect((await call('GET', `/sites/${site}`)).body).not.toContain('Since the scan');
  await scan(ago(1), ['rule-b', 'rule-c']);
  const { body } = await call('GET', `/sites/${site}`);
  expect(body).toContain('Since the scan on 22 December 2026');
  expect(body).toMatch(/New[^]*?rule-c/);
  expect(body).toMatch(/No longer found[^]*?rule-a/);
});

it('FR-21: without a scheduler, weekly checks are not offered', async () => {
  weekly = false;
  expect((await call('GET', `/sites/${site}`)).body).not.toContain('Check every week');
  await call('POST', `/sites/${site}/watch`);
  expect(await watched()).toBe(false);
});

it('FR-21, F.3: only the scheduler may start the weekly check, and it waits for the end', async () => {
  let runs = 0;
  const token = 'k'.repeat(40);
  const serve = async (o: Partial<AppDeps>) => {
    const server = createAppServer({
      ...deps(),
      weekly: undefined,
      ...o,
      blobs: new InMemoryBlobStore(),
      github: { clientId: 'c', clientSecret: 's', appSlug: 'a' },
      log: () => undefined,
    } as Parameters<typeof createAppServer>[0]);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/weekly`;
    return { server, url };
  };
  const on = await serve({
    weekly: {
      token,
      run: async () => {
        await new Promise((r) => setTimeout(r, 20));
        return ++runs === 1;
      },
    },
  });
  const post = (url: string, authorization?: string) =>
    fetch(url, { method: 'POST', headers: authorization ? { authorization } : {} });
  try {
    for (const bad of [undefined, 'Bearer ', `Bearer ${'x'.repeat(40)}`, token])
      expect((await post(on.url, bad)).status).toBe(404);
    expect((await fetch(on.url, { headers: { authorization: `Bearer ${token}` } })).status).toBe(
      404,
    );
    expect(runs).toBe(0);
    expect(await (await post(on.url, `Bearer ${token}`)).text()).toBe('checked one site');
    expect(await (await post(on.url, `Bearer ${token}`)).text()).toBe('nothing is due');
  } finally {
    await new Promise((done) => on.server.close(done));
  }
  const off = await serve({});
  try {
    expect((await post(off.url, 'Bearer undefined')).status).toBe(404);
  } finally {
    await new Promise((done) => off.server.close(done));
  }
});
