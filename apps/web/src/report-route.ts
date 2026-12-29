// The share-link route (FR-27, FR-29, D-044), framework-free so any server can mount it:
//   GET /r/<token>                          the run's report
//   GET /r/<token>/crops/sha256/<hex>.png   a crop, only when it belongs to that run
// Expired, revoked, unknown and malformed all answer the same 404, so a token cannot be probed.
import type { BlobStore, Clock } from '@beacon/core';
import {
  asApp,
  loadReportInput,
  reportSender,
  linkIn,
  linkSettings,
  setLocal,
  type TransactionSql,
  runHasCrop,
  type Sql,
} from '@beacon/db';
import { buildReport, renderReport } from '@beacon/report';

export type WebResponse = {
  status: number;
  headers: Record<string, string>;
  body: string | Uint8Array;
  /** Sent after the body as each part arrives, for a page that grows while it is open (D-086). */
  stream?: AsyncIterable<string>;
};

const TOKEN = '[A-Za-z0-9_-]{32,128}';
const REPORT = new RegExp(`^/r/(${TOKEN})$`);
const CROP = new RegExp(`^/r/(${TOKEN})/crops/(sha256/[0-9a-f]{64}\\.png)$`);

// No script may run; styles are inline; images only from this origin. The token is in the URL, so
// it must never leak through a Referer, a search index or a shared cache.
export const PRIVATE = {
  'content-security-policy':
    "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex, nofollow',
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
};

const GONE_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Report not available</title></head>
<body><main><h1>This report is not available</h1>
<p>The link may have expired or been revoked. Ask the person who shared it for a new one.</p></main></body></html>
`;

export const notFound = (): WebResponse => ({
  status: 404,
  headers: { ...PRIVATE, 'content-type': 'text/html; charset=utf-8' },
  body: GONE_PAGE,
});

export async function handleReportRequest(
  deps: { sql: Sql; blobs: BlobStore; clock: Clock },
  path: string,
): Promise<WebResponse> {
  const report = REPORT.exec(path);
  const crop = CROP.exec(path);
  const token = report?.[1] ?? crop?.[1];
  if (token === undefined) return notFound();
  const now = deps.clock.now();
  if (token === '') return notFound();
  const ref = crop ? `blob://${crop[2] ?? ''}` : null;
  // One transaction, so a far-away database is waited for less often (D-107). The link's own org is
  // set, and awaited, before anything of that org is read.
  const found = await asApp(
    deps.sql,
    null,
    async (tx) => {
      const link = await linkIn(tx, now);
      if (!link) return null;
      await setLocal(tx, { 'app.org_id': link.orgId });
      return ref === null
        ? { page: await pageIn(tx, link, token, now) }
        : { owned: await runHasCrop(tx, link.runId, ref) };
    },
    linkSettings(token),
  );
  if (!found) return notFound();
  if (found.page) return found.page;
  const png = found.owned && ref ? await deps.blobs.get(ref) : null;
  if (!png) return notFound();
  return { status: 200, headers: { ...PRIVATE, 'content-type': 'image/png' }, body: png };
}

/**
 * A run's report page for a token (share or reviewer). With `review`, it carries the reviewer's
 * controls and a CSP that lets its forms post back to this origin only.
 */
export const reportPage = (
  sql: Sql,
  link: { orgId: string; runId: string },
  token: string,
  now: Date,
  review?: { actionBase: string; notice?: string },
): Promise<WebResponse> => asApp(sql, link.orgId, (tx) => pageIn(tx, link, token, now, review));

async function pageIn(
  tx: TransactionSql,
  link: { orgId: string; runId: string },
  token: string,
  now: Date,
  review?: { actionBase: string; notice?: string },
): Promise<WebResponse> {
  const input = await loadReportInput(tx, link.runId);
  const [sender, [l]] = await Promise.all([
    reportSender(tx, link.runId),
    tx<{ expires_at: Date }[]>`
      select expires_at from report_links where run_id = ${link.runId}
        and token_hash = sha256(${token}::bytea)`,
  ]);
  const expiresAt = l?.expires_at ?? now;
  const html = renderReport(buildReport(input), {
    siteUrl: input.siteUrl,
    scannedAt: input.scannedAt,
    expiresAt: expiresAt.toISOString(),
    cropUrl: (ref) => `/r/${token}/crops/${ref.slice('blob://'.length)}`,
    ...(review ? { review } : {}),
    ...(sender ? { sender } : {}),
  });
  const csp = review
    ? PRIVATE['content-security-policy'].replace("form-action 'none'", "form-action 'self'")
    : PRIVATE['content-security-policy'];
  return {
    status: 200,
    headers: {
      ...PRIVATE,
      'content-security-policy': csp,
      // The reviewer page's forms need the browser to send its real Origin (CSRF check); under
      // no-referrer it sends "null". same-origin still sends nothing to other sites, so the token
      // in the URL never leaks through a link.
      ...(review ? { 'referrer-policy': 'same-origin' } : {}),
      'content-type': 'text/html; charset=utf-8',
    },
    body: html,
  };
}
