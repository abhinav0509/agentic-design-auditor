// Storing a run's scanned pages (v1.0 §9.1 steps 1-4 and 6, FR-05, NFR-03, D-038). Callers pass a
// transaction that already runs as the app role with app.org_id set.
import { fingerprint, parseBlobRef, type RawFinding } from '@beacon/core';
import type { Sql, TransactionSql } from 'postgres';
import { enqueueColourJob, enqueueFixJob } from './jobs.ts';

/** Tenji's own advice, stored as a finding only so its fix has one: never a problem (FR-39). */
export const ADVICE = 'vague-link';

export type PageScan = {
  orgId: string;
  runId: string;
  url: string;
  /** The HTML the scan fetched, and the page's visible text (untrusted content). */
  served: string;
  /** The page as rendered, inert (FR-33, D-091); null when the scanner did not keep it. */
  rendered?: string | null;
  text: string;
  /** As the scanner reports them, with the engine's own rule id (the verifier needs it). */
  findings: (RawFinding & { engine_rule: string })[];
  /** Violations outside the fixable rules: stored for the report, never fixed (FR-29, D-041). */
  reported?: ReportedIssue[];
  /** What axe could not decide (addendum A.5): shown for a person to check, never counted. */
  undecided?: UndecidedCheck[];
  /** The path the Tab key takes (FR-36, D-103). */
  keyboard?: KeyboardPath;
  /** Whether the small, large, touch and dark views were checked (FR-37). */
  views?: boolean;
  /** The headings a screen reader gets, in order (FR-40); null when they could not be read. */
  headings?: Heading[] | null;
  /** Blob refs of element crops by target (FR-29, D-042). */
  crops?: Record<string, string>;
};

export type Heading = { level: number; text: string };

export type KeyboardPath = {
  stops: { target: string; kind: string; name: string }[];
  /** Blob ref of the page with its stops numbered. */
  picture: string | null;
  complete: boolean;
  blocked: boolean;
};

export type UndecidedCheck = {
  engine_rule: string;
  target: string;
  html: string;
  help: string;
  reason: string;
};

export type ReportedIssue = {
  page_url: string;
  engine_rule: string;
  impact: string;
  target: string;
  html: string;
  help: string;
  tags: string[];
  /** Weak contrast only (D-085). */
  colors?: { text: string; background: string; ratio: number; needed: number; haze?: number };
  /** Weak contrast only: the line that sets the colour, or why it cannot be changed (FR-18). */
  cause?: ColourLine | { stop: string };
  /** The view it shows up in, and the blob ref of a picture taken there (FR-37). */
  view?: string;
  crop?: string;
};

/** A `color` declaration in a style sheet, with zero-based positions as the browser counts them. */
export type ColourLine = {
  sheet: string;
  range: { startLine: number; startColumn: number; endLine: number; endColumn: number };
  value: string;
  inherited: boolean;
};

/**
 * Stores one scanned page, its findings and one fix job per fingerprint, plus its reported issues
 * (no job). Saving the same page again
 * (a retried scan step) adds nothing; the same fingerprint on another page shares its job.
 */
