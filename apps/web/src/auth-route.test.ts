// Sign-in with GitHub (FR-01, addendum 2.7, D-066): the OAuth round trip against a scripted GitHub,
// the session cookie it sets, and the ways it must refuse.
import { asApp, listInstallations, resolveSession } from '@beacon/db';
import { createTestDb, type TestDb } from '@beacon/db/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { handleAuthRequest, sessionFrom, type AuthDeps } from './auth-route.ts';

const NOW = new Date('2026-12-11T10:00:00Z');
const BASE = 'https://app.example.test';
let db: TestDb;
let calls: { url: string; auth: string | null; body: string | null }[] = [];
let emails: { email: string; primary: boolean; verified: boolean }[];
let tokens: string[];

function deps(): AuthDeps {
  return {
    sql: db.sql,
    clock: { now: () => NOW },
    newToken: () => tokens.shift() ?? 'spare-token',
    baseUrl: BASE,
    github: { clientId: 'client-1', clientSecret: 'secret-1', appSlug: 'beacon-fixes' },
    fetch: (url, init) => {
      const u = String(url);
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === 'string' ? init.body : null;
      calls.push({ url: u, auth: headers.get('authorization'), body });
      if (u === 'https://github.com/login/oauth/access_token')
        return Promise.resolve(
          Response.json(body?.includes('good-code') ? { access_token: 'gho_1' } : { error: 'bad' }),
        );
      if (u === 'https://api.github.com/user')
        return Promise.resolve(Response.json({ id: 501, login: 'ada', name: 'Ada' }));
      if (u === 'https://api.github.com/user/emails') return Promise.resolve(Response.json(emails));
      if (u === 'https://api.github.com/user/installations?per_page=100')
        return Promise.resolve(
          Response.json({ installations: [{ id: 9001, account: { login: 'acme' } }] }),
        );
      return Promise.resolve(new Response('', { status: 404 }));
    },
  };
}

const get = (path: string, cookie: string | null = null) =>
  handleAuthRequest(deps(), {
    method: 'GET',
    path,
    origin: null,
    host: 'app.example.test',
    cookie,
  });

beforeAll(async () => {
  db = await createTestDb('auth_route');
});
afterAll(async () => {
  await db.drop();
});

function reset(): void {
  calls = [];
  emails = [
    { email: 'old@example.test', primary: false, verified: true },
    { email: 'ada@example.test', primary: true, verified: true },
  ];
  tokens = ['state-1', 'session-1'];
}

it('FR-01: starting sign-in sends the browser to GitHub with a state bound to a cookie', async () => {
  reset();
  const res = await get('/auth/github');

  expect(res?.status).toBe(302);
  const to = new URL(res?.headers['location'] ?? '');
  expect(`${to.origin}${to.pathname}`).toBe('https://github.com/login/oauth/authorize');
  expect(to.searchParams.get('client_id')).toBe('client-1');
  expect(to.searchParams.get('redirect_uri')).toBe(`${BASE}/auth/github/callback`);
  expect(to.searchParams.get('scope')).toBe('read:user user:email');
  expect(to.searchParams.get('state')).toBe('state-1');
  expect(res?.headers['set-cookie']).toBe(
    'beacon_state=state-1; Path=/auth; Max-Age=600; HttpOnly; SameSite=Lax; Secure',
  );
});

it('FR-01: the callback signs the user in, with an organisation and a session cookie', async () => {
  reset();
  tokens = ['session-1'];
  const res = await get(
    '/auth/github/callback?code=good-code&state=state-1',
    'beacon_state=state-1',
  );

  expect(res?.status).toBe(303);
  expect(res?.headers['location']).toBe('/');
  expect(res?.headers['set-cookie']).toBe(
    'beacon_session=session-1; Path=/; Max-Age=1209600; HttpOnly; SameSite=Lax; Secure',
  );
  const session = await resolveSession(db.sql, 'session-1', NOW);
  expect(session).toMatchObject({ email: 'ada@example.test', role: 'owner' });
  expect(await sessionFrom(deps(), 'a=b; beacon_session=session-1')).toEqual(session);
  // The secret goes to GitHub only, and the user token only in a header.
  expect(calls[0]?.body).toContain('secret-1');
  expect(calls.slice(1).map((c) => c.auth)).toEqual(['Bearer gho_1', 'Bearer gho_1']);
});

