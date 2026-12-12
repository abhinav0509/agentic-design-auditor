// The signed-in app (M2, D-068), framework-free and script-free like the report pages:
//   GET  /                     signed out: the sign-in page. Signed in: your sites and GitHub.
//   POST /sites                url=<address>: register a site (FR-03)
//   GET  /sites/<id>           how to prove control of it (FR-04a), and its state
//   POST /sites/<id>/verify    check the proof now (FR-04)
//   POST /sites/<id>/scan      start a scan, once control is proven and none is running (FR-05)
//   POST /runs/<id>/open       a finished scan as a reviewer page, through a one-day link (FR-10)
//   POST /sites/<id>/connect   repo=<installation>:<owner/name>: the repository for fixes (FR-02)
// Every query runs as the session's organisation, so RLS decides what a user can see or touch.
import type { Clock } from '@beacon/core';
import {
  asApp,
  connectSite,
  createReportLink,
  issueOwnershipToken,
  listInstallations,
  ownershipFresh,
  recordOwnershipProof,
  registerSite,
  siteConnection,
  usageSince,
  type Installation,
  type Session,
  type SiteConnection,
  type Sql,
} from '@beacon/db';
import { randomBytes } from 'node:crypto';
import { sessionFrom } from './auth-route.ts';
import { PRIVATE, type WebResponse } from './report-route.ts';

export type AppDeps = {
  sql: Sql;
  clock: Clock;
  baseUrl: string;
  /** The GitHub App's slug; without it the page offers no GitHub connection. */
  appSlug?: string;
  /** Looks for the token on the site, in the scan sandbox (packages/scanner verifyOwnership). */
  verifySite: (site: { siteUrl: string; token: string }) => Promise<{ ok: boolean }>;
  newToken?: () => string;
  /**
   * Starts a scan in the background and returns at once; the run row shows its progress. False
   * when a scan of the site is already starting and has not written its run yet.
   */
  startScan?: (job: {
    orgId: string;
    siteId: string;
    siteUrl: string;
    requestedBy: string;
    connection: SiteConnection | null;
  }) => boolean;
  /** Per organisation over the last 24 hours (NFR-05, D-071). Without it nothing is limited. */
  limits?: { scansPerDay: number; spendMicrosPerDay: number };
  /** The repositories a GitHub App installation covers (packages/exporter installationRepos). */
  listRepos?: (installationId: string) => Promise<{ fullName: string; defaultBranch: string }[]>;
};

type Request = {
  method: string;
  path: string;
  origin: string | null;
  host: string;
  cookie: string | null;
  body?: string;
};

const SITE = /^\/sites\/([0-9a-f-]{36})(?:\/(verify|connect|scan))?$/;
const RUN = /^\/runs\/([0-9a-f-]{36})\/open$/;
const LINK_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const FRESH_MS = 30 * 24 * 60 * 60 * 1000;
const CSP = PRIVATE['content-security-policy'].replace("form-action 'none'", "form-action 'self'");

const NOTICES: Record<string, string> = {
  proven: 'Proof found. Scans may run on this site for the next 30 days.',
  connected: 'Repository connected. Fixes you approve can now go into a pull request there.',
  prove_first: 'Prove you control this site before scanning it.',
  scan_started: 'Scan started. This page updates by itself until it ends.',
  scan_running: 'A scan of this site is already running.',
  scan_limit: 'Your organisation has reached today’s limit of {n} scans. You can scan again later.',
  spend_limit:
    'Your organisation has reached today’s limit for AI fixes. You can scan again within a day.',
  not_proven:
    'We could not find the token on the site yet. DNS changes can take a while; a page or file change shows as soon as it is live.',
};

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const day = (d: Date) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(d);

