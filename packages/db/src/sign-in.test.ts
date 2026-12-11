// Sign-in storage (FR-01, D-066): a GitHub identity becomes a user with an organisation of their
// own, and a session is a hashed token that expires.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { endSession, resolveSession, signInGitHubUser, startSession } from './sign-in.ts';
import { asApp, createTestDb, type TestDb } from './test-db.ts';

let db: TestDb;
const AT = new Date('2026-12-11T10:00:00Z');
const LATER = new Date('2026-12-26T10:00:00Z');

beforeAll(async () => {
  db = await createTestDb('sign_in');
});
afterAll(async () => {
  await db.drop();
});

it('FR-01: a first sign-in creates the user and an organisation they own', async () => {
  const who = await signInGitHubUser(db.sql, {
    githubId: 101,
    login: 'ada',
    email: 'ada@example.test',
    name: 'Ada',
  });

  const rows = await db.sql<{ name: string; role: string }[]>`
    select o.name, m.role from memberships m join organizations o on o.id = m.org_id
    where m.user_id = ${who.userId} and m.org_id = ${who.orgId}`;
  expect(rows).toEqual([{ name: 'ada', role: 'owner' }]);
});

it('FR-01: signing in again is the same user and organisation, even with a new email', async () => {
  const input = { githubId: 102, login: 'bo', email: 'bo@example.test', name: 'Bo' };
  const first = await signInGitHubUser(db.sql, input);
  const second = await signInGitHubUser(db.sql, { ...input, email: 'bo@new.example.test' });

  expect(second).toEqual(first);
  const [user] = await db.sql<{ email: string }[]>`
    select email from users where id = ${first.userId}`;
  expect(user?.email).toBe('bo@new.example.test');
});

it('FR-01: a GitHub identity takes over the operator user with the same email, and keeps its org', async () => {
  const [{ id: orgId } = { id: '' }] = await db.sql<{ id: string }[]>`
    insert into organizations (name) values ('acme') returning id`;
  const [{ id: opId } = { id: '' }] = await db.sql<{ id: string }[]>`
    insert into users (email, name) values ('op@example.test', 'Operator') returning id`;
  await db.sql`
    insert into memberships (org_id, user_id, role) values (${orgId}, ${opId}, 'reviewer')`;

  const who = await signInGitHubUser(db.sql, {
    githubId: 103,
    login: 'op',
    email: 'op@example.test',
    name: null,
  });

  expect(who).toEqual({ userId: opId, orgId: orgId });
});

it('FR-01: a session resolves by its token until it expires or is ended', async () => {
  const who = await signInGitHubUser(db.sql, {
    githubId: 104,
    login: 'cy',
    email: 'cy@example.test',
    name: 'Cy',
  });
  await startSession(db.sql, { userId: who.userId, token: 'tok-cy-1', at: AT, expiresAt: LATER });

  expect(await resolveSession(db.sql, 'tok-cy-1', AT)).toEqual({
    userId: who.userId,
    orgId: who.orgId,
    role: 'owner',
    email: 'cy@example.test',
  });
  expect(await resolveSession(db.sql, 'tok-other', AT)).toBeNull();
  expect(await resolveSession(db.sql, 'tok-cy-1', LATER)).toBeNull();

  await endSession(db.sql, 'tok-cy-1');
  expect(await resolveSession(db.sql, 'tok-cy-1', AT)).toBeNull();
});

it('FR-01: the session token is stored only as a hash, and the app role cannot read sessions', async () => {
  const who = await signInGitHubUser(db.sql, {
    githubId: 105,
    login: 'di',
    email: 'di@example.test',
    name: 'Di',
  });
  await startSession(db.sql, { userId: who.userId, token: 'tok-di-1', at: AT, expiresAt: LATER });

  const stored = await db.sql<{ token_hash: string }[]>`
    select encode(token_hash, 'hex') as token_hash from sessions where user_id = ${who.userId}`;
  expect(stored).toHaveLength(1);
  expect(stored[0]?.token_hash).toMatch(/^[0-9a-f]{64}$/);
  expect(stored[0]?.token_hash).not.toContain('tok-di-1');

  const denied = await asApp(db.sql, who.orgId, (tx) => tx`select 1 from sessions`).then(
    () => 'read',
    (e: unknown) => (e as { code?: string }).code,
  );
  expect(denied).toBe('42501');
});
