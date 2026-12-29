// Deleting one site (FR-41, addendum 2.11, D-110). The dangers are deleting too much and leaving
// something behind, so both are checked over the whole database, not table by table.
import { DomainError, type BlobStore } from '@beacon/core';
import { InMemoryBlobStore } from '@beacon/core/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteSite, findSites, siteContents } from './delete-site.ts';
import { createReportLink, resolveReportLink } from './report-links.ts';
import { asApp, createTestDb, seedOrg, type TestDb } from './test-db.ts';

const MARK = 'PRIVATE-WORDS';
/** They may never be changed or deleted (addendum 2.8), so what a reviewer typed stays in them. */
const LOGS = ['decisions', 'proposal_events', 'usage_ledger'];
let db: TestDb;
let n = 0;

beforeAll(async () => {
  db = await createTestDb('delete_site');
});
afterAll(async () => {
  await db.drop();
});

const org = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const seed = async () => {
  const orgId = org();
  const ids = await seedOrg(db.sql, orgId);
  return { orgId, siteId: ids['site'] ?? '', runId: ids['run'] ?? '', findingId: ids['finding'] };
};
/** The seed leaves its run queued; a site with an unfinished scan is refused. */
const finished = async () => {
  const s = await seed();
  await db.sql`update scan_runs set status = 'ready' where id = ${s.runId}`;
  return s;
};
const tables = async () =>
  (
    await db.sql<{ t: string }[]>`
      select table_name as t from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`
  ).map((r) => r.t);
/** Every row of the database as text, by table, for the rows `where` picks. */
const dump = async (where = 'true') => {
  const out: Record<string, string[]> = {};
  for (const t of await tables()) {
    const rows = await db.sql.unsafe<{ r: string }[]>(
      `select x::text as r from (select * from ${t}) x where ${where.replaceAll('$row', 'x::text')} order by 1`,
    );
    out[t] = rows.map((r) => r.r);
  }
  return out;
};
const codeOf = async (work: Promise<unknown>) => {
  const e: unknown = await work.then(
    () => null,
    (x: unknown) => x,
  );
  return e instanceof DomainError ? e.code : e;
};
const crop = async (blobs: BlobStore, findingId: string | undefined, byte: number) => {
  const ref = await blobs.put(new Uint8Array([byte]), 'image/png');
  await db.sql`update findings set evidence = ${db.sql.json({ crop: ref })} where id = ${findingId ?? ''}`;
  return ref;
};

/** In an order the foreign keys allow. */
const COPIED = [
  ...['sites', 'scan_runs', 'pages', 'findings', 'proposals', 'agent_traces', 'llm_calls'],
  ...['fix_previews', 'review_flags', 'fix_jobs', 'report_links'],
];
/** A second site in the same organisation: a copy of every row, each marked with the new site's id. */
const neighbour = async (s: { orgId: string }): Promise<{ siteId: string; runId: string }> => {
  const mark = org();
  const ids: Record<string, string> = {};
  for (const t of [...COPIED, 'site_connections', 'exports']) {
    const [row] = await db.sql.unsafe<{ r: Record<string, unknown> }[]>(
      `select to_jsonb(x) as r from ${t} x where org_id = $1`,
      [s.orgId],
    );
    const id = t === 'sites' ? mark : crypto.randomUUID();
    ids[`${t.replace(/^scan_/, '').replace(/s$/, '')}_id`] = id;
    const r: Record<string, unknown> = { ...row?.r, id };
    for (const [k, v] of Object.entries(ids)) if (r[k]) r[k] = v;
    if (t === 'sites') r['base_url'] = 'https://second.test/';
    if (t === 'report_links') r['token_hash'] = `\\x${Buffer.from(mark).toString('hex')}`;
    await db.sql.unsafe(
      `insert into ${t} select (jsonb_populate_record(null::${t}, $1::jsonb)).*`,
      [db.sql.json(r as never)] as never,
    );
  }
  return { siteId: mark, runId: ids['run_id'] ?? '' };
};