const CSS = `
:root{color-scheme:light dark;--bg:#f5f6f8;--surface:#fff;--ink:#16181d;--ink-2:#454a54;--line:#dfe2e7;--accent:#3b2fd0;--on-accent:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#0f1115;--surface:#171a20;--ink:#eceef2;--ink-2:#b8bdc7;--line:#2c313a;--accent:#a99fff;--on-accent:#120c33}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
a{color:var(--accent);text-underline-offset:2px}
a:focus-visible,.button:focus-visible,input:focus-visible{outline:3px solid var(--ink);outline-offset:2px;border-radius:4px}
.wrap{max-width:760px;margin:0 auto;padding:0 20px}
header.top{border-bottom:1px solid var(--line);background:var(--surface)}
header.top .wrap{display:flex;justify-content:space-between;align-items:center;gap:12px;padding-top:12px;padding-bottom:12px}
header.top form{margin:0}
.brand{font-weight:700}
h1{font-size:1.6rem;margin:28px 0 8px}h2{font-size:1.15rem;margin:28px 0 8px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:16px 20px;margin:12px 0}
.small{color:var(--ink-2);font-size:.875rem}
ul.plain{list-style:none;padding:0;margin:0}
label{display:block;font-weight:600}
select{display:block;font:inherit;max-width:100%;padding:8px 10px;margin:4px 0 12px;border:1px solid var(--ink-2);border-radius:8px;background:var(--surface);color:var(--ink)}
input[type=url]{display:block;font:inherit;width:100%;max-width:32rem;padding:8px 10px;margin:4px 0 12px;border:1px solid var(--ink-2);border-radius:8px;background:var(--surface);color:var(--ink)}
.button{display:inline-block;font:inherit;font-weight:600;border-radius:10px;padding:8px 16px;cursor:pointer;border:2px solid var(--accent);text-decoration:none}
.button.primary{background:var(--accent);color:var(--on-accent)}
.button.secondary{background:transparent;color:var(--accent)}
.notice{padding:10px 14px;border-radius:10px;background:var(--surface);border:1px solid var(--accent);font-weight:600}
li.card form{margin:8px 0 0}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
code{font:14px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;overflow-wrap:anywhere}
`;

function page(
  status: number,
  title: string,
  session: Session | null,
  main: string,
  head = '',
): WebResponse {
  const account = session
    ? `<form method="post" action="/auth/sign-out"><span class="small">${esc(session.email)}</span> <button type="submit" class="button secondary">Sign out</button></form>`
    : '';
  return {
    status,
    headers: {
      ...PRIVATE,
      'content-security-policy': CSP,
      // With no-referrer a browser posts our own forms with "Origin: null", which the CSRF check
      // refuses. These URLs hold no token, so the same-origin policy leaks nothing.
      'referrer-policy': 'same-origin',
      'content-type': 'text/html; charset=utf-8',
    },
    body: `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${head}<title>${esc(title)} · Beacon</title><style>${CSS}</style></head>
<body><header class="top"><div class="wrap"><a class="brand" href="/">Beacon</a>${account}</div></header>
<main class="wrap">${main}</main></body></html>
`,
  };
}

const missing = (session: Session | null): WebResponse =>
  page(
    404,
    'Not found',
    session,
    '<h1>Not found</h1><p>That page does not exist, or it is not yours. <a href="/">Back to your sites</a></p>',
  );

const signInPage = (): WebResponse =>
  page(
    200,
    'Sign in',
    null,
    `<h1>Find and fix accessibility problems on your site</h1>
<p>Beacon scans your pages, proposes small code fixes, and opens a pull request only after you approve each fix.</p>
<p><a class="button primary" href="/auth/github">Sign in with GitHub</a></p>
<p class="small">We read your GitHub name and primary email address. Nothing is changed in any repository until you connect one and approve a fix.</p>`,
  );

/** The site's address as its origin: a site is a whole host, not one page. */
function siteUrlFrom(raw: string): string | null {
  if (raw.length > 2000) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    // A site may live under a path (a GitHub Pages project, D-072): keep its folder, dropping a
    // file name, query and fragment, so the proof and the scan stay inside it.
    const folder = url.pathname.replace(/[^/]*\.[^/]*$/, '').replace(/\/?$/, '/');
    return `${url.origin}${folder}`;
  } catch {
    return null;
  }
}

type RunRow = { id: string; status: string; started_at: Date };
const running = (r: RunRow) =>
  r.status !== 'ready' && r.status !== 'failed' && r.status !== 'canceled';
type SiteRow = { id: string; base_url: string; ownership_verified_at: Date | null };

