// Share links for the URL-only report (FR-27, D-044). Callers of create and revoke pass a
// transaction that already runs as the app role with app.org_id set.
import { createHash } from 'node:crypto';
import type { Sql, TransactionSql } from 'postgres';
import { ProposalSchema } from '@beacon/core';
import type { LeftReason } from './jobs.ts';
import type { FixPreviewRow } from './previews.ts';
import type { ReviewFlagRow } from './reviews.ts';
import { ADVICE, type Heading, type KeyboardPath, type ReportedIssue } from './scans.ts';
import { asApp, setLocal } from './session.ts';

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createReportLink(
  tx: TransactionSql,
  {
    orgId,
    runId,
    token,
    expiresAt,
    canReview = false,
  }: {
    orgId: string;
    runId: string;
    token: string;
    expiresAt: Date;
    /** A reviewer link (D-055) may approve, reject and export; a share link only shows. */
    canReview?: boolean;
  },
): Promise<{ id: string }> {
  const [row] = await tx<{ id: string }[]>`
    insert into report_links (org_id, run_id, token_hash, expires_at, can_review)
    values (${orgId}, ${runId}, decode(${hashOf(token)}, 'hex'), ${expiresAt}, ${canReview})
    returning id`;
  if (!row) throw new Error('report link not created');
  return row;
}

/** Revokes a link of the current org; a link of another org is not visible, so nothing changes. */
export async function revokeReportLink(
  tx: TransactionSql,
  { id, at }: { id: string; at: Date },
): Promise<void> {
  await tx`update report_links set revoked_at = ${at} where id = ${id} and revoked_at is null`;
}

/** The org and run a token opens at `at`, or null when it is unknown, expired or revoked. */
/** What `linkIn` needs set first: the row is visible only to someone who holds its token. */
export const linkSettings = (token: string) => ({ 'app.report_token_hash': hashOf(token) });

export async function linkIn(
  tx: TransactionSql,
  at: Date,
): Promise<{ orgId: string; runId: string } | null> {
  const [row] = await tx<{ org_id: string; run_id: string }[]>`
    select org_id, run_id from report_links
    where revoked_at is null and expires_at > ${at}`;
  return row ? { orgId: row.org_id, runId: row.run_id } : null;
}

export async function resolveReportLink(
  sql: Sql,
  token: string,
  at: Date,
): Promise<{ orgId: string; runId: string } | null> {
  if (token === '') return null;
  return asApp(sql, null, (tx) => linkIn(tx, at), linkSettings(token));
}

/** A style sheet colour (FR-18): the colours before, the new one, and the picture before. */
type ColourChange = {
  before: NonNullable<ReportedIssue['colors']>;
  after: string;
  beforeCrop: string | null;
};

