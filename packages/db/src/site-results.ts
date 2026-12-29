// What people decided about one site, scan by scan (FR-42, D-111). Read only.
import type { Sql } from 'postgres';
import type { SiteRef } from './delete-site.ts';
import { ADVICE } from './scans.ts';
import { asApp } from './session.ts';

export type ScanResults = {
  status: string;
  startedAt: Date | null;
  /** Null while it runs. */
  seconds: number | null;
  /** Null when it cannot be told apart from another scan's. */
  costMicros: number | null;
  pages: number;
  pagesFailed: number;
  problems: number;
  /** Working fixes made without the site's code: nobody can accept or reject these in Tenji. */
  previews: number;
  /** Fixes a person was asked about. An edited fix counts once, not again as its new version. */
  offered: number;
  accepted: number;
  edited: number;
  rejected: { title: string; reason: string | null }[];
  undecided: number;
  undone: number;
  questions: number;
  answered: number;
};

export async function siteResults(sql: Sql, { orgId, siteId }: SiteRef): Promise<ScanResults[]> {
  return asApp(sql, orgId, async (tx) => {
    const rows = await tx<ScanResults[]>`
      with asked as (
        select p.run_id, p.kind, p.status, p.payload->>'title' as title, p.created_at, p.id,
          d.action, d.reason
        from proposals p
        left join decisions d on d.proposal_id = p.id
        where p.status not in ('blocked', 'failed_verification', 'declined')
          and not exists (select 1 from decisions e
            where e.proposal_id = p.supersedes_id and e.action = 'edit_approve')
      )
      select r.status, r.started_at as "startedAt",
        extract(epoch from r.finished_at - r.started_at)::int as seconds,
        (select count(*)::int from pages where run_id = r.id) as pages,
        (select count(*)::int from pages where run_id = r.id and scan_error is not null)
          as "pagesFailed",
        (select count(*)::int from findings where run_id = r.id and rule_id <> ${ADVICE})
          as problems,
        (select count(*)::int from fix_previews where run_id = r.id and verified) as previews,
        a.*,
        -- The ledger seldom names the scan, so its time is used, unless another scan shares it.
        case when r.finished_at is not null and not exists (select 1 from scan_runs o
            where o.id <> r.id and o.started_at < r.finished_at
              and coalesce(o.finished_at, 'infinity') > r.started_at)
          then (select coalesce(sum(cost_micros), 0)::float8 from usage_ledger
            where created_at between r.started_at and r.finished_at) end as "costMicros"
      from scan_runs r
      cross join lateral (
        select
          count(*) filter (where kind = 'patch')::int as offered,
          count(*) filter (where kind = 'patch' and action = 'approve')::int as accepted,
          count(*) filter (where action = 'edit_approve')::int as edited,
          coalesce(jsonb_agg(jsonb_build_object('title', title, 'reason', reason)
            order by created_at, id) filter (where action = 'reject'), '[]') as rejected,
          count(*) filter (where kind = 'patch' and action is null)::int as undecided,
          count(*) filter (where status = 'reverted')::int as undone,
          count(*) filter (where kind = 'needs_input')::int as questions,
          count(*) filter (where action = 'answer')::int as answered
        from asked where run_id = r.id
      ) a
      where r.site_id = ${siteId}
      order by r.created_at, r.started_at, r.id`;
    return [...rows];
  });
}
