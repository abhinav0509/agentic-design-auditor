// Supabase serves every table in `public` over its REST API to the roles `anon` and
// `authenticated`, and grants them access to new tables by default. Tenji never uses that API, so
// those roles must reach nothing, even on a table that has no row-level security (D-080).
import { afterAll, beforeAll, expect, it } from 'vitest';
import { migrate } from './migrate.ts';
import { createTestDb, type TestDb } from './test-db.ts';

let db: TestDb;
const MIGRATION = '0021_no_api_roles.sql';

const grants = async () =>
  (
    await db.sql<{ n: number }[]>`
      select count(*)::int as n from information_schema.role_table_grants
      where grantee in ('anon', 'authenticated') and table_schema = 'public'`
  )[0]?.n;

beforeAll(async () => {
  db = await createTestDb('api_roles');
  // As Supabase sets up a project: the roles, grants on what exists, and grants on what comes.
  await db.sql.unsafe(`do $$ begin
    if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  end $$`);
  await db.sql.unsafe('grant all on all tables in schema public to anon, authenticated');
  await db.sql.unsafe(
    'alter default privileges in schema public grant all on tables to anon, authenticated',
  );
  // Apply the migration again on top of those grants, as it would run on a Supabase database.
  await db.sql`delete from schema_migrations where name = ${MIGRATION}`;
  await migrate(db.sql);
});
afterAll(async () => {
  await db.drop();
});

it('D-080: the Supabase API roles can reach no table, including the ones without RLS', async () => {
  expect(await grants()).toBe(0);
});

it('D-080: a table added later is not granted to the Supabase API roles either', async () => {
  await db.sql.unsafe('create table later_table (id int)');
  expect(await grants()).toBe(0);
});