export type ReportRows = {
  siteUrl: string;
  scannedAt: string;
  pages: { url: string; error: string | null }[];
  issues: {
    pageUrl: string;
    ruleId: string;
    actionable: boolean;
    impact: string;
    selector: string;
    html: string;
    help: string | null;
    tags: string[];
    crop: string | null;
    /** The view it shows up in, when that is not the wide, light one (FR-37). */
    view?: string;
    /** Weak contrast only (D-085). */
    colors?: ReportedIssue['colors'];
  }[];
  /** Pages the agent reviewed (D-048); a page missing here had no review or it did not finish. */
  reviewedPages: string[];
  reviewFlags: (ReviewFlagRow & { pageUrl: string })[];
  /** The run's proposed fixes, for the reviewer (FR-10, D-054). */
  fixes: {
    id: string;
    status: string;
    title: string;
    rationale: string;
    ruleId: string;
    pageUrl: string;
    file: string;
    diff: string | undefined;
    risk: string | undefined;
    announcedBefore: string | null;
    announcedAfter: string | null;
    crop: string | null;
    /** FR-24 (D-061): present when the fix is one set_attr op a reviewer may edit. */
    edit?: { name: string; value: string };
    colour?: ColourChange;
  }[];
  /** Questions the agent is waiting on a reviewer to answer (addendum 1.3, D-064). */
  questions: {
    id: string;
    title: string;
    rationale: string;
    pageUrl: string;
    file: string;
    question: { text: string; options: string[] };
  }[];
  pullRequests: { number: number; url: string; branch: string; proposalIds: string[] }[];
  /** Fixes Beacon would make, verified on a copy of the live page (URL-only report, D-056). */
  previews: (Omit<FixPreviewRow, 'colour'> & { pageUrl: string; colour?: ColourChange })[];
  /** The rule of each fix that could not be written, once per fix (FR-35). */
  unwritten: string[];
  /**
   * Elements a finished job made no fix for, and why (D-098). `reason` is null for older runs;
   * 'colour_line' is faint text whose line cannot be changed safely, with the scanner's code (D-100).
   */
  left: {
    pageUrl: string;
    ruleId: string;
    selector: string;
    html: string;
    reason: LeftReason | 'colour_line' | null;
    note: string | null;
  }[];
  /** The path the Tab key takes through each page it was tried on (FR-36). */
  keyboard: (KeyboardPath & { pageUrl: string })[];
  /** Each page's headings in order, for the pages where they were read (FR-40). */
  headings: { pageUrl: string; headings: Heading[] }[];
  /** The last finished scan of the same site (FR-48). */
  previous?: Pick<ReportRows, 'scannedAt' | 'pages' | 'issues' | 'titles' | 'headings'> & {
    sameChecks: boolean;
  };
  /** Each page's title, as written in its HTML (FR-45). */
  titles: { pageUrl: string; title: string }[];
  /** Whether every page that loaded was also checked in the other views (FR-37). */
  views: boolean;
  /** What the checks could not decide, for a person (FR-17, addendum A.5). */
  undecided: {
    pageUrl: string;
    ruleId: string;
    selector: string;
    html: string;
    help: string;
    reason: string;
  }[];
};

/** A run as the report reads it, under the caller's org (asApp with the link's org). */
/**
 * The name of the member who asked for the run, shown as the report's sender (D-076). Users are
 * visible only through a membership in the current org, so an outsider's name never shows.
 */
export async function reportSender(tx: TransactionSql, runId: string): Promise<string | null> {
  const [row] = await tx<{ name: string | null }[]>`
    select u.name from scan_runs r join users u on u.email = r.requested_by where r.id = ${runId}`;
  return row?.name ?? null;
}

/** The scan before this one: finished, and of the same site. */
const lastRun = (tx: TransactionSql) => tx`
  select b.id from scan_runs b join scan_runs a on a.site_id = b.site_id and b.started_at < a.started_at
  where a.id = current_setting('app.run_id')::uuid and b.status = 'ready'
  order by b.started_at desc limit 1`;

