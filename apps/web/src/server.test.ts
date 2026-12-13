// The hosted app's HTTP server (M2, D-069): one Node server mounts sign-in, the app, reports and
// reviewer pages, with the transport rules of addendum 2.7.
import { InMemoryBlobStore } from '@beacon/core/testing';
import { createTestDb, type TestDb } from '@beacon/db/testing';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createAppServer } from './server.ts';

let db: TestDb;
let server: Server;
let base: string;
let now = new Date('2026-12-11T10:00:00Z');
let boom = false;

beforeAll(async () => {
  db = await createTestDb('app_server');
  server = createAppServer({
    sql: db.sql,
    blobs: new InMemoryBlobStore(),
    clock: { now: () => now },
    baseUrl: 'https://app.example.test',
    github: { clientId: 'client-1', clientSecret: 'secret-1', appSlug: 'beacon-fixes' },
    verifySite: () => {
      if (boom) throw new Error('secret detail from inside');
      return Promise.resolve({ ok: false });
    },
    review: {
      exportRun: () => Promise.resolve({ status: 'nothing_to_export' }),
      undoFix: () => Promise.resolve({ status: 'not_applied' }),
      editFix: () => Promise.resolve({ status: 'approved' }),
      answerQuestion: () => Promise.resolve({ status: 'no_proposal' }),
    },
    log: () => undefined,
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
afterAll(async () => {
  await new Promise((done) => server.close(done));
  await db.drop();
});

const get = (path: string, headers: Record<string, string> = {}) =>
  fetch(`${base}${path}`, { redirect: 'manual', headers });

it('serves the sign-in page with the hardening headers', async () => {
  const res = await get('/');

  expect(res.status).toBe(200);
  expect(await res.text()).toContain('Sign in with GitHub');
  expect(res.headers.get('strict-transport-security')).toBe('max-age=31536000; includeSubDomains');
  expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
});

it('mounts sign-in, reports and a health check; anything else is a 404', async () => {
  const start = await get('/auth/github', { 'fly-client-ip': '203.0.113.1' });
  expect(start.status).toBe(302);
  expect(start.headers.get('location')).toContain('https://github.com/login/oauth/authorize');
  expect((await get('/healthz')).status).toBe(200);
  expect((await get(`/r/${'x'.repeat(40)}`)).status).toBe(404);
  expect((await get('/nope')).status).toBe(404);
  expect((await fetch(`${base}/`, { method: 'DELETE' })).status).toBe(405);
});

it('addendum 2.7: sign-in is rate limited per client address, and the limit resets', async () => {
  const from = { 'fly-client-ip': '203.0.113.9' };
  for (let i = 0; i < 20; i++) expect((await get('/auth/github', from)).status).toBe(302);
  const limited = await get('/auth/github', from);
  expect(limited.status).toBe(429);
  expect(limited.headers.get('retry-after')).toBe('60');
  expect((await get('/auth/github', { 'fly-client-ip': '203.0.113.10' })).status).toBe(302);

  now = new Date(now.getTime() + 61_000);
  expect((await get('/auth/github', from)).status).toBe(302);
});

it('FR-32: one address may start at most five free checks a day', async () => {
  const post = (ip: string) =>
    fetch(`${base}/check`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'fly-client-ip': ip, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'url=https%3A%2F%2Fsite.example.test&consent=yes',
    });
  for (let i = 0; i < 5; i++) expect((await post('203.0.113.50')).status).not.toBe(429);
  const over = await post('203.0.113.50');
  expect(over.status).toBe(429);
  expect(await over.text()).toContain('tomorrow');
  expect((await post('203.0.113.51')).status).not.toBe(429);

  now = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  expect((await post('203.0.113.50')).status).not.toBe(429);
});

it('a request body over the cap is refused', async () => {
  const res = await fetch(`${base}/sites`, {
    method: 'POST',
    headers: { origin: 'https://app.example.test' },
    body: 'url='.padEnd(20_000, 'a'),
  }).then(
    (r) => r.status,
    () => 'closed',
  );
  expect([413, 'closed']).toContain(res);
});

it('a failure answers 500 and keeps its details out of the response', async () => {
  const { signInGitHubUser, startSession } = await import('@beacon/db');
  const who = await signInGitHubUser(db.sql, {
    githubId: 900,
    login: 'eve',
    email: 'eve@example.test',
    name: null,
  });
  await startSession(db.sql, {
    userId: who.userId,
    token: 'session-eve',
    at: now,
    expiresAt: new Date(now.getTime() + 86_400_000),
  });
  const send = (path: string) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        origin: 'https://app.example.test',
        cookie: 'beacon_session=session-eve',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: 'url=https://eve.test',
    });
  const added = await send('/sites');
  expect(added.status).toBe(303);

  boom = true;
  const res = await send(`${added.headers.get('location') ?? ''}/verify`);
  expect(res.status).toBe(500);
  expect(await res.text()).toBe('Something went wrong.');
});

it('FR-01: a reviewer link opens for a signed-in member, and is a 404 for anyone else', async () => {
  const { asApp, createReportLink, signInGitHubUser, startSession } = await import('@beacon/db');
  const who = await signInGitHubUser(db.sql, {
    githubId: 901,
    login: 'fay',
    email: 'fay@example.test',
    name: null,
  });
  await startSession(db.sql, {
    userId: who.userId,
    token: 'session-fay',
    at: now,
    expiresAt: new Date(now.getTime() + 86_400_000),
  });
  const token = 'Hostedreviewhostedreviewhostedreview1234';
  await asApp(db.sql, who.orgId, async (tx) => {
    const [site] = await tx<{ id: string }[]>`
      insert into sites (org_id, base_url) values (${who.orgId}, 'https://fay.test/') returning id`;
    const [run] = await tx<{ id: string }[]>`
      insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
        model_name, budget, engine_version, started_at)
      values (${who.orgId}, ${site?.id ?? ''}, 'ready', 'none', 'none', 'none', 'none', '{}', 'axe', ${now})
      returning id`;
    await createReportLink(tx, {
      orgId: who.orgId,
      runId: run?.id ?? '',
      token,
      expiresAt: new Date(now.getTime() + 86_400_000),
      canReview: true,
    });
  });

  expect((await get(`/review/${token}`)).status).toBe(404);
  expect((await get(`/review/${token}`, { cookie: 'beacon_session=session-eve' })).status).toBe(
    404,
  );
  expect((await get(`/review/${token}`, { cookie: 'beacon_session=session-fay' })).status).toBe(
    200,
  );
});

it('FR-02: the signed-in home page offers the GitHub connection when the app has a slug', async () => {
  const { signInGitHubUser, startSession } = await import('@beacon/db');
  const who = await signInGitHubUser(db.sql, {
    githubId: 902,
    login: 'gus',
    email: 'gus@example.test',
    name: null,
  });
  await startSession(db.sql, {
    userId: who.userId,
    token: 'session-gus',
    at: now,
    expiresAt: new Date(now.getTime() + 86_400_000),
  });

  const home = await (await get('/', { cookie: 'beacon_session=session-gus' })).text();

  expect(home).toContain('href="/auth/github/install"');
  expect(home).not.toContain('not set up on this server');
});

it('addendum 2.7, D-078: behind Cloud Run the client is the last forwarded address, not one it sent', async () => {
  // Google's front end appends the address it saw; anything before it came from the client.
  const from = (sent: number) => ({ 'x-forwarded-for': `10.0.0.${String(sent)}, 198.51.100.7` });
  for (let i = 0; i < 20; i++) expect((await get('/auth/github', from(i))).status).toBe(302);
  expect((await get('/auth/github', from(99))).status).toBe(429);
  expect(
    (await get('/auth/github', { 'x-forwarded-for': '198.51.100.7, 198.51.100.8' })).status,
  ).toBe(302);
});

it('D-086: a streamed response sends its body at once, then each later part as it comes', async () => {
  const { writeResponse } = await import('./server.ts');
  const http = await import('node:http');
  let release: () => void = () => undefined;
  const later = new Promise<void>((done) => (release = done));
  async function* parts() {
    yield '<p>two</p>';
    await later;
    yield '<p>three</p>';
  }
  const one = http.createServer((_, res) => {
    void writeResponse(
      res,
      { status: 200, headers: {}, body: '<p>one</p>', stream: parts() },
      false,
    );
  });
  await new Promise<void>((done) => one.listen(0, '127.0.0.1', done));
  try {
    const res = await fetch(`http://127.0.0.1:${String((one.address() as AddressInfo).port)}/`);
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    let seen = '';
    while (!seen.includes('<p>two</p>')) seen += decoder.decode((await reader.read()).value);
    expect(seen).toBe('<p>one</p><p>two</p>');
    release();
    for (let r = await reader.read(); !r.done; r = await reader.read())
      seen += decoder.decode(r.value);
    expect(seen).toBe('<p>one</p><p>two</p><p>three</p>');
  } finally {
    await new Promise((done) => one.close(done));
  }
});