function proofState(site: SiteRow, now: Date): string {
  const until = site.ownership_verified_at
    ? new Date(site.ownership_verified_at.getTime() + FRESH_MS)
    : null;
  return until && until > now ? `Proven until ${day(until)}` : 'Not proven yet';
}

async function home(
  deps: AppDeps,
  session: Session,
  now: Date,
  error?: string,
): Promise<WebResponse> {
  const { sites, installations } = await asApp(deps.sql, session.orgId, async (tx) => ({
    sites: await tx<SiteRow[]>`
      select id, base_url, ownership_verified_at from sites
      where deleted_at is null order by created_at, id`,
    installations: await listInstallations(tx),
  }));
  const list = sites.length
    ? `<ul class="plain">${sites
        .map(
          (s) =>
            `<li class="card"><a href="/sites/${s.id}">${esc(s.base_url)}</a><br><span class="small">${esc(proofState(s, now))}</span></li>`,
        )
        .join('')}</ul>`
    : '<p>No sites yet. Add the first one below.</p>';
  const github = installations.length
    ? `<p>Connected to ${installations.map((i) => `<strong>${esc(i.account)}</strong>`).join(', ')}. <a href="/auth/github/install">Add or change repositories</a></p>`
    : deps.appSlug
      ? `<p>Not connected. Beacon can scan a site without GitHub; it needs a repository only to open a pull request with the fixes you approve.</p>
<p><a class="button secondary" href="/auth/github/install">Connect GitHub</a></p>`
      : '<p>GitHub connection is not set up on this server.</p>';
  return page(
    error ? 400 : 200,
    'Your sites',
    session,
    `<h1>Your sites</h1>
${error ? `<p class="notice" role="alert">${esc(error)}</p>` : ''}
${list}
<h2>Add a site</h2>
<form method="post" action="/sites" class="card">
<label for="url">Site address</label>
<input type="url" id="url" name="url" required maxlength="2000" autocomplete="url" aria-describedby="url-help">
<p class="small" id="url-help">For example https://www.example.com. A site under a path, such as https://you.github.io/shop/, is checked only under that path. You will be asked to prove you control it before any scan.</p>
<button type="submit" class="button primary">Add site</button>
</form>
<h2>GitHub</h2>
${github}`,
  );
}