export async function loadReportInput(tx: TransactionSql, runId: string): Promise<ReportRows> {
  await setLocal(tx, { 'app.run_id': runId });
  // Asked together: one wait for a far-away database, not one for each (D-107).
  // The run is set once, so the questions carry no values: on a new connection the driver sends a
  // question that does on its own, and holds back every one after it.
  const [
    [run],
    pages,
    issues,
    reviewed,
    flags,
    proposals,
    prs,
    previews,
    unwritten,
    left,
    unsafe,
    keyboard,
    headings,
    titles,
    undecided,
    [seen],
    [last],
    lastPages,
    lastIssues,
  ] = await Promise.all([
    tx<{ base_url: string; scanned_at: Date }[]>`
    select s.base_url, coalesce(r.started_at, r.created_at) as scanned_at
    from scan_runs r join sites s on s.id = r.site_id where r.id = current_setting('app.run_id')::uuid`,
    tx<{ url: string; error: string | null }[]>`
    select url, scan_error as error from pages where run_id = current_setting('app.run_id')::uuid order by url`,
    tx<
      (Omit<ReportRows['issues'][number], 'colors' | 'view'> & {
        colors: ReportedIssue['colors'] | null;
        view: string | null;
      })[]
    >`
    select p.url as "pageUrl", f.rule_id as "ruleId", f.actionable, f.impact, f.selector,
      f.html_snippet as html, f.help, f.tags, f.evidence->>'crop' as crop,
      f.evidence->>'view' as view, f.evidence->'colors' as colors
    from findings f join pages p on p.id = f.page_id
    where f.run_id = current_setting('app.run_id')::uuid and f.rule_id <> 'vague-link'
    order by p.url, f.selector, f.rule_id`,
    tx<{ url: string }[]>`
    select url from pages where run_id = current_setting('app.run_id')::uuid and reviewed_at is not null order by url`,
    tx<(ReviewFlagRow & { pageUrl: string })[]>`
    select p.url as "pageUrl", r.candidate, r.kind, r.selector, r.current_text as text, r.reason,
      r.suggestion, r.crop
    from review_flags r join pages p on p.id = r.page_id
    where r.run_id = current_setting('app.run_id')::uuid
      -- Advice that now has a fix is one entry, the fix (FR-39).
      and not exists (select 1 from findings f
        where f.page_id = r.page_id and f.selector = r.selector and f.rule_id = 'vague-link')
    order by p.url, r.selector`,
    tx<
      {
        id: string;
        status: string;
        payload: unknown;
        announced_before: string | null;
        announced_after: string | null;
        edit_ops: { op: string; name?: string; value?: string }[] | null;
        colors: ReportedIssue['colors'] | null;
      }[]
    >`
    select p.id, p.status, p.payload, p.announced_before, p.announced_after, p.edit_ops,
      f.evidence->'colors' as colors
    from proposals p join findings f on f.id = p.finding_id
    where p.run_id = current_setting('app.run_id')::uuid
      and (p.kind = 'patch' or (p.kind = 'needs_input' and p.status = 'awaiting_input'))
    order by p.id`,
    tx<{ pr_number: number; pr_url: string; branch: string; proposal_ids: string[] }[]>`
    select e.pr_number, e.pr_url, e.branch, e.proposal_ids from exports e
    where e.status = 'pr_open' and e.proposal_ids && (select coalesce(array_agg(id), '{}') from proposals where run_id = current_setting('app.run_id')::uuid)
    order by e.created_at`,
    tx<
      (Omit<FixPreviewRow, 'colour'> & {
        pageUrl: string;
        colour: string | null;
        beforeCrop: string | null;
        colors: ReportedIssue['colors'] | null;
      })[]
    >`
    select pg.url as "pageUrl", v.rule_id as "ruleId", v.title, v.rationale, v.before_html as before,
      v.after_html as after, v.announced_before as "announcedBefore",
      v.announced_after as "announcedAfter", v.verified, v.crop,
      v.colour, v.before_crop as "beforeCrop", f.evidence->'colors' as colors
    from fix_previews v join findings f on f.id = v.finding_id join pages pg on pg.id = f.page_id
    where v.run_id = current_setting('app.run_id')::uuid order by pg.url, v.created_at`,
    tx<{ rule_id: string }[]>`
    select (select f.rule_id from findings f
      where f.run_id = j.run_id and (f.fingerprint = j.fingerprint or f.cause_key = j.cause_key)
      limit 1) as rule_id
    from fix_jobs j where j.run_id = current_setting('app.run_id')::uuid and j.status = 'failed' order by rule_id`,
    // One entry a job, on the first page it was found. A run made from the code saves its questions as
    // proposals instead, so it has neither a reason nor previews here.
    tx<ReportRows['left']>`
    select f.url as "pageUrl", f.rule_id as "ruleId", f.selector, f.html_snippet as html,
      j.left_reason as reason, j.left_note as note
    from fix_jobs j cross join lateral (
      select p.url, f.rule_id, f.selector, f.html_snippet
      from findings f join pages p on p.id = f.page_id
      where f.run_id = j.run_id and (f.fingerprint = j.fingerprint or f.cause_key = j.cause_key)
      order by p.url, f.selector limit 1) f
    where j.run_id = current_setting('app.run_id')::uuid and j.status = 'done'
      and (j.left_reason is not null
        or exists (select 1 from fix_previews where run_id = j.run_id))
      and not exists (select 1 from fix_previews v join findings g on g.id = v.finding_id
        where v.run_id = j.run_id
          and (g.fingerprint = j.fingerprint or g.cause_key = j.cause_key))
    order by f.url, f.selector`,
    tx<ReportRows['left']>`
    select distinct on (f.selector, f.html_snippet, f.evidence->'cause'->>'stop')
      p.url as "pageUrl", f.rule_id as "ruleId", f.selector, f.html_snippet as html,
      'colour_line' as reason, f.evidence->'cause'->>'stop' as note
    from findings f join pages p on p.id = f.page_id
    where f.run_id = current_setting('app.run_id')::uuid and f.evidence->'cause'->>'stop' is not null
    order by f.selector, f.html_snippet, f.evidence->'cause'->>'stop', p.url`,
    tx<{ pageUrl: string; path: KeyboardPath }[]>`
    select url as "pageUrl", keyboard as path from pages
    where run_id = current_setting('app.run_id')::uuid and keyboard is not null order by url`,
    tx<ReportRows['headings']>`
    select url as "pageUrl", headings from pages
    where run_id = current_setting('app.run_id')::uuid and headings is not null order by url`,
    tx<ReportRows['titles']>`
    select * from (
      select url as "pageUrl",
        btrim(substring(coalesce(rendered_html, served_html) from '<title[^>]*>([^<]*)<'), E' \\n\\t') as title
      from pages where run_id = current_setting('app.run_id')::uuid) t
    where title <> '' order by "pageUrl"`,
    tx<ReportRows['undecided']>`
    select p.url as "pageUrl", u.engine_rule as "ruleId", u.target as selector, u.html, u.help, u.reason
    from pages p, jsonb_to_recordset(p.undecided)
      as u(engine_rule text, target text, html text, help text, reason text)
    where p.run_id = current_setting('app.run_id')::uuid order by p.url`,
    tx<{ views: boolean | null }[]>`
    select bool_and(views) as views from pages where run_id = current_setting('app.run_id')::uuid and scan_error is null`,
    tx<{ scanned_at: Date; same_checks: boolean }[]>`
    select started_at as scanned_at,
      agent_version <> 'none' and agent_version =
        (select agent_version from scan_runs where id = current_setting('app.run_id')::uuid) as same_checks
    from scan_runs where id = (${lastRun(tx)})`,
    tx<{ url: string; error: string | null; title: string | null; headings: Heading[] | null }[]>`
    select url, scan_error as error, headings,
      btrim(substring(coalesce(rendered_html, served_html) from '<title[^>]*>([^<]*)<'), E' \\n\\t') as title
    from pages where run_id = (${lastRun(tx)}) order by url`,
    tx<ReportRows['issues']>`
    select p.url as "pageUrl", f.rule_id as "ruleId", f.actionable, f.impact, f.selector, '' as html,
      f.help, f.tags, null as crop
    from findings f join pages p on p.id = f.page_id
    where f.run_id = (${lastRun(tx)}) and f.rule_id <> 'vague-link' order by p.url, f.selector`,
  ]);
  if (!run) throw new Error(`no run ${runId}`);
  // The payload is checked against the contract, so the report never renders a malformed one.
  const valid = proposals.flatMap((p) => {
    const parsed = ProposalSchema.safeParse(p.payload);
    return parsed.success ? [{ ...p, payload: parsed.data }] : [];
  });
  return {
    views: seen?.views === true,
    keyboard: keyboard.map(({ pageUrl, path }) => ({ pageUrl, ...path })),
    headings: [...headings],
    titles: [...titles],
    undecided: [...undecided],
    previews: previews.map(({ colour, beforeCrop, colors, ...p }) =>
      colour !== null && colors
        ? { ...p, colour: { before: colors, after: colour, beforeCrop } }
        : p,
    ),
    unwritten: unwritten.map((r) => r.rule_id),
    left: [...left, ...unsafe],
    ...(last
      ? {
          previous: {
            scannedAt: last.scanned_at.toISOString(),
            sameChecks: last.same_checks,
            pages: lastPages.map(({ url, error }) => ({ url, error })),
            issues: [...lastIssues],
            titles: lastPages.flatMap(({ url, title }) => (title ? [{ pageUrl: url, title }] : [])),
            headings: lastPages.flatMap(({ url, headings: h }) =>
              h ? [{ pageUrl: url, headings: h }] : [],
            ),
          },
        }
      : {}),
    siteUrl: run.base_url,
    scannedAt: run.scanned_at.toISOString(),
    pages: [...pages],
    issues: issues.map(({ colors, view, ...i }) => ({
      ...i,
      ...(colors ? { colors } : {}),
      ...(view === null ? {} : { view }),
    })),
    reviewedPages: reviewed.map((r) => r.url),
    reviewFlags: [...flags],
    questions: valid.flatMap((p) =>
      p.payload.kind === 'needs_input'
        ? [
            {
              id: p.id,
              title: p.payload.title,
              rationale: p.payload.rationale,
              pageUrl: p.payload.target.page_url,
              file: p.payload.target.file,
              question: p.payload.question,
            },
          ]
        : [],
    ),
    fixes: valid
      .filter((p) => p.payload.kind === 'patch')
      .map((p) => ({
        id: p.id,
        status: p.status,
        title: p.payload.title,
        rationale: p.payload.rationale,
        ruleId: p.payload.rule.id,
        pageUrl: p.payload.target.page_url,
        file: p.payload.target.file,
        diff: p.payload.change?.diff,
        risk: p.payload.risk?.level,
        announcedBefore: p.announced_before,
        announcedAfter: p.announced_after,
        crop: p.payload.evidence.after_screenshot,
        ...(p.payload.rule.id === ADVICE ? {} : editableOf(p.edit_ops)),
        ...colourOf(p.edit_ops, p.colors, p.payload.evidence.before_screenshot),
      })),
    pullRequests: prs.map((e) => ({
      number: e.pr_number,
      url: e.pr_url,
      branch: e.branch,
      proposalIds: e.proposal_ids,
    })),
  };
}

