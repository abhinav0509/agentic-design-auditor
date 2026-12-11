// Sign in with GitHub (FR-01, addendum 2.7, D-066), framework-free like the other routes:
//   GET  /auth/github            to GitHub, with a state bound to a short-lived cookie
//   GET  /auth/github/callback   back from GitHub: user, organisation, a fresh session cookie
//   POST /auth/sign-out          ends the session
//   GET  /auth/github/install    signed in: to GitHub to install the app on a repository (FR-02)
// The GitHub App is also the OAuth client (D-067), so an install comes back through the same
// callback with an installation_id, which is saved only when GitHub lists it for that user.
// GitHub is the only identity, so there are no passwords here. The session is server-side: the
// cookie holds a random token, and the database holds its hash.
import type { Clock } from '@beacon/core';
import {
  asApp,
  endSession,
  resolveSession,
  saveInstallation,
  signInGitHubUser,
  startSession,
  type Session,
  type Sql,
} from '@beacon/db';
import { randomBytes } from 'node:crypto';
import { PRIVATE, type WebResponse } from './report-route.ts';

export type AuthDeps = {
  sql: Sql;
  clock: Clock;
  /** The public origin, such as https://app.example.com: where GitHub sends the browser back. */
  baseUrl: string;
  /** The GitHub App's OAuth client, and its slug for the install link. */
  github: { clientId: string; clientSecret: string; appSlug?: string };
  fetch?: (url: string | URL, init?: RequestInit) => Promise<Response>;
  /** A fresh unguessable token; injected in tests. */
  newToken?: () => string;
};

const SESSION_DAYS = 14;
const SESSION = 'beacon_session';
const STATE = 'beacon_state';

function cookie(deps: AuthDeps, name: string, value: string, path: string, maxAge: number): string {
  // Secure everywhere but plain-http local development, where browsers would drop the cookie.
  const secure = deps.baseUrl.startsWith('https://') ? '; Secure' : '';
  return `${name}=${value}; Path=${path}; Max-Age=${String(maxAge)}; HttpOnly; SameSite=Lax${secure}`;
}

function readCookie(header: string | null, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const [k, v] = part.trim().split('=');
    if (k === name && v) return v;
  }
  return null;
}

const page = (status: number, text: string): WebResponse => ({
  status,
  headers: { ...PRIVATE, 'content-type': 'text/html; charset=utf-8' },
  body: `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign-in did not finish</title></head>
<body><main><h1>Sign-in did not finish</h1>
<p>${text}</p><p><a href="/auth/github">Try again</a></p></main></body></html>
`,
});

/** The signed-in user for a request's Cookie header, or null. */
export function sessionFrom(
  deps: Pick<AuthDeps, 'sql' | 'clock'>,
  cookieHeader: string | null,
): Promise<Session | null> {
  const token = readCookie(cookieHeader, SESSION);
  return token ? resolveSession(deps.sql, token, deps.clock.now()) : Promise.resolve(null);
}