function sitePage(
  session: Session,
  site: SiteRow,
  token: string,
  now: Date,
  done: string,
  repo: {
    connection: SiteConnection | null;
    choices: { installationId: string; fullName: string }[];
    error?: string;
  },
  runs: RunRow[],
  scansPerDay = 0,
): WebResponse {
  // The run row is written a moment after the click, so the notice alone also counts as running.
  const starting = done === 'scan_started' && !runs.some(running);
  const busy = starting || runs.some(running);
  const scans = `<h2>Scans</h2>
<form method="post" action="/sites/${site.id}/scan"><button type="submit" class="button primary">Scan now</button></form>
<p class="small">Up to 10 pages, found from the site's sitemap.</p>
${
  runs.length || starting
    ? `<ul class="plain">${starting ? '<li class="card"><strong>Scanning</strong> <span class="small">starting</span></li>' : ''}${runs
        .map((r) => {
          const label =
            r.status === 'ready' ? 'Ready' : r.status === 'failed' ? 'Failed' : 'Scanning';
          const open =
            r.status === 'ready'
              ? `<form method="post" action="/runs/${r.id}/open"><button type="submit" class="button secondary">Open results<span class="sr"> of the scan from ${esc(day(r.started_at))}</span></button></form>`
              : '';
          return `<li class="card"><strong>${label}</strong> <span class="small">started ${esc(day(r.started_at))}</span>${open}</li>`;
        })
        .join('')}</ul>`
    : '<p>No scans yet.</p>'
}`;
  const host = new URL(site.base_url).hostname;
  const action = repo.connection ? 'Change repository' : 'Connect repository';
  const picker = repo.choices.length
    ? `<form method="post" action="/sites/${site.id}/connect">
<label for="repo">Repository with this site's code</label>
<select id="repo" name="repo" required>${repo.choices
        .map((c) => {
          const value = `${c.installationId}:${c.fullName}`;
          return `<option value="${esc(value)}">${esc(c.fullName)}</option>`;
        })
        .join('')}</select>
<button type="submit" class="button secondary">${action}</button></form>
<p class="small">Missing one? <a href="/auth/github/install">Choose repositories on GitHub</a></p>`
    : `<p><a class="button secondary" href="/auth/github/install">Connect GitHub</a></p>`;
  const repository = `<h2>Repository</h2>
${repo.error ? `<p class="notice" role="alert">${esc(repo.error)}</p>` : ''}
<p>${
    repo.connection
      ? `Connected to <strong>${esc(repo.connection.repoFullName)}</strong>. Approved fixes go into a pull request there, never straight onto ${esc(repo.connection.defaultBranch)}.`
      : 'Not connected. A scan and its report need no repository; a pull request with fixes does.'
  }</p>
${picker}`;
  const notice = Object.hasOwn(NOTICES, done)
    ? `<p class="notice" role="status">${esc((NOTICES[done] ?? '').replace('{n}', String(scansPerDay)))}</p>`
    : '';
  return page(
    repo.error ? 400 : 200,
    site.base_url,
    session,
    `<p><a href="/">Your sites</a></p>
<h1>${esc(site.base_url)}</h1>
${notice}
<p>${esc(proofState(site, now))}</p>
<h2>Prove you control this site</h2>
<p>Do any one of these, then check. We ask so that nobody can scan a site that is not theirs.</p>
<ul>
<li><strong>DNS:</strong> a TXT record on ${esc(host)} with the value <code>beacon-verify=${esc(token)}</code></li>
<li><strong>Page:</strong> <code>${esc(`<meta name="beacon-verification" content="${token}">`)}</code> in the head of ${esc(site.base_url)}</li>
<li><strong>File:</strong> <code>${esc(`${site.base_url}.well-known/beacon-verification.txt`)}</code> containing <code>${esc(token)}</code></li>
</ul>
<form method="post" action="/sites/${site.id}/verify"><button type="submit" class="button primary">Check now</button></form>
${scans}
${repository}`,
    busy ? `<meta http-equiv="refresh" content="5;url=/sites/${site.id}">` : '',
  );
}

