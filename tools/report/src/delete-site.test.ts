import { InMemoryBlobStore } from '@beacon/core/testing';
import { createTestDb, seedOrg, type TestDb } from '@beacon/db/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { deleteCommand } from './delete-site.ts';

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb('delete_command');
  for (const [i, url] of ['https://a.test/', 'https://a.test/', 'https://b.test/shop/'].entries()) {
    const ids = await seedOrg(db.sql, `00000000-0000-4000-8000-0000000000${String(i + 10)}`);
    await db.sql`update sites set base_url = ${url} where id = ${ids['site'] ?? ''}`;
    await db.sql`update scan_runs set status = 'ready' where id = ${ids['run'] ?? ''}`;
  }
});
afterAll(async () => {
  await db.drop();
});

const run = async (url: string, confirm?: string) => {
  const lines: string[] = [];
  const deps = { sql: db.sql, blobs: new InMemoryBlobStore(), log: (l: string) => lines.push(l) };
  const ok = await deleteCommand(deps, url, confirm);
  return { ok, text: lines.join('\n') };
};
const live = async () => (await db.sql`select 1 from sites where deleted_at is null`).length;

it('FR-41: without the address typed again, it only shows what it would delete', async () => {
  const { ok, text } = await run('https://a.test');
  expect(ok).toBe(true);
  expect(text).toMatch(/2 records/); // one address can be in two organisations
  expect(text).toMatch(/1 scan, 1 page, 1 problem/);
  expect(text).toContain('Nothing was deleted');
  expect(text).toContain('--confirm https://a.test/');
  expect(await live()).toBe(3);
});

it('FR-41: a different address does not count as a yes', async () => {
  const { ok, text } = await run('https://a.test/', 'https://b.test/shop/');
  expect(ok).toBe(false);
  expect(text).toContain('Nothing was deleted');
  expect(await live()).toBe(3);
});

it('FR-41: an address with no site says so', async () => {
  const { ok, text } = await run('https://b.test/');
  expect(ok).toBe(false);
  expect(text).toContain('No site');
});

it('FR-41: with the address typed again, it deletes every record of it, and says what stays', async () => {
  const { ok, text } = await run('https://a.test/', 'https://a.test/');
  expect(ok).toBe(true);
  expect(text).toMatch(/Deleted/);
  expect(text).toMatch(/log/); // the permanent logs
  expect(text).toMatch(/backup/i);
  expect(await live()).toBe(1);
  expect((await run('https://a.test/')).text).toContain('No site');
});