/** Answers an /auth route, or null when the path is not one. */
export async function handleAuthRequest(
  deps: AuthDeps,
  req: { method: string; path: string; origin: string | null; host: string; cookie: string | null },
): Promise<WebResponse | null> {
  const [pathname = '', query = ''] = req.path.split('?');
  const newToken = deps.newToken ?? (() => randomBytes(32).toString('base64url'));
  const call = deps.fetch ?? globalThis.fetch;

  if (req.method === 'GET' && pathname === '/auth/github') {
    const state = newToken();
    const to = new URL('https://github.com/login/oauth/authorize');
    to.searchParams.set('client_id', deps.github.clientId);
    to.searchParams.set('redirect_uri', `${deps.baseUrl}/auth/github/callback`);
    to.searchParams.set('scope', 'read:user user:email');
    to.searchParams.set('state', state);
    return {
      status: 302,
      headers: {
        ...PRIVATE,
        location: to.href,
        'set-cookie': cookie(deps, STATE, state, '/auth', 600),
      },
      body: '',
    };
  }

  if (req.method === 'GET' && pathname === '/auth/github/callback') {
    const params = new URLSearchParams(query);
    const code = params.get('code');
    const state = params.get('state');
    // The state proves this browser started the sign-in (login CSRF).
    if (!code || !state || state !== readCookie(req.cookie, STATE))
      return page(
        400,
        'The sign-in request was not started from this browser, or it took too long.',
      );

    const exchange = await call('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({
        client_id: deps.github.clientId,
        client_secret: deps.github.clientSecret,
        code,
        redirect_uri: `${deps.baseUrl}/auth/github/callback`,
      }),
    });
    const token = ((await exchange.json().catch(() => ({}))) as { access_token?: unknown })
      .access_token;
    if (typeof token !== 'string')
      return page(400, 'GitHub did not accept the sign-in. Nothing was changed.');

    const api = async (path: string): Promise<unknown> => {
      const res = await call(`https://api.github.com${path}`, {
        headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
      });
      if (!res.ok) throw new Error(`GitHub ${String(res.status)} on ${path}`);
      return res.json();
    };
    const user = (await api('/user')) as { id?: unknown; login?: unknown; name?: unknown };
    const emails = (await api('/user/emails')) as {
      email?: unknown;
      primary?: unknown;
      verified?: unknown;
    }[];
    const email = Array.isArray(emails)
      ? emails.find((e) => e.primary === true && e.verified === true)?.email
      : undefined;
    if (typeof user.id !== 'number' || typeof user.login !== 'string')
      throw new Error('GitHub sent a user without an id or login');
    if (typeof email !== 'string')
      return page(403, 'Your GitHub account needs a verified email address as its primary email.');

    // An installation id in the URL is only a claim: keep it when GitHub lists it for this user.
    const claimed = params.get('installation_id');
    let installation: { installationId: string; account: string } | null = null;
    if (claimed !== null) {
      const list = (await api('/user/installations?per_page=100')) as {
        installations?: { id?: unknown; account?: { login?: unknown } | null }[];
      };
      const found = list.installations?.find((i) => String(i.id) === claimed);
      if (!found || !/^\d{1,20}$/.test(claimed))
        return page(403, 'That GitHub installation is not one your account can manage.');
      const account = found.account?.login;
      installation = {
        installationId: claimed,
        account: typeof account === 'string' ? account : user.login,
      };
    }

    const who = await signInGitHubUser(deps.sql, {
      githubId: user.id,
      login: user.login,
      email,
      name: typeof user.name === 'string' ? user.name : null,
    });
    if (installation) {
      const saved = installation;
      await asApp(deps.sql, who.orgId, (tx) =>
        saveInstallation(tx, { orgId: who.orgId, ...saved }),
      );
    }
    // A fresh token on every sign-in, so a session fixed before login is worth nothing.
    const session = newToken();
    const at = deps.clock.now();
    const maxAge = SESSION_DAYS * 24 * 60 * 60;
    await startSession(deps.sql, {
      userId: who.userId,
      token: session,
      at,
      expiresAt: new Date(at.getTime() + maxAge * 1000),
    });
    return {
      status: 303,
      headers: {
        ...PRIVATE,
        location: '/',
        'set-cookie': cookie(deps, SESSION, session, '/', maxAge),
      },
      body: '',
    };
  }

  if (req.method === 'GET' && pathname === '/auth/github/install') {
    if (!deps.github.appSlug || !(await sessionFrom(deps, req.cookie)))
      return page(403, 'Sign in before connecting GitHub.');
    const state = newToken();
    return {
      status: 302,
      headers: {
        ...PRIVATE,
        location: `https://github.com/apps/${encodeURIComponent(deps.github.appSlug)}/installations/new?state=${state}`,
        'set-cookie': cookie(deps, STATE, state, '/auth', 600),
      },
      body: '',
    };
  }

  if (req.method === 'POST' && pathname === '/auth/sign-out') {
    if (req.origin !== deps.baseUrl)
      return {
        status: 403,
        headers: { ...PRIVATE, 'content-type': 'text/plain; charset=utf-8' },
        body: 'This action must come from the app.',
      };
    const token = readCookie(req.cookie, SESSION);
    if (token) await endSession(deps.sql, token);
    return {
      status: 303,
      headers: { ...PRIVATE, location: '/', 'set-cookie': cookie(deps, SESSION, '', '/', 0) },
      body: '',
    };
  }

  return null;
}