describe('deleteSite', () => {
  it('FR-41: leaves none of the site’s words anywhere but in the permanent logs', async () => {
    const s = await finished();
    // Put the mark in every free text and JSON column of every table that hangs off a site or a run,
    // so a column added later is covered without anyone remembering this test.
    const columns = await db.sql<{ t: string; c: string; type: string }[]>`
      select table_name as t, column_name as c, data_type as type from information_schema.columns c
      where table_schema = 'public' and data_type in ('text', 'jsonb', 'ARRAY')
        and (table_name = 'sites' or exists (select 1 from information_schema.columns k
          where k.table_name = c.table_name and k.column_name in ('run_id', 'site_id')))
        and table_name <> all(${LOGS})`;
    const marked = new Set<string>();
    for (const { t, c, type } of columns) {
      const value =
        type === 'jsonb' ? `'{"x":"${MARK}"}'::jsonb` : type === 'ARRAY' ? null : `'${MARK}'`;
      const key = t === 'sites' ? 'id' : t === 'scan_runs' ? 'id' : null;
      const mine = key
        ? `${key} = '${t === 'sites' ? s.siteId : s.runId}'`
        : `org_id = '${s.orgId}'`;
      if (value === null) continue;
      await db.sql.unsafe(`update ${t} set ${c} = ${value} where ${mine}`).then(
        () => marked.add(`${t}.${c}`),
        (e: unknown) => {
          // Only a column with a fixed list of values may refuse the mark.
          if ((e as { code?: string }).code !== '23514') throw e as Error;
        },
      );
    }
    for (const c of [
      'pages.served_html',
      'findings.html_snippet',
      'proposals.payload',
      'sites.base_url',
    ])
      expect(marked).toContain(c);
    await db.sql`update organizations set name = 'shop.example' where id = ${s.orgId}`;
    await db.sql`update sites set base_url = 'https://shop.example/' where id = ${s.siteId}`;

    await deleteSite({ sql: db.sql, blobs: new InMemoryBlobStore() }, s);

    const left = Object.entries(await dump(`$row like '%${MARK}%' or $row like '%shop.example%'`));
    expect(left.filter(([, rows]) => rows.length > 0)).toEqual([]);
    expect(await findSites(db.sql, 'https://shop.example')).toEqual([]);
  });

  it('FR-41: touches no other site, in the same organisation or another', async () => {
    const s = await finished();
    const other = await finished();
    const second = await neighbour(s);
    const kept = [other.orgId, second.siteId, second.runId]
      .map((id) => `$row like '%${id}%'`)
      .join(' or ');
    const before = await dump(kept);
    // Both neighbours have a row in every table the deletion touches, so none can go unnoticed.
    for (const t of [...COPIED, 'site_connections', 'exports'])
      expect(before[t]?.length, t).toBeGreaterThanOrEqual(2);

    await deleteSite({ sql: db.sql, blobs: new InMemoryBlobStore() }, s);

    expect(await dump(kept)).toEqual(before);
  });

  it('FR-41: the permanent logs stay exactly as they were', async () => {
    const s = await finished();
    const logs = async () => {
      const all = await dump(`$row like '%${s.orgId}%'`);
      return LOGS.map((t) => all[t]);
    };
    const before = await logs();
    expect(before.every((rows) => rows?.length === 1)).toBe(true);
    await deleteSite({ sql: db.sql, blobs: new InMemoryBlobStore() }, s);
    expect(await logs()).toEqual(before);
  });

  it('FR-41: a site with nothing in the permanent logs goes completely', async () => {
    const s = await finished();
    const [bare] = await db.sql<{ id: string }[]>`
      insert into sites (org_id, base_url) values (${s.orgId}, 'https://bare.test') returning id`;
    const siteId = bare?.id ?? '';
    await deleteSite({ sql: db.sql, blobs: new InMemoryBlobStore() }, { orgId: s.orgId, siteId });
    expect(await db.sql`select 1 from sites where id = ${siteId}`).toHaveLength(0);
  });

  it('FR-41: deletes the site’s pictures, but not one that another site still shows', async () => {
    const [s, other] = [await finished(), await finished()];
    const blobs = new InMemoryBlobStore();
    const shared = await crop(blobs, other.findingId, 1);
    await crop(blobs, s.findingId, 1);
    const own = await blobs.put(new Uint8Array([2]), 'image/png');
    await db.sql`update fix_previews set crop = ${own} where org_id = ${s.orgId}`;

    const done = await deleteSite({ sql: db.sql, blobs }, s);

    expect(await blobs.get(own)).toBeNull();
    expect(await blobs.get(shared)).not.toBeNull();
    expect(done).toMatchObject({ pictures: 1, sharedPictures: 1 });
  });

  it('FR-41: a report link to the site stops working', async () => {
    const s = await finished();
    const token = 'a'.repeat(43);
    const at = new Date('2026-12-29T10:00:00Z');
    await asApp(db.sql, s.orgId, (tx) =>
      createReportLink(tx, {
        orgId: s.orgId,
        runId: s.runId,
        token,
        expiresAt: new Date('2027-01-29T10:00:00Z'),
      }),
    );
    expect(await resolveReportLink(db.sql, token, at)).not.toBeNull();
    await deleteSite({ sql: db.sql, blobs: new InMemoryBlobStore() }, s);
    expect(await resolveReportLink(db.sql, token, at)).toBeNull();
  });

  it('FR-41: refuses while a scan of the site is running, and changes nothing', async () => {
    const s = await seed(); // its run is queued
    const before = await dump(`$row like '%${s.orgId}%'`);
    expect(await codeOf(deleteSite({ sql: db.sql, blobs: new InMemoryBlobStore() }, s))).toBe(
      'SITE_BUSY',
    );
    expect(await dump(`$row like '%${s.orgId}%'`)).toEqual(before);
  });

  it('FR-41: stops when none of the pictures are in the store it was given', async () => {
    const s = await finished();
    await crop(new InMemoryBlobStore(), s.findingId, 3);
    const before = await dump(`$row like '%${s.orgId}%'`);
    expect(await codeOf(deleteSite({ sql: db.sql, blobs: new InMemoryBlobStore() }, s))).toBe(
      'WRONG_BLOB_STORE',
    );
    expect(await dump(`$row like '%${s.orgId}%'`)).toEqual(before);
  });

  it('FR-41: when a picture cannot be deleted, the rows stay, so it can be tried again', async () => {
    const s = await finished();
    const blobs = new InMemoryBlobStore();
    const ref = await crop(blobs, s.findingId, 4);
    const broken: BlobStore = {
      put: (b, t) => blobs.put(b, t),
      get: (r) => blobs.get(r),
      delete: () => Promise.reject(new Error('disk')),
    };
    const before = await dump(`$row like '%${s.orgId}%'`);
    await expect(deleteSite({ sql: db.sql, blobs: broken }, s)).rejects.toThrow('disk');
    expect(await dump(`$row like '%${s.orgId}%'`)).toEqual(before);
    await deleteSite({ sql: db.sql, blobs }, s);
    expect(await blobs.get(ref)).toBeNull();
  });

  it('FR-41: a site id from another organisation deletes nothing', async () => {
    const [s, other] = [await finished(), await finished()];
    const before = await dump();
    const wrong = deleteSite(
      { sql: db.sql, blobs: new InMemoryBlobStore() },
      { orgId: s.orgId, siteId: other.siteId },
    );
    expect(await codeOf(wrong)).toBe('NOT_FOUND');
    expect(await dump()).toEqual(before);
  });
});

it('FR-41: the preview counts what is there and changes nothing', async () => {
  const s = await finished();
  const before = await dump();
  expect(await siteContents(db.sql, s)).toMatchObject({
    scans: 1,
    pages: 1,
    findings: 1,
    links: 1,
  });
  expect(await dump()).toEqual(before);
});

it('FR-41: finds a site by its address in every organisation, with or without the last slash', async () => {
  const [a, b] = [await finished(), await finished()];
  for (const s of [a, b])
    await db.sql`update sites set base_url = 'https://same.test/' where id = ${s.siteId}`;
  await db.sql`update sites set base_url = 'https://same.test/shop/' where id = ${(await finished()).siteId}`;
  const found = await findSites(db.sql, 'https://same.test');
  expect(found.map((f) => f.siteId).sort()).toEqual([a.siteId, b.siteId].sort());
});