it('FR-01: a callback whose state does not match the cookie is refused before GitHub is called', async () => {
  reset();
  for (const cookie of ['beacon_state=other', null]) {
    const res = await get('/auth/github/callback?code=good-code&state=state-1', cookie);
    expect(res?.status).toBe(400);
    expect(res?.headers['set-cookie']).toBeUndefined();
  }
  expect(calls).toEqual([]);
});

it('FR-01: a code GitHub rejects, or an account with no verified primary email, signs nobody in', async () => {
  reset();
  const bad = await get('/auth/github/callback?code=bad-code&state=s', 'beacon_state=s');
  expect(bad?.status).toBe(400);

  emails = [{ email: 'ada@example.test', primary: true, verified: false }];
  const unverified = await get('/auth/github/callback?code=good-code&state=s', 'beacon_state=s');
  expect(unverified?.status).toBe(403);
  expect(String(unverified?.body)).toContain('verified email');
  expect(unverified?.headers['set-cookie']).toBeUndefined();
});

it('FR-01: signing out ends the session, and only from our own origin', async () => {
  reset();
  tokens = ['session-out'];
  await get('/auth/github/callback?code=good-code&state=s', 'beacon_state=s');
  const post = (origin: string | null) =>
    handleAuthRequest(deps(), {
      method: 'POST',
      path: '/auth/sign-out',
      origin,
      host: 'app.example.test',
      cookie: 'beacon_session=session-out',
    });

  expect((await post('https://evil.example.test'))?.status).toBe(403);
  expect(await resolveSession(db.sql, 'session-out', NOW)).not.toBeNull();

  const res = await post(BASE);
  expect(res?.status).toBe(303);
  expect(res?.headers['set-cookie']).toBe(
    'beacon_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure',
  );
  expect(await resolveSession(db.sql, 'session-out', NOW)).toBeNull();
});

it('a path that is not an auth route is not handled here', async () => {
  reset();
  expect(await get('/auth/other')).toBeNull();
  expect(await sessionFrom(deps(), null)).toBeNull();
});

it('FR-02: connecting GitHub sends a signed-in user to install the app, with a state', async () => {
  reset();
  tokens = ['session-install', 'state-install'];
  await get('/auth/github/callback?code=good-code&state=s', 'beacon_state=s');

  expect((await get('/auth/github/install'))?.status).toBe(403);
  const res = await get('/auth/github/install', 'beacon_session=session-install');
  expect(res?.status).toBe(302);
  expect(res?.headers['location']).toBe(
    'https://github.com/apps/beacon-fixes/installations/new?state=state-install',
  );
  expect(res?.headers['set-cookie']).toContain('beacon_state=state-install; Path=/auth;');
});

it('FR-02: an installation GitHub says the user can reach is saved for their organisation', async () => {
  reset();
  tokens = ['session-inst'];
  const res = await get(
    '/auth/github/callback?code=good-code&state=s&installation_id=9001&setup_action=install',
    'beacon_state=s',
  );

  expect(res?.status).toBe(303);
  const session = await resolveSession(db.sql, 'session-inst', NOW);
  const saved = await asApp(db.sql, session?.orgId ?? null, (tx) => listInstallations(tx));
  expect(saved).toEqual([{ installationId: '9001', account: 'acme' }]);
});

it("FR-02: an installation id the user cannot reach is not saved (someone else's installation)", async () => {
  reset();
  tokens = ['session-spoof'];
  const res = await get(
    '/auth/github/callback?code=good-code&state=s&installation_id=7777&setup_action=install',
    'beacon_state=s',
  );

  expect(res?.status).toBe(403);
  expect(res?.headers['set-cookie']).toBeUndefined();
  const [row] = await db.sql<{ n: number }[]>`
    select count(*)::int as n from github_installations where installation_id = 7777`;
  expect(row?.n).toBe(0);
});
