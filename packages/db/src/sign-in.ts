// Sign-in storage (FR-01, D-066). These run on the owner connection, not as the app role: the user
// has no org yet when they sign in, and the app role may not create users or read sessions.
import { createHash } from 'node:crypto';
import type { Sql } from './session.ts';

export type GitHubUser = { githubId: number; login: string; email: string; name: string | null };
export type SignedIn = { userId: string; orgId: string };
export type Session = SignedIn & { role: 'owner' | 'reviewer' | 'viewer'; email: string };

const hash = (token: string): Buffer => createHash('sha256').update(token).digest();

/**
 * The user for a GitHub identity, with the organisation they act in. A first sign-in takes over a
 * user that already has the same verified email (the operator), or creates one; a user with no
 * organisation gets one of their own, named after their login.
 */
export function signInGitHubUser(sql: Sql, who: GitHubUser): Promise<SignedIn> {
  return sql.begin(async (tx) => {
    // The email follows GitHub, unless another user already holds the new one.
    let [user] = await tx<{ id: string }[]>`
      update users set
        email = case when exists (select 1 from users o where o.email = ${who.email})
                     then email else ${who.email} end,
        name = coalesce(${who.name}, name)
      where github_id = ${who.githubId} returning id`;
    user ??= (
      await tx<{ id: string }[]>`
        insert into users (email, name, github_id)
        values (${who.email}, ${who.name ?? who.login}, ${who.githubId})
        on conflict (email) do update set github_id = excluded.github_id
        where users.github_id is null
        returning id`
    )[0];
    if (!user) throw new Error('that email already belongs to another GitHub account');

    const [member] = await tx<{ org_id: string }[]>`
      select org_id from memberships where user_id = ${user.id} order by org_id limit 1`;
    if (member) return { userId: user.id, orgId: member.org_id };

    const [org] = await tx<{ id: string }[]>`
      insert into organizations (name) values (${who.login}) returning id`;
    if (!org) throw new Error('organisation not created');
    await tx`
      insert into memberships (org_id, user_id, role) values (${org.id}, ${user.id}, 'owner')`;
    return { userId: user.id, orgId: org.id };
  });
}

/** Stores sha256(token) only, so a database leak does not leak working sessions. */
export async function startSession(
  sql: Sql,
  s: { userId: string; token: string; at: Date; expiresAt: Date },
): Promise<void> {
  await sql`
    insert into sessions (token_hash, user_id, created_at, expires_at)
    values (${hash(s.token)}, ${s.userId}, ${s.at}, ${s.expiresAt})`;
}

/** Who a session token belongs to, or null when it is unknown or expired. */
export async function resolveSession(sql: Sql, token: string, now: Date): Promise<Session | null> {
  const [row] = await sql<
    { user_id: string; org_id: string; role: Session['role']; email: string }[]
  >`
    select s.user_id, m.org_id, m.role, u.email
    from sessions s
    join users u on u.id = s.user_id
    join memberships m on m.user_id = s.user_id
    where s.token_hash = ${hash(token)} and s.expires_at > ${now}
    order by m.org_id limit 1`;
  return row ? { userId: row.user_id, orgId: row.org_id, role: row.role, email: row.email } : null;
}

export async function endSession(sql: Sql, token: string): Promise<void> {
  await sql`delete from sessions where token_hash = ${hash(token)}`;
}
