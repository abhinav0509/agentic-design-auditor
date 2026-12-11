// GitHub App credentials (FR-02, addendum 2.6, D-067). The private key signs a short-lived app JWT;
// the JWT buys an installation token for one repository. Tokens last an hour, are minted per job and
// are never stored.
import type { Clock } from '@beacon/core';
import { createSign, type KeyLike } from 'node:crypto';
import type { Fetch } from './github.ts';

const b64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A JWT that proves we are the app: RS256, backdated a minute for clock drift, ten minutes long. */
export function appJwt(input: { appId: string; privateKey: KeyLike; now: Date }): string {
  const iat = Math.floor(input.now.getTime() / 1000) - 60;
  const body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: input.appId, iat, exp: iat + 600 })}`;
  const signature = createSign('RSA-SHA256').update(body).sign(input.privateKey, 'base64url');
  return `${body}.${signature}`;
}

/** The only permissions the exporter uses. A token can never hold more than the app was granted. */
const PERMISSIONS = { contents: 'write', pull_requests: 'write', metadata: 'read' };

/** One call to the GitHub API as the app. Errors name the status and path, never a credential. */
export async function asGitHubApp<T>(
  app: { appId: string; privateKey: KeyLike; clock: Clock; fetch?: Fetch },
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await (app.fetch ?? globalThis.fetch)(`https://api.github.com${path}`, {
    method,
    headers: {
      authorization: `Bearer ${appJwt({ ...app, now: app.clock.now() })}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error(`GitHub ${String(res.status)} on ${method} ${path}`);
  return (await res.json()) as T;
}

/** A token for one repository of one installation, with the exporter's permissions only. */
export async function installationToken(input: {
  appId: string;
  privateKey: KeyLike;
  installationId: string;
  repo: string;
  clock: Clock;
  fetch?: Fetch;
}): Promise<string> {
  if (!/^\d{1,20}$/.test(input.installationId)) throw new Error('bad installation id');
  const { token } = await asGitHubApp<{ token: string }>(
    input,
    'POST',
    `/app/installations/${input.installationId}/access_tokens`,
    { repositories: [input.repo], permissions: PERMISSIONS },
  );
  return token;
}