/** Answers an app route, or null when the path is not one. */
export async function handleAppRequest(deps: AppDeps, req: Request): Promise<WebResponse | null> {
  const [pathname = '', query = ''] = req.path.split('?');
  const site = SITE.exec(pathname);
  const run = req.method === 'POST' ? RUN.exec(pathname)?.[1] : undefined;
  const known =
    pathname === '/'
      ? req.method === 'GET'
      : pathname === '/sites'
        ? req.method === 'POST'
        : !!site || !!run;
  if (!known) return null;

  const now = deps.clock.now();
  const session = await sessionFrom(deps, req.cookie);
  if (!session)
    return req.method === 'GET' && pathname === '/'
      ? signInPage()
      : { status: 303, headers: { ...PRIVATE, location: '/' }, body: '' };
  const to = (location: string): WebResponse => ({
    status: 303,
    headers: { ...PRIVATE, location },
    body: '',
  });
  // CSRF: a form must have been posted by our own pages.
  if (req.method === 'POST' && req.origin !== deps.baseUrl)
    return {
      status: 403,
      headers: { ...PRIVATE, 'content-type': 'text/plain; charset=utf-8' },
      body: 'This action must come from the app.',
    };

  if (pathname === '/') return home(deps, session, now);

  if (run) {
    // A fresh reviewer link for this visit; RLS makes another organisation's run a 404.
    const token = randomBytes(32).toString('base64url');
    const mine = await asApp(deps.sql, session.orgId, async (tx) => {
      const [row] = await tx`select 1 from scan_runs where id = ${run} and status = 'ready'`;
      if (!row) return false;
      await createReportLink(tx, {
        orgId: session.orgId,
        runId: run,
        token,
        expiresAt: new Date(now.getTime() + LINK_MS),
        canReview: true,
      });
      return true;
    });
    return mine ? to(`/review/${token}`) : missing(session);
  }

  if (pathname === '/sites') {
    const baseUrl = siteUrlFrom(new URLSearchParams(req.body ?? '').get('url') ?? '');
    if (!baseUrl)
      return home(deps, session, now, 'Enter a full web address, such as https://www.example.com.');
    const id = await asApp(deps.sql, session.orgId, (tx) =>
      registerSite(tx, { orgId: session.orgId, baseUrl }),
    );
    return to(`/sites/${id}`);
  }

  const id = site?.[1] ?? '';
  const fresh = deps.newToken ?? (() => `bv_${randomBytes(12).toString('hex')}`);
  const found = await asApp(deps.sql, session.orgId, async (tx) => {
    const [row] = await tx<SiteRow[]>`
      select id, base_url, ownership_verified_at from sites where id = ${id} and deleted_at is null`;
    return row
      ? {
          row,
          token: await issueOwnershipToken(tx, { siteId: id, token: fresh() }),
          connection: await siteConnection(tx, id),
          installations: await listInstallations(tx),
          fresh: await ownershipFresh(tx, { siteId: id, now }),
          runs: await tx<RunRow[]>`
            select id, status, started_at from scan_runs
            where site_id = ${id} and started_at is not null
            order by started_at desc, id limit 10`,
        }
      : null;
  });
  if (!found) return missing(session);
  const action = site?.[2];
  if (action ? req.method !== 'POST' : req.method !== 'GET') return null;

  if (action === 'verify') {
    const result = await deps.verifySite({ siteUrl: found.row.base_url, token: found.token });
    if (result.ok)
      await asApp(deps.sql, session.orgId, (tx) =>
        recordOwnershipProof(tx, { siteId: id, at: now }),
      );
    return to(`/sites/${id}?done=${result.ok ? 'proven' : 'not_proven'}`);
  }

  if (action === 'scan') {
    if (!found.fresh) return to(`/sites/${id}?done=prove_first`);
    // shortcut: one scan per site at a time, judged by the run rows; a queue comes with a second worker
    const busy = found.runs.some(running);
    if (busy || !deps.startScan) return to(`/sites/${id}?done=scan_running`);
    if (deps.limits) {
      const used = await asApp(deps.sql, session.orgId, (tx) =>
        usageSince(tx, new Date(now.getTime() - DAY_MS)),
      );
      if (used.scans >= deps.limits.scansPerDay) return to(`/sites/${id}?done=scan_limit`);
      if (used.costMicros >= deps.limits.spendMicrosPerDay)
        return to(`/sites/${id}?done=spend_limit`);
    }
    const started = deps.startScan({
      orgId: session.orgId,
      siteId: id,
      siteUrl: found.row.base_url,
      requestedBy: session.email,
      connection: found.connection,
    });
    return to(`/sites/${id}?done=${started ? 'scan_started' : 'scan_running'}`);
  }

  const reposOf = async (installations: Installation[]) =>
    (
      await Promise.all(
        installations.map(async (i) =>
          ((await deps.listRepos?.(i.installationId)) ?? []).map((r) => ({
            installationId: i.installationId,
            ...r,
          })),
        ),
      )
    ).flat();

  if (action === 'connect') {
    const [installationId = '', fullName = ''] = (
      new URLSearchParams(req.body ?? '').get('repo') ?? ''
    ).split(':');
    // Only an installation this organisation saved is asked about, and only a repository GitHub
    // lists for it is accepted: the form's value is a claim.
    const mine = found.installations.filter((i) => i.installationId === installationId);
    const chosen = (await reposOf(mine)).find((r) => r.fullName === fullName);
    if (!chosen)
      return sitePage(
        session,
        found.row,
        found.token,
        now,
        '',
        {
          connection: found.connection,
          choices: await reposOf(found.installations),
          error: 'Choose a repository from the list.',
        },
        found.runs,
      );
    await asApp(deps.sql, session.orgId, (tx) =>
      connectSite(tx, {
        orgId: session.orgId,
        siteId: id,
        installationId,
        repoFullName: chosen.fullName,
        defaultBranch: chosen.defaultBranch,
      }),
    );
    return to(`/sites/${id}?done=connected`);
  }

  return sitePage(
    session,
    found.row,
    found.token,
    now,
    new URLSearchParams(query).get('done') ?? '',
    { connection: found.connection, choices: await reposOf(found.installations) },
    found.runs,
    deps.limits?.scansPerDay,
  );
}