export async function savePageScan(tx: TransactionSql, scan: PageScan): Promise<void> {
  const { orgId, runId, url } = scan;
  const crops = scan.crops ?? {};
  const { keyboard } = scan;
  if (keyboard?.picture) parseBlobRef(keyboard.picture);
  for (const ref of Object.values(crops)) parseBlobRef(ref); // only blob refs reach the table
  const evidence = (target: string) => {
    const crop = crops[target];
    return crop === undefined ? {} : { crop };
  };
  await tx`
    insert into pages (org_id, run_id, url, served_html, rendered_html, visible_text, undecided,
      keyboard, views, headings)
    values (${orgId}, ${runId}, ${url}, ${scan.served}, ${scan.rendered ?? null}, ${scan.text},
      ${tx.json(scan.undecided ?? [])}, ${keyboard ? tx.json(keyboard) : null}, ${scan.views ?? false},
      ${scan.headings ? tx.json(scan.headings) : null})
    on conflict (run_id, url) do nothing`;
  const [page] = await tx<{ id: string }[]>`
    select id from pages where run_id = ${runId} and url = ${url}`;
  if (!page) throw new Error(`page ${url} vanished`);

  for (const f of scan.findings) {
    const fp = fingerprint(f);
    await tx`
      insert into findings (org_id, run_id, page_id, fingerprint, rule_id, engine_rule, impact,
        selector, html_snippet, evidence)
      values (${orgId}, ${runId}, ${page.id}, ${fp}, ${f.rule_id}, ${f.engine_rule}, ${f.impact},
        ${f.target}, ${f.html}, ${tx.json(evidence(f.target))})
      on conflict (run_id, fingerprint, page_id) do nothing`;
    await enqueueFixJob(tx, { orgId, runId, fingerprint: fp });
  }
  for (const r of scan.reported ?? []) {
    if (r.crop !== undefined) parseBlobRef(r.crop);
    const fp = fingerprint({ ...r, rule_id: r.engine_rule });
    // Without its colours there is nothing to work a shade out from.
    const line = r.cause && 'sheet' in r.cause && r.colors ? r.cause : null;
    const causeKey = line
      ? `${line.sheet}#${String(line.range.startLine)}:${String(line.range.startColumn)}`
      : null;
    await tx`
      insert into findings (org_id, run_id, page_id, fingerprint, rule_id, engine_rule, impact,
        selector, html_snippet, actionable, help, tags, cause_key, evidence)
      values (${orgId}, ${runId}, ${page.id}, ${fp}, ${r.engine_rule}, ${r.engine_rule}, ${r.impact},
        ${r.target}, ${r.html}, false, ${r.help}, ${r.tags}, ${causeKey},
        ${tx.json({
          ...(r.crop === undefined ? evidence(r.target) : { crop: r.crop }),
          ...(r.view === undefined ? {} : { view: r.view }),
          ...(r.colors ? { colors: r.colors } : {}),
          ...(r.cause ? { cause: r.cause } : {}),
        })})
      on conflict (run_id, fingerprint, page_id) do nothing`;
    if (causeKey !== null) await enqueueColourJob(tx, { orgId, runId, causeKey });
  }
}

/** Stores a page that could not be scanned, with its reason (a stable error code), once. */
export async function savePageError(
  tx: TransactionSql,
  { orgId, runId, url, reason }: { orgId: string; runId: string; url: string; reason: string },
): Promise<void> {
  await tx`
    insert into pages (org_id, run_id, url, scan_error) values (${orgId}, ${runId}, ${url}, ${reason})
    on conflict (run_id, url) do nothing`;
}

/** What a fix job works on: its finding (first page in URL order) and that page as scanned. */
export type FixJobInput = {
  findingId: string;
  finding: {
    page_url: string;
    rule_id: string;
    engine_rule: string;
    impact: string;
    target: string;
    html: string;
  };
  page: { url: string; served: string; rendered?: string | null; text: string };
};

export async function loadFixJob(
  tx: TransactionSql,
  { runId, fingerprint: fp }: { runId: string; fingerprint: string },
): Promise<FixJobInput> {
  const [row] = await tx<
    {
      id: string;
      rule_id: string;
      engine_rule: string;
      impact: string;
      selector: string;
      html_snippet: string;
      url: string;
      served_html: string;
      rendered_html: string | null;
      visible_text: string;
    }[]
  >`
    select f.id, f.rule_id, f.engine_rule, f.impact, f.selector, f.html_snippet,
      p.url, p.served_html, p.rendered_html, p.visible_text
    from findings f join pages p on p.id = f.page_id
    where f.run_id = ${runId} and f.fingerprint = ${fp}
    order by p.url limit 1`;
  if (!row) throw new Error(`no finding for fix job ${fp}`);
  return {
    findingId: row.id,
    finding: {
      page_url: row.url,
      rule_id: row.rule_id,
      engine_rule: row.engine_rule,
      impact: row.impact,
      target: row.selector,
      html: row.html_snippet,
    },
    page: {
      url: row.url,
      served: row.served_html,
      rendered: row.rendered_html,
      text: row.visible_text,
    },
  };
}

/** What a colour job works on: the line, and every faint text it styles on the scanned pages. */
export type ColourJobInput = {
  cause: ColourLine;
  /** Every page the scan opened, since the line may colour text where nothing was wrong. */
  pages: string[];
  texts: {
    findingId: string;
    pageUrl: string;
    selector: string;
    colors: NonNullable<ReportedIssue['colors']>;
  }[];
};

