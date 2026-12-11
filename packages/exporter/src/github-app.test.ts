// GitHub App credentials (FR-02, addendum 2.6, D-067): a short-lived app JWT, and an installation
// token minted per job for one repository with only the permissions the exporter needs.
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { expect, it } from 'vitest';
import { appJwt, installationRepos, installationToken } from './github-app.ts';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });
const NOW = new Date('2026-12-11T10:00:00Z');
const part = (s: string | undefined) =>
  JSON.parse(Buffer.from(s ?? '', 'base64url').toString('utf8')) as Record<string, unknown>;

it('FR-02: the app JWT is RS256, names the app, and lives under ten minutes', () => {
  const [header, payload, signature] = appJwt({ appId: '4242', privateKey: PEM, now: NOW }).split(
    '.',
  );

  expect(part(header)).toEqual({ alg: 'RS256', typ: 'JWT' });
  const iat = NOW.getTime() / 1000 - 60; // backdated for clock drift, as GitHub advises
  expect(part(payload)).toEqual({ iss: '4242', iat, exp: iat + 600 });
  const ok = createVerify('RSA-SHA256')
    .update(`${header ?? ''}.${payload ?? ''}`)
    .verify(publicKey, signature ?? '', 'base64url');
  expect(ok).toBe(true);
});

it('FR-02: an installation token is asked for one repository with least privilege', async () => {
  const calls: { url: string; auth: string | null; body: unknown }[] = [];
  const token = await installationToken({
    appId: '4242',
    privateKey: PEM,
    installationId: '9001',
    repo: 'site',
    clock: { now: () => NOW },
    fetch: (url, init) => {
      calls.push({
        url: String(url),
        auth: new Headers(init?.headers).get('authorization'),
        body: JSON.parse(typeof init?.body === 'string' ? init.body : 'null'),
      });
      return Promise.resolve(Response.json({ token: 'ghs_abc' }, { status: 201 }));
    },
  });

  expect(token).toBe('ghs_abc');
  expect(calls).toHaveLength(1);
  expect(calls[0]?.url).toBe('https://api.github.com/app/installations/9001/access_tokens');
  expect(calls[0]?.auth).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  expect(calls[0]?.body).toEqual({
    repositories: ['site'],
    permissions: { contents: 'write', pull_requests: 'write', metadata: 'read' },
  });
});

it('FR-02: a refused token request fails without leaking the JWT, and odd ids are refused', async () => {
  const base = { appId: '4242', privateKey: PEM, repo: 'site', clock: { now: () => NOW } };
  const failed = await installationToken({
    ...base,
    installationId: '9001',
    fetch: () => Promise.resolve(Response.json({ message: 'Not Found' }, { status: 404 })),
  }).catch((e: unknown) => String(e));
  expect(failed).toContain('GitHub 404');
  expect(failed).not.toMatch(/ey[\w-]+\./);

  let called = false;
  const refused = await installationToken({
    ...base,
    installationId: '9001/../../x',
    fetch: () => {
      called = true;
      return Promise.resolve(Response.json({}));
    },
  }).catch((e: unknown) => String(e));
  expect(refused).toContain('installation id');
  expect(called).toBe(false);
});

it('FR-02: the repositories of an installation are listed with a read-only token', async () => {
  const calls: { url: string; auth: string | null; body: unknown }[] = [];
  const repos = await installationRepos({
    appId: '4242',
    privateKey: PEM,
    installationId: '9001',
    clock: { now: () => NOW },
    fetch: (url, init) => {
      const u = String(url);
      calls.push({
        url: u,
        auth: new Headers(init?.headers).get('authorization'),
        body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null,
      });
      return Promise.resolve(
        u.endsWith('/access_tokens')
          ? Response.json({ token: 'ghs_list' }, { status: 201 })
          : Response.json({
              repositories: [
                { full_name: 'acme/site', default_branch: 'main', extra: 1 },
                { full_name: 'acme/docs', default_branch: 'trunk' },
                { full_name: 7 },
              ],
            }),
      );
    },
  });

  expect(repos).toEqual([
    { fullName: 'acme/site', defaultBranch: 'main' },
    { fullName: 'acme/docs', defaultBranch: 'trunk' },
  ]);
  expect(calls[0]?.body).toEqual({ permissions: { metadata: 'read' } });
  expect(calls[1]).toEqual({
    url: 'https://api.github.com/installation/repositories?per_page=100',
    auth: 'Bearer ghs_list',
    body: null,
  });
});
