// Deletes what Tenji keeps about one site (FR-41, addendum 2.11, D-110). The audit log, the decisions
// and the cost ledger can never be deleted, so the rows they point at stay, emptied of content.
import { DomainError, type BlobStore } from '@beacon/core';
import type { Sql, TransactionSql } from 'postgres';
import { asApp } from './session.ts';

export type SiteRef = { orgId: string; siteId: string };

/** The tables with a run_id that can hold a picture's blob ref. */
const WITH_PICTURES = [
  'pages',
  'findings',
  'fix_previews',
  'review_flags',
  'proposals',
  'agent_traces',
  'llm_calls',
];
const REFS = `'blob://sha256/[0-9a-f]{64}\\.png'`;

/** Every record of a site with exactly this address, in any organisation. For an operator only. */
export async function findSites(
  sql: Sql,
  baseUrl: string,
): Promise<(SiteRef & { baseUrl: string })[]> {
  await mustSeeEverything(sql);
  return sql<(SiteRef & { baseUrl: string })[]>`
    select org_id as "orgId", id as "siteId", base_url as "baseUrl" from sites
    where rtrim(base_url, '/') = rtrim(${baseUrl}, '/') and deleted_at is null order by created_at, id`;
}

/** Row security hides other organisations' rows without an error, so "not found" would prove nothing. */
async function mustSeeEverything(sql: Sql): Promise<void> {
  const [role] = await sql<{ ok: boolean }[]>`
    select rolsuper or rolbypassrls as ok from pg_roles where rolname = current_user`;
  if (!role?.ok) throw new Error('this needs a database login that can see every organisation');
}

/** What a site holds, for an operator to read before deleting it. */
export async function siteContents(sql: Sql, { orgId, siteId }: SiteRef) {
  return asApp(sql, orgId, async (tx) => {
    const [row] = await tx<{ scans: number; pages: number; findings: number; links: number }[]>`
      with r as (select id from scan_runs where site_id = ${siteId})
      select (select count(*)::int from r) as scans,
        (select count(*)::int from pages where run_id in (select id from r)) as pages,
        (select count(*)::int from findings where run_id in (select id from r)) as findings,
        (select count(*)::int from report_links where run_id in (select id from r)) as links`;
    const { scans = 0, pages = 0, findings = 0, links = 0 } = row ?? {};
    return { scans, pages, findings, links, pictures: (await refsOf(tx, siteId)).length };
  });
}

/** The pictures a site's rows point at, or with `others`, those that any other site points at. */
async function refsOf(tx: Sql | TransactionSql, siteId: string, others = false): Promise<string[]> {
  const each = WITH_PICTURES.map(
    (t) => `select (regexp_matches(x::text, ${REFS}, 'g'))[1] as ref from ${t} x
      where ${others ? 'x.run_id is null or not' : ''} x.run_id in (select id from scan_runs where site_id = $1)`,
  );
  // shortcut: reads every row as text; index the refs when the database outgrows one operator.
  const rows = await tx.unsafe<{ ref: string }[]>(
    `select distinct ref from (${each.join(' union all ')}) r`,
    [siteId],
  );
  return rows.map((r) => r.ref);
}

/** All or nothing: when a picture cannot be deleted, no row is, so the same call can be made again. */
export async function deleteSite(
  { sql, blobs }: { sql: Sql; blobs: BlobStore },
  { orgId, siteId }: SiteRef,
): Promise<{ pictures: number; sharedPictures: number }> {
  await mustSeeEverything(sql);
  return asApp(sql, orgId, async (tx) => {
    // The lock also holds back a new scan, whose row must point at this one.
    const [site] = await tx<{ host: string | null }[]>`
      select substring(base_url from '://([^/]+)') as host from sites
      where id = ${siteId} and deleted_at is null for update`;
    if (!site) throw new DomainError('NOT_FOUND', 'no such site in this organisation');
    const busy = await tx`
      select 1 from scan_runs where site_id = ${siteId}
        and status in ('queued', 'scanning', 'fixing', 'verifying') limit 1`;
    if (busy.length) throw new DomainError('SITE_BUSY', 'a scan of this site is still running');

    const refs = await refsOf(tx, siteId);
    // Pictures are stored by their content, so two sites can share one. Asked outside this
    // organisation's view, on purpose: its answer only ever keeps a picture.
    const elsewhere = new Set(refs.length ? await refsOf(sql, siteId, true) : []);
    const own = refs.filter((r) => !elsewhere.has(r));
    const found = await Promise.all(own.map(async (r) => (await blobs.get(r)) !== null));
    if (own.length && !found.includes(true))
      throw new DomainError('WRONG_BLOB_STORE', 'none of this site’s pictures are in this store');

    const runs = tx`(select id from scan_runs where site_id = ${siteId})`;
    await tx`delete from agent_traces where run_id in ${runs}`;
    await tx`delete from llm_calls where run_id in ${runs}`;
    await tx`delete from fix_previews where run_id in ${runs}`;
    await tx`delete from review_flags where run_id in ${runs}`;
    await tx`delete from fix_jobs where run_id in ${runs}`;
    await tx`delete from report_links where run_id in ${runs}`;
    await tx`delete from exports where site_id = ${siteId}`;
    await tx`delete from site_connections where site_id = ${siteId}`;
    // Decisions and audit events point at proposals, and those at a finding, a page and a run.
    await tx`
      delete from findings f where run_id in ${runs}
        and not exists (select 1 from proposals p where p.finding_id = f.id)`;
    await tx`
      delete from pages g where run_id in ${runs}
        and not exists (select 1 from findings f where f.page_id = g.id)`;
    await tx`
      delete from scan_runs r where site_id = ${siteId}
        and not exists (select 1 from proposals p where p.run_id = r.id)
        and not exists (select 1 from usage_ledger u where u.run_id = r.id)`;
    await tx`
      update proposals set payload = '{}', schema_version = 'deleted', confidence = null,
        base_commit_sha = '', base_content_hash = '', target_file_hash = '',
        announced_before = null, announced_after = null, edit_ops = null
      where run_id in ${runs}`;
    await tx`
      update findings set fingerprint = id::text, selector = '', html_snippet = '', evidence = '{}',
        rule_id = '', engine_rule = '', impact = '', help = null, tags = '{}', cause_key = null,
        mapped_file = null, mapped_start_line = null, mapped_end_line = null, map_confidence = null
      where run_id in ${runs}`;
    await tx`
      update pages set url = 'deleted:' || id, screenshot_ref = null, served_html = null,
        rendered_html = null, visible_text = null, scan_error = null, undecided = '[]',
        keyboard = null, headings = null
      where run_id in ${runs}`;
    await tx`
      update scan_runs set requested_by = null, base_commit_sha = '', budget = '{}',
        agent_version = '', prompt_version = '', model_name = '', engine_version = ''
      where site_id = ${siteId}`;
    const gone = await tx`
      delete from sites where id = ${siteId}
        and not exists (select 1 from scan_runs where site_id = ${siteId}) returning id`;
    if (!gone.length)
      await tx`
        update sites set base_url = 'deleted:' || id, deleted_at = now(), verified_at = null,
          ownership_token = null, ownership_verified_at = null, autonomy_config = default
        where id = ${siteId}`;
    // An organisation made for one site carries its address as a name (pnpm site add).
    await tx`update organizations set name = 'Deleted site' where name = ${site.host}
      and not exists (select 1 from sites where deleted_at is null)`;

    for (const ref of own) await blobs.delete(ref);
    return { pictures: own.length, sharedPictures: refs.length - own.length };
  });
}