/** Whether a crop belongs to the run, so a link serves only its own run's crops. */
export async function runHasCrop(tx: TransactionSql, runId: string, ref: string): Promise<boolean> {
  const [row] = await tx<{ found: boolean }[]>`
    select exists (select 1 from findings where run_id = ${runId} and evidence->>'crop' = ${ref})
      or exists (select 1 from pages where run_id = ${runId} and keyboard->>'picture' = ${ref})
      or exists (select 1 from review_flags where run_id = ${runId} and crop = ${ref})
      or exists (select 1 from proposals where run_id = ${runId}
        and ${ref} in (payload->'evidence'->>'before_screenshot',
          payload->'evidence'->>'after_screenshot'))
      or exists (select 1 from fix_previews where run_id = ${runId}
        and ${ref} in (crop, before_crop)) as found`;
  return row?.found ?? false;
}

/** The org and run a reviewer token may act on at `at`; null for share links and anything else. */
export async function resolveReviewLink(
  sql: Sql,
  token: string,
  at: Date,
): Promise<{ orgId: string; runId: string } | null> {
  if (token === '') return null;
  const [row] = await asApp(sql, null, async (tx) => {
    await tx`select set_config('app.report_token_hash', ${hashOf(token)}, true)`;
    return tx<{ org_id: string; run_id: string }[]>`
      select org_id, run_id from report_links
      where can_review and revoked_at is null and expires_at > ${at}`;
  });
  return row ? { orgId: row.org_id, runId: row.run_id } : null;
}

/** FR-24 (D-061): a fix made of exactly one set_attr op can have its value edited by a reviewer. */
function editableOf(
  ops: { op: string; name?: string; value?: string }[] | null,
): { edit: { name: string; value: string } } | Record<string, never> {
  const [op] = ops ?? [];
  return ops?.length === 1 &&
    op?.op === 'set_attr' &&
    op.name !== undefined &&
    op.value !== undefined
    ? { edit: { name: op.name, value: op.value } }
    : {};
}

/** Both colours and the picture before, when the fix is a style sheet colour (FR-18). */
function colourOf(
  ops: { op: string; value?: string }[] | null,
  before: ReportedIssue['colors'] | null,
  beforeCrop: string | null,
): { colour?: ColourChange } {
  const [op] = ops ?? [];
  return op?.op === 'set_colour' && op.value !== undefined && before
    ? { colour: { before, after: op.value, beforeCrop } }
    : {};
}