/** A colour fix's line and texts, from the finding it is stored under (D-100). */
export const loadColourFix = async (
  tx: TransactionSql,
  { runId, causeKey, ruleId }: { runId: string; causeKey: string | null; ruleId: string },
): Promise<{ colour?: ColourJobInput }> =>
  ruleId === 'color-contrast' && causeKey !== null
    ? { colour: await loadColourJob(tx, { runId, causeKey }) }
    : {};

/** The colour jobs behind the most faint text, for a check that only tries some (FR-32). */
export async function mostUsedColourJobs(
  tx: TransactionSql,
  { runId, max }: { runId: string; max: number },
): Promise<string[]> {
  const rows = await tx<{ fingerprint: string }[]>`
    select j.fingerprint from fix_jobs j
      join findings f on f.run_id = j.run_id and f.cause_key = j.cause_key
    where j.run_id = ${runId} group by j.fingerprint
    order by count(*) desc, j.fingerprint limit ${max}`;
  return rows.map((r) => r.fingerprint);
}

/** Every scanned page as rendered (D-091); null where the copy was too big to keep. */
export async function loadRenderedPages(
  tx: TransactionSql,
  runId: string,
): Promise<{ url: string; rendered: string | null }[]> {
  const rows = await tx<{ url: string; rendered: string | null }[]>`
    select url, rendered_html as rendered from pages
    where run_id = ${runId} and scan_error is null order by url`;
  return [...rows];
}

/** Every scanned page, as served and as copied, for the vague link check (FR-39). */
export async function loadCopies(
  tx: TransactionSql,
  runId: string,
): Promise<{ url: string; served: string; rendered: string | null }[]> {
  const rows = await tx<{ url: string; served: string; rendered: string | null }[]>`
    select url, served_html as served, rendered_html as rendered from pages
    where run_id = ${runId} and served_html is not null order by url`;
  return [...rows];
}

/**
 * A finding for advice that has a fix (FR-39), so the fix has something to belong to. It gets no job,
 * and nothing that counts problems may count it: those queries leave ADVICE out.
 */
export async function saveAdvice(
  tx: TransactionSql,
  { orgId, runId, finding: f }: { orgId: string; runId: string; finding: RawFinding },
): Promise<string> {
  const fp = fingerprint(f);
  await tx`
    insert into findings (org_id, run_id, page_id, fingerprint, rule_id, engine_rule, impact, selector,
      html_snippet)
    select ${orgId}, ${runId}, id, ${fp}, ${f.rule_id}, ${f.rule_id}, ${f.impact}, ${f.target}, ${f.html}
    from pages where run_id = ${runId} and url = ${f.page_url}
    on conflict (run_id, fingerprint, page_id) do nothing`;
  const [row] = await tx<{ id: string }[]>`
    select f.id from findings f join pages p on p.id = f.page_id
    where f.run_id = ${runId} and f.fingerprint = ${fp} and p.url = ${f.page_url}`;
  if (!row) throw new Error(`no page ${f.page_url}`);
  return row.id;
}

export async function loadColourJob(
  tx: TransactionSql,
  { runId, causeKey }: { runId: string; causeKey: string },
): Promise<ColourJobInput> {
  const rows = await tx<(ColourJobInput['texts'][number] & { cause: ColourLine })[]>`
    select f.id as "findingId", p.url as "pageUrl", f.selector, f.evidence->'colors' as colors,
      f.evidence->'cause' as cause
    from findings f join pages p on p.id = f.page_id
    where f.run_id = ${runId} and f.cause_key = ${causeKey}
    order by p.url, f.selector`;
  const [first] = rows;
  if (!first) throw new Error(`no finding for colour job ${causeKey}`);
  const pages = await tx<{ url: string }[]>`
    select url from pages where run_id = ${runId} and scan_error is null order by url`;
  return {
    cause: first.cause,
    pages: pages.map((p) => p.url),
    texts: rows.map(({ findingId, pageUrl, selector, colors }) => ({
      findingId,
      pageUrl,
      selector,
      colors,
    })),
  };
}

/**
 * Marks every unfinished run failed, in every organisation (D-071). Only for start-up of the one
 * process that runs scans: nothing can be running then. Runs on the owner connection, as
 * migrations do. Returns how many runs it ended.
 */
export async function failInterruptedRuns(sql: Sql, at: Date): Promise<number> {
  const ended = await sql`
    update scan_runs set status = 'failed', finished_at = ${at}
    where status in ('queued', 'scanning', 'fixing', 'verifying')`;
  return ended.count;
}
