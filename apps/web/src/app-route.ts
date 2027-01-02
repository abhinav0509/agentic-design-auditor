// The signed-in app (M2, D-068), framework-free and script-free like the report pages:
//   GET  /                     signed out: the sign-in page. Signed in: your sites and GitHub.
//   POST /sites                url=<address>: register a site (FR-03)
//   GET  /sites/<id>           how to prove control of it (FR-04a), and its state
//   POST /sites/<id>/verify    check the proof now (FR-04)
//   POST /sites/<id>/scan      start a scan, once control is proven and none is running (FR-05)
//   POST /runs/<id>/open       a finished scan as a reviewer page, through a one-day link (FR-10)
//   POST /sites/<id>/connect   repo=<installation>:<owner/name>: the repository for fixes (FR-02)
//   GET  /demo                 public, no sign-in: one sample site the owner chose (D-078)
//   POST /demo/scan            start a scan of that site, one at a time, within its day limit
//   POST /demo/open            its latest report, through a one-day read-only link
//   GET  /check                public, no sign-in: check any site from its address (FR-32, D-090)
//   POST /check                url=<address>&consent=yes: a capped scan with three tested fixes
//   GET  /check/<id>           that check as it happens, then its report
//   POST /check/<id>/open      its report, through a private 14-day read-only link
// Every query runs as the session's organisation, so RLS decides what a user can see or touch.
import type { BlobStore, Clock } from '@beacon/core';
import {
  ADVICE,
  asApp,
  connectSite,
  createReportLink,
  issueOwnershipToken,
  listInstallations,
  loadReportInput,
  ownershipFresh,
  recordOwnershipProof,
  registerSite,
  runHasCrop,
  siteConnection,
  usageSince,
  type Installation,
  type Session,
  type SiteConnection,
  type Sql,
} from '@beacon/db';
import { buildReport, FONTS, MARK, TOKENS, type Report } from '@beacon/report';
import {
  causesOf,
  frameOf,
  keyOf,
  STUDIO_CSS,
  type DemoBench,
  type DemoFix,
  type DemoIssue,
  type DemoPage,
  type DemoView,
} from './studio.ts';
import { randomBytes } from 'node:crypto';
import { sessionFrom } from './auth-route.ts';
import { notFound, PRIVATE, type WebResponse } from './report-route.ts';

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
    /** Try at most this many fixes, the most severe kinds first (FR-32). */
    fixes?: number;
  }) => boolean;
  /** Per organisation over the last 24 hours (NFR-05, D-071). Without it nothing is limited. */
  limits?: { scansPerDay: number; spendMicrosPerDay: number };
  /** The repositories a GitHub App installation covers (packages/exporter installationRepos). */
  listRepos?: (installationId: string) => Promise<{ fullName: string; defaultBranch: string }[]>;
  /**
   * A site anyone may watch being scanned, without signing in (D-078). The owner names one of
   * their own proven sites; its organisation's limits and spend meter apply.
   */
  demo?: { orgId: string; siteId: string };
  /**
   * The organisation every free check runs in (FR-32, D-090). Its daily limits are the free
   * checks' limits. Without it there is no /check page.
   */
  check?: { orgId: string };
  /**
   * Weekly checks (FR-21, D-118): a scheduler posts to /weekly with this token, and `run` checks one due
   * site, false when none is. Without it, weekly checks are not offered.
   */
  weekly?: { token: string; run: () => Promise<boolean> };
  /**
   * How a page follows a running scan (D-086): it looks every `everyMs` (default 1.5 s) for
   * FOLLOW_MS at most, and at most `steps` times when that is given.
   */
  live?: { everyMs?: number; steps?: number; wait?: (ms: number) => Promise<void> };
  /** Where the demo's element crops are kept (D-087). Without it the demo shows no crops. */
  blobs?: BlobStore;
};

type Request = {
  method: string;
  path: string;
  origin: string | null;
  host: string;
  cookie: string | null;
  body?: string;
};

const SITE = /^\/sites\/([0-9a-f-]{36})(?:\/(verify|connect|scan|watch))?$/;
const RUN = /^\/runs\/([0-9a-f-]{36})\/open$/;
const LINK_MS = 24 * 60 * 60 * 1000;
const CHECK = /^\/check\/([0-9a-f-]{36})(\/open)?$/;
const CHECK_CROP = /^\/check\/([0-9a-f-]{36})\/crops\/(sha256\/[0-9a-f]{64}\.png)$/;
/** A free check's report link lasts as long as an operator's (D-045), so it can be passed on. */
const CHECK_LINK_MS = 14 * 24 * 60 * 60 * 1000;
/** Kinds of issue a free check makes tested fixes for (D-090). */
const CHECK_FIXES = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
const FRESH_MS = 30 * 24 * 60 * 60 * 1000;
const CSP = PRIVATE['content-security-policy'].replace("form-action 'none'", "form-action 'self'");

const NOTICES: Record<string, string> = {
  proven: 'Proof found. Scans may run on this site for the next 30 days.',
  connected: 'Repository connected. Fixes you approve can now go into a pull request there.',
  watching: 'Tenji will check this site every week. What changed will be on this page.',
  not_watching: 'Weekly checks are off.',
  prove_first: 'Prove you control this site before scanning it.',
  scan_started: 'Scan started. This page updates by itself until it ends.',
  scan_running: 'A scan of this site is already running.',
  demo_unavailable: 'The sample shop cannot be checked right now. Try again later.',
  scan_limit: 'Your organisation has reached today’s limit of {n} scans. You can scan again later.',
  spend_limit:
    'Your organisation has reached today’s limit for AI fixes. You can scan again within a day.',
  checked_today: 'This site was checked in the last day, so here is that check.',
  not_proven:
    'We could not find the token on the site yet. DNS changes can take a while; a page or file change shows as soon as it is live.',
};

const STAGES = ['Checking pages', 'Making fixes', 'Checking the fixes'];
const STAGE: Record<string, number> = { queued: 0, scanning: 0, fixing: 1, verifying: 2 };
const plural = (n: number, one: string) => `${String(n)} ${n === 1 ? one : `${one}s`}`;

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const day = (d: Date) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(d);

// The app as Tenji's studio (D-087): near-black, warm white text, hairline registers, and one yellow
// light for stops, focus and where to look. The report a client reads stays on white paper.
// shortcut: fonts are inlined on every page (about 60 KB); serve them as a cached file once the
// app is busy enough for it to matter.
const CSS = `${FONTS}
${TOKENS}
:root{color-scheme:dark;--night:#0b0b0a;--bench:#141412;--rule:#2a2925;--rule-2:#3e3d38;--bone:#f3f1ea;--bone-2:#aca89e}
*{box-sizing:border-box}
html{background:var(--night)}
body{margin:0;background:var(--night);color:var(--bone);font:17px/1.6 "Atkinson Hyperlegible Next",system-ui,sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
::selection{background:var(--yellow);color:var(--ink)}
a{color:inherit;text-decoration-color:var(--yellow);text-decoration-thickness:2px;text-underline-offset:3px}
:focus-visible{outline:3px solid var(--yellow);outline-offset:3px;border-radius:2px}
.wrap{max-width:1120px;margin:0 auto;padding:0 32px}
header.top{border-bottom:1px solid var(--rule)}
header.top .wrap{display:flex;justify-content:space-between;align-items:center;gap:16px;padding-top:16px;padding-bottom:16px;flex-wrap:wrap}
header.top form{margin:0;display:flex;align-items:center;gap:12px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;text-decoration:none}
main.wrap{padding-top:52px;padding-bottom:112px}
h1{font-family:var(--headline);font-weight:600;font-size:clamp(2.2rem,4.6vw,3.3rem);line-height:1.02;letter-spacing:-.01em;margin:0 0 14px;color:#fff;text-wrap:balance;overflow-wrap:anywhere;max-width:30ch}
h2{font-size:1.3rem;line-height:1.25;font-weight:800;margin:0 0 8px;color:#fff}
main>h2{margin:64px 0 12px}
p{margin:0 0 12px}
.lede{font-size:1.12rem;line-height:1.55;max-width:56ch;color:var(--bone);text-wrap:pretty}
.small{font-size:.9rem;color:var(--bone-2);max-width:68ch}
h1.address{font-family:"Atkinson Hyperlegible Next",system-ui,sans-serif;max-width:24ch;font-weight:800;font-size:clamp(2rem,4.2vw,3rem);letter-spacing:-.03em}
h1 .scheme,h1 .path{color:var(--bone-2);font-weight:700}
details.again{margin:0 0 16px}
details.again summary{cursor:pointer;font-weight:700;margin-bottom:8px;text-decoration:underline;text-decoration-color:var(--yellow);text-underline-offset:3px}
.back{margin-bottom:28px;font-size:.95rem}
.back a{color:var(--bone-2)}
.notice{padding:12px 16px;border-radius:4px;background:var(--bench);color:var(--bone);box-shadow:0 0 0 1px var(--rule-2);font-weight:700;margin:20px 0;max-width:68ch;display:flex;gap:10px;align-items:baseline}
.notice::before{content:"";flex:none;width:8px;height:8px;border-radius:50%;background:var(--yellow);transform:translateY(-1px)}
.steps{list-style:none;margin:36px 0 0;padding:0;display:grid;gap:16px}
.card{position:relative;background:var(--bench);color:var(--bone);border-radius:6px;padding:28px 32px;box-shadow:0 0 0 1px var(--rule)}
.steps>.card{padding-left:100px}
.steps>.card::before{content:attr(data-stop) / "";position:absolute;left:30px;top:26px;width:44px;height:44px;border-radius:50%;box-shadow:inset 0 0 0 2px var(--rule-2);color:var(--bone-2);display:grid;place-items:center;font-weight:800;font-size:1.2rem}
.steps>.card.done::before{background:var(--yellow);box-shadow:none;color:var(--ink)}
.state{display:inline-flex;align-items:center;gap:8px;font-size:.85rem;font-weight:700;padding:3px 12px;border-radius:99px;box-shadow:inset 0 0 0 1.5px var(--rule-2);color:var(--bone-2);margin:0 0 14px}
.state::before{content:"";width:8px;height:8px;border-radius:50%;box-shadow:inset 0 0 0 2px currentColor}
.done .state,.state.live{color:var(--bone);box-shadow:inset 0 0 0 1.5px var(--bone-2)}
.done .state::before{background:currentColor}
.state.live::before{background:var(--yellow);box-shadow:none}
.ways{margin:8px 0 18px;padding:0;list-style:none;display:grid;gap:10px}
.ways li{padding:12px 14px;border-radius:4px;background:var(--night);box-shadow:0 0 0 1px var(--rule)}
.ways strong{display:block}
code{font:.88em/1.5 "Atkinson Hyperlegible Mono",ui-monospace,monospace;overflow-wrap:anywhere}
.ways code{display:block;margin-top:4px;padding:6px 8px;background:#1d1c19;border-radius:3px;user-select:all}
form{margin:0}
label{display:block;font-weight:700;margin-bottom:4px}
input[type=url],select{display:block;font:inherit;color:var(--bone);background:var(--night);width:100%;max-width:34rem;padding:10px 12px;margin:0 0 12px;border:1.5px solid var(--rule-2);border-radius:4px}
input[type=url]::placeholder{color:var(--bone-2)}
.card.check{margin:28px 0 16px}
.consent{display:flex;gap:12px;align-items:flex-start;font-weight:400;max-width:34rem;margin:4px 0 20px}
.consent input{flex:none;width:20px;height:20px;margin:3px 0 0;accent-color:var(--yellow)}
.button{display:inline-flex;align-items:center;gap:8px;font:inherit;font-weight:700;border-radius:99px;padding:11px 24px;cursor:pointer;border:1.5px solid transparent;text-decoration:none;transition:transform 120ms var(--out),background-color 160ms var(--out),border-color 160ms var(--out)}
.button:active{transform:scale(.97)}
.button.primary{background:var(--yellow);color:var(--ink)}
.button.primary:hover{background:#f6c454}
.button.secondary{background:transparent;color:var(--bone);border-color:var(--rule-2)}
.button.secondary:hover{border-color:var(--bone-2)}
header .button.secondary{padding:6px 16px}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:4px 0 12px}
.sites{list-style:none;margin:28px 0 0;padding:0;border-top:1px solid var(--rule)}
.sites a{display:grid;grid-template-columns:1fr auto;gap:4px 16px;align-items:center;padding:16px 12px 16px 0;border-bottom:1px solid var(--rule);text-decoration:none;transition:background-color 160ms var(--out),padding 160ms var(--out)}
.sites a:hover{background:var(--bench);padding-left:10px}
.sites .url{font-weight:700;font-size:1.05rem;overflow-wrap:anywhere}
.sites .proof{font-size:.9rem;color:var(--bone-2)}
.sites .go{color:var(--yellow);font-weight:700;font-size:.9rem}
.changes{margin:8px 0 0;padding-left:20px;overflow-wrap:anywhere}.weekly{margin-top:24px}
.history{list-style:none;margin:16px 0 0;padding:0;border-top:1px solid var(--rule)}
.history li{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 16px;padding:12px 0;border-bottom:1px solid var(--rule)}
.intro{list-style:none;margin:40px 0 36px;padding:0;border-top:1px solid var(--rule);max-width:640px}
.intro li{display:grid;grid-template-columns:44px 1fr;gap:16px;align-items:start;padding:16px 0;border-bottom:1px solid var(--rule)}
.intro .stop{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;font-weight:800;background:var(--yellow);color:var(--ink)}
.intro strong{display:block;color:#fff}
.intro span.small{display:block}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.stages .count{display:block;font-weight:400;font-size:.88rem;color:var(--bone-2)}
${STUDIO_CSS}
@media (max-width:640px){.wrap{padding:0 20px}h1.address{font-size:1.55rem}.card,.steps>.card{padding:20px 18px 22px}.steps>.card::before{position:static;width:36px;height:36px;font-size:1.05rem;margin-bottom:10px}main.wrap{padding-top:40px}}
@media (prefers-reduced-motion:reduce){.button,.sites a{transition:none}.button:active{transform:none}}
`;

function page(
  status: number,
  title: string,
  session: Session | null,
  main: string,
  head = '',
): WebResponse {
  const account = session
    ? `<form method="post" action="/auth/sign-out"><span class="small">${esc(session.email)}</span><button type="submit" class="button secondary">Sign out</button></form>`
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
${head}<title>${esc(title)} · Tenji</title><style>${CSS}</style></head>
<body><header class="top"><div class="wrap"><a class="brand" href="/">${MARK}Tenji</a>${account}</div></header>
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

const signInPage = (demo: boolean, check: boolean): WebResponse =>
  page(
    200,
    'Sign in',
    null,
    `<h1>Find what stops people using your site, and fix it</h1>
<p class="lede">Tenji checks the pages of your site, makes each fix on a copy of the page and checks that it works, and changes your code only after you approve.</p>
<ol class="intro">
${
  check
    ? `<li><span class="stop" aria-hidden="true">1</span><span><strong>Check any site, without an account</strong><span class="small">Paste its address. Tenji lists what stops people using it and tests fixes for the three most serious kinds of problem. It also suggests tested colours for faint text.</span></span></li>
<li><span class="stop" aria-hidden="true">2</span><span><strong>Connect the code, and prove the site is yours</strong><span class="small">Sign in, add a meta tag, a file or a DNS record, and pick the repository. Tenji then makes and tests a fix for every problem it can.</span></span></li>`
    : `<li><span class="stop" aria-hidden="true">1</span><span><strong>Prove the site is yours</strong><span class="small">A meta tag, a file or a DNS record. Nobody can scan a site that is not theirs.</span></span></li>
<li><span class="stop" aria-hidden="true">2</span><span><strong>Tenji checks it and makes the fixes</strong><span class="small">Each fix is tried on a copy of the page: the problem must be gone and nothing new may appear.</span></span></li>`
}
<li><span class="stop" aria-hidden="true">3</span><span><strong>You approve, it arrives as a pull request</strong><span class="small">Nothing reaches your code until you say so, and every fix can be undone.</span></span></li>
</ol>
<p class="on-wall row">${check ? '<a class="button primary" href="/check">Check a site, no account needed</a>' : ''}<a class="button ${check ? 'secondary' : 'primary'}" href="/auth/github">Sign in with GitHub</a>${demo ? '<a class="button secondary" href="/demo">Watch Tenji check a sample shop</a>' : ''}</p>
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

type RunRow = {
  id: string;
  status: string;
  started_at: Date;
  pages: number;
  planned_urls: string[] | null;
};
const running = (r: RunRow) =>
  r.status !== 'ready' && r.status !== 'failed' && r.status !== 'canceled';
type SiteRow = {
  id: string;
  base_url: string;
  ownership_verified_at: Date | null;
  watched?: boolean;
};

/** Cloud Run cuts a request at 5 minutes; a page must say goodbye before that (D-124). */
const FOLLOW_MS = 240_000;

const sleep = (ms: number) =>
  new Promise<void>((done) => {
    setTimeout(done, ms);
  });

/**
 * The rest of a page that follows a running scan (D-086). It looks again every so often and sends
 * a new frame only when the work changed; CSS shows the newest frame. It ends with the page's
 * closing tags once the work is over, or when time is up, after a way to keep watching. No refresh,
 * so nothing reloads under a screen reader (WCAG 2.2.1).
 */
async function* follow(
  deps: AppDeps,
  firstKey: string,
  look: () => Promise<{ key: string; frame: string; over: boolean }>,
  timeUp: () => Promise<string>,
  tail: string,
): AsyncGenerator<string> {
  const wait = deps.live?.wait ?? sleep;
  let last = firstKey;
  // By the clock: on a busy server one look can take as long as the wait between two.
  const until = deps.clock.now().getTime() + FOLLOW_MS;
  const steps = deps.live?.steps ?? Infinity;
  for (let i = 0; i < steps && deps.clock.now().getTime() < until; i++) {
    await wait(deps.live?.everyMs ?? 1_500);
    const seen = await look();
    if (seen.key !== last) {
      last = seen.key;
      yield seen.frame;
    }
    if (seen.over) {
      yield tail;
      return;
    }
  }
  yield await timeUp();
  yield tail;
}

/** A page whose body stops at `<!--more-->`, the rest sent by `rest` as it comes (D-086). */
function streamed(res: WebResponse, rest: (tail: string) => AsyncIterable<string>): WebResponse {
  const [head = '', tail = ''] = String(res.body).split('<!--more-->');
  return { ...res, body: head, stream: rest(tail) };
}

type Tx = Parameters<Parameters<typeof asApp>[2]>[0];
/** A site's latest runs, newest first, with how many pages each has checked. */
const runsOf = (tx: Tx, siteId: string) => tx<RunRow[]>`
  select id, status, started_at, planned_urls,
    (select count(*)::int from pages p where p.run_id = scan_runs.id) as pages
  from scan_runs
  where site_id = ${siteId} and started_at is not null
  order by started_at desc, id limit 10`;

/** What changed between a site's last two finished scans, or null when there is only one. */
async function changesIn(deps: AppDeps, orgId: string, runs: RunRow[]): Promise<Report['changes']> {
  const [latest, before] = runs.filter((r) => r.status === 'ready');
  if (!latest || !before) return null;
  return buildReport(await asApp(deps.sql, orgId, (tx) => loadReportInput(tx, latest.id))).changes;
}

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
    ? `<ul class="sites">${sites
        .map(
          (s) =>
            `<li><a href="/sites/${s.id}"><span class="url">${esc(s.base_url)}</span><span class="go" aria-hidden="true">Open</span><span class="proof">${esc(proofState(s, now))}</span></a></li>`,
        )
        .join('')}</ul>`
    : '<p class="lede">No sites yet. Add the first one below.</p>';
  const github = installations.length
    ? `<p>Connected to ${installations.map((i) => `<strong>${esc(i.account)}</strong>`).join(', ')}. <a href="/auth/github/install">Add or change repositories</a></p>`
    : deps.appSlug
      ? `<p>Not connected. Tenji can scan a site without GitHub; it needs a repository only to open a pull request with the fixes you approve.</p>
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
<div class="on-wall">${github}</div>`,
  );
}

/** The scan's stages as stops on a line (D-077): done, now (with a pulse), and still to come. */
function stagesOf(active: RunRow | undefined, starting: boolean): string {
  const stage = starting ? 0 : (STAGE[active?.status ?? ''] ?? 0);
  return `<ol class="stages" aria-label="Scan progress">${STAGES.map((name, i) => {
    const state = i < stage ? 'done' : i === stage ? 'now' : 'next';
    const count =
      i === 0 && active && active.pages > 0
        ? `<span class="count">${active.planned_urls ? `${String(active.pages)} of ${plural(active.planned_urls.length, 'page')}` : plural(active.pages, 'page')} checked${stage === 0 ? ' so far' : ''}</span>`
        : '';
    const word = state === 'done' ? 'Done' : state === 'now' ? 'Now' : 'Next';
    return `<li class="${state}"${state === 'now' ? ' aria-current="step"' : ''}><span class="word">${word}</span><span>${name}${count}</span></li>`;
  }).join('')}</ol>`;
}

/** What the latest scan found next to the one before it (FR-48), in short; the report has the rest. */
function changesOf({ since, problems }: NonNullable<Report['changes']>): string {
  const named = (kinds: string[], words: string) => {
    const titles = problems.filter((p) => kinds.includes(p.kind)).map((p) => esc(p.title));
    return titles.length ? `<li><strong>${words}:</strong> ${titles.join('; ')}</li>` : '';
  };
  const lines = [
    named(['new'], 'New'),
    named(['more'], 'More than before'),
    named(['gone'], 'No longer found'),
    named(['fewer'], 'Fewer than before'),
  ].join('');
  return `<h3>Since the scan on ${esc(day(new Date(since)))}</h3>
${lines ? `<ul class="changes">${lines}</ul>` : '<p>Nothing changed.</p>'}`;
}

/** The weekly check, on or off (FR-21). It needs the same fresh proof as any other scan (FR-04). */
function weeklyOf(site: SiteRow, proven: boolean): string {
  if (!proven && !site.watched) return '';
  const said = !site.watched
    ? 'Tenji can check this site again every week and show what changed here. It makes no fixes then, so no AI is used.'
    : proven
      ? 'Tenji checks this site every week. It makes no fixes then, so no AI is used.'
      : 'Weekly checks are paused. Prove you control this site again to restart them.';
  return `<form method="post" action="/sites/${site.id}/watch" class="weekly"><p class="small">${said}</p>
<button type="submit" class="button secondary">${site.watched ? 'Stop weekly checks' : 'Check every week'}</button></form>`;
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
  live?: AppDeps,
  changes?: Report['changes'],
): WebResponse {
  // The run row is written a moment after the click, so the notice alone also counts as running.
  const starting = done === 'scan_started' && !runs.some(running);
  const busy = starting || runs.some(running);
  const proven = proofState(site, now).startsWith('Proven');
  const scanned = runs.some((r) => r.status === 'ready');
  /** The scan's live part (D-086): its state, its stages while running, else the button. */
  const scanFrame = (rows: RunRow[], starting: boolean) => {
    const active = rows.find(running);
    const busy = starting || active !== undefined;
    const ready = rows.some((r) => r.status === 'ready');
    const past = rows.filter((r) => r !== active);
    return `<div class="frame">
<p class="state${busy ? ' live' : ''}">${busy ? 'Scanning' : ready ? 'Results ready' : 'Not scanned yet'}</p>
${busy ? stagesOf(active, starting) : `<div class="row"><form method="post" action="/sites/${site.id}/scan"><button type="submit" class="button primary">Scan now</button></form></div>`}
<p class="small">Up to 10 pages, found from the site's sitemap.${busy ? ' This page updates by itself.' : ''}</p>
${
  past.length
    ? `<ul class="history">${past
        .map((r) => {
          const label =
            r.status === 'ready' ? 'Ready' : r.status === 'failed' ? 'Failed' : 'Scanning';
          const open =
            r.status === 'ready'
              ? `<form method="post" action="/runs/${r.id}/open"><button type="submit" class="button secondary">Open results<span class="sr"> of the scan from ${esc(day(r.started_at))}</span></button></form>`
              : '';
          return `<li><span><strong>${label}</strong> <span class="small">started ${esc(day(r.started_at))}</span></span>${open}</li>`;
        })
        .join('')}</ul>`
    : busy
      ? ''
      : '<p>No scans yet.</p>'
}

</div>`;
  };
  const scans = `<li class="card${scanned ? ' done' : ''}" data-stop="2">
<h2>Scan</h2>
<div class="reel"${busy ? ' aria-live="polite"' : ''}>${scanFrame(runs, starting)}${busy && live ? '<!--more-->' : ''}</div>
${changes ? changesOf(changes) : ''}
${live?.weekly ? weeklyOf(site, proven) : ''}
</li>`;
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
  const repository = `<li class="card${repo.connection ? ' done' : ''}" data-stop="3">
<h2>Repository</h2>
<p class="state">${repo.connection ? 'Connected' : 'Not connected'}</p>
${repo.error ? `<p class="notice" role="alert">${esc(repo.error)}</p>` : ''}
<p>${
    repo.connection
      ? `Connected to <strong>${esc(repo.connection.repoFullName)}</strong>. Approved fixes go into a pull request there, never straight onto ${esc(repo.connection.defaultBranch)}.`
      : 'Not connected. A scan and its report need no repository; a pull request with fixes does.'
  }</p>
${picker}
</li>`;
  const notice = Object.hasOwn(NOTICES, done)
    ? `<p class="notice" role="status">${esc((NOTICES[done] ?? '').replace('{n}', String(scansPerDay)))}</p>`
    : '';
  const res = page(
    repo.error ? 400 : 200,
    site.base_url,
    session,
    `<p class="back"><a href="/">Your sites</a></p>
<h1 class="address"><span class="scheme">${esc(new URL(site.base_url).protocol)}//</span><wbr>${esc(new URL(site.base_url).host)}${
      new URL(site.base_url).pathname === '/'
        ? '/'
        : `<wbr><span class="path">${esc(new URL(site.base_url).pathname)}</span>`
    }</h1>
${notice}
<ol class="steps">
<li class="card${proven ? ' done' : ''}" data-stop="1">
<h2>Prove you control this site</h2>
<p class="state">${esc(proofState(site, now))}</p>
${
  proven
    ? '<p class="small">The proof is good for 30 days. Check again any time to renew it.</p>'
    : '<p>Do any one of these, then check. We ask so that nobody can scan a site that is not theirs.</p>'
}
${proven ? '<details class="again"><summary>Ways to prove it</summary>' : ''}
<ul class="ways">
<li><strong>Page</strong>Add this to the head of ${esc(site.base_url)}<code>${esc(`<meta name="beacon-verification" content="${token}">`)}</code></li>
<li><strong>File</strong>Put a file at <code>${esc(`${site.base_url}.well-known/beacon-verification.txt`)}</code>containing <code>${esc(token)}</code></li>
<li><strong>DNS</strong>A TXT record on ${esc(host)} with the value <code>beacon-verify=${esc(token)}</code></li>
</ul>
${proven ? '</details>' : ''}
<form method="post" action="/sites/${site.id}/verify"><button type="submit" class="button ${proven ? 'secondary' : 'primary'}">Check now</button></form>
</li>
${scans}
${repository}
</ol>`,
  );
  if (!busy || !live) return res;
  const orgId = session.orgId;
  const keyOf = (rows: RunRow[]) =>
    JSON.stringify(rows.map((r) => [r.id, r.status, r.pages]).slice(0, 2));
  let waiting = starting;
  return streamed(res, (tail) =>
    follow(
      live,
      keyOf(runs),
      async () => {
        const rows = await asApp(live.sql, orgId, (tx) => runsOf(tx, site.id));
        if (rows.some(running)) waiting = false;
        return {
          key: keyOf(rows),
          frame: scanFrame(rows, waiting),
          over: !waiting && !rows.some(running),
        };
      },
      () =>
        Promise.resolve(
          `<div class="frame"><p class="state live">Scanning</p><p class="small">This page stopped following the scan. It is still running.</p><p><a class="button primary" href="/sites/${site.id}">Keep watching</a></p></div>`,
        ),
      tail,
    ),
  );
}

/** Answers an app route, or null when the path is not one. */
export async function handleAppRequest(deps: AppDeps, req: Request): Promise<WebResponse | null> {
  const [pathname = '', query = ''] = req.path.split('?');
  const demoCropRef = DEMO_CROP.exec(pathname)?.[1];
  if (demoCropRef)
    return deps.demo && req.method === 'GET' ? demoCrop(deps, deps.demo, demoCropRef) : null;
  if (pathname === '/demo' || pathname === '/demo/scan' || pathname === '/demo/open')
    return deps.demo && req.method === (pathname === '/demo' ? 'GET' : 'POST')
      ? demoRequest(
          deps,
          { ...deps.demo, path: '/demo', free: false },
          req.method,
          req.origin,
          pathname.slice('/demo'.length),
          query,
        )
      : null;
  if (pathname === '/check')
    return deps.check && (req.method === 'GET' || req.method === 'POST')
      ? req.method === 'GET'
        ? checkForm()
        : startCheck(deps, deps.check, req)
      : null;
  const checkCrop = CHECK_CROP.exec(pathname);
  if (checkCrop)
    return deps.check && req.method === 'GET'
      ? demoCrop(deps, { orgId: deps.check.orgId, siteId: checkCrop[1] ?? '' }, checkCrop[2] ?? '')
      : null;
  const checked = CHECK.exec(pathname);
  if (checked) {
    const action = checked[2] ?? '';
    return deps.check && req.method === (action ? 'POST' : 'GET')
      ? demoRequest(
          deps,
          {
            orgId: deps.check.orgId,
            siteId: checked[1] ?? '',
            path: `/check/${checked[1] ?? ''}`,
            free: true,
          },
          req.method,
          req.origin,
          action,
          query,
        )
      : null;
  }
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
      ? signInPage(!!deps.demo, !!deps.check)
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
      select id, base_url, ownership_verified_at, watched from sites where id = ${id} and deleted_at is null`;
    return row
      ? {
          row,
          token: await issueOwnershipToken(tx, { siteId: id, token: fresh() }),
          connection: await siteConnection(tx, id),
          installations: await listInstallations(tx),
          fresh: await ownershipFresh(tx, { siteId: id, now }),
          runs: await runsOf(tx, id),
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

  if (action === 'watch') {
    if (!deps.weekly) return to(`/sites/${id}`);
    const on = !found.row.watched;
    if (on && !found.fresh) return to(`/sites/${id}?done=prove_first`);
    await asApp(
      deps.sql,
      session.orgId,
      (tx) => tx`update sites set watched = ${on} where id = ${id}`,
    );
    return to(`/sites/${id}?done=${on ? 'watching' : 'not_watching'}`);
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
    deps,
    await changesIn(deps, session.orgId, found.runs),
  );
}

const DEMO_CROP = /^\/demo\/crops\/(sha256\/[0-9a-f]{64}\.png)$/;

/** The free check's form (FR-32, D-090): any site, no account, the visitor's word for permission. */
function checkForm(error?: string, status = 400): WebResponse {
  return page(
    error ? status : 200,
    'Check a site',
    null,
    `<h1>Check a site for accessibility problems</h1>
<p class="lede">Paste a site’s address. Tenji opens up to 10 of its pages, finds what stops people using them, and makes and tests fixes for the three most serious kinds of problem. It also suggests tested colours for faint text. It takes a few minutes and needs no account.</p>
${error ? `<p class="notice" role="alert">${esc(error)}</p>` : ''}
<form method="post" action="/check" class="card check">
<label for="url">Site address</label>
<input type="url" id="url" name="url" required maxlength="2000" autocomplete="url" aria-describedby="url-help">
<p class="small" id="url-help">For example https://www.example.com. A site under a path, such as https://you.github.io/shop/, is checked only under that path.</p>
<label class="consent"><input type="checkbox" name="consent" value="yes" required><span>This is my site, or its owner has said I may check it.</span></label>
<button type="submit" class="button primary">Check the site</button>
</form>
<p class="small">Tenji reads the pages as a visitor’s browser would and changes nothing on the site. The report is private: only people you give its link to can open it.</p>`,
  );
}

/** Starts a free check, or sends the visitor to the one that already ran today (FR-32, D-090). */
async function startCheck(
  deps: AppDeps,
  check: { orgId: string },
  req: Request,
): Promise<WebResponse> {
  if (req.origin !== deps.baseUrl)
    return {
      status: 403,
      headers: { ...PRIVATE, 'content-type': 'text/plain; charset=utf-8' },
      body: 'This action must come from the app.',
    };
  const to = (location: string): WebResponse => ({
    status: 303,
    headers: { ...PRIVATE, location },
    body: '',
  });
  const form = new URLSearchParams(req.body ?? '');
  const siteUrl = siteUrlFrom(form.get('url') ?? '');
  if (!siteUrl) return checkForm('Enter a full web address, such as https://www.example.com.');
  if (form.get('consent') !== 'yes')
    return checkForm(
      'Tick the box to confirm the site is yours or that its owner gave you permission.',
    );
  const now = deps.clock.now();
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const known = await asApp(deps.sql, check.orgId, async (tx) => {
    const [row] = await tx<{ id: string; status: string | null }[]>`
      select s.id, (
        select r.status from scan_runs r
        where r.site_id = s.id and r.started_at > ${dayAgo} and r.status <> 'failed'
        order by r.started_at desc limit 1) as status
      from sites s where s.base_url = ${siteUrl} and s.deleted_at is null limit 1`;
    return row;
  });
  // One check a site a day: the same site again goes to the check it already has.
  if (known?.status)
    return to(
      `/check/${known.id}?done=${known.status === 'ready' ? 'checked_today' : 'scan_running'}`,
    );
  if (deps.limits) {
    const { limits } = deps;
    const used = await asApp(deps.sql, check.orgId, (tx) => usageSince(tx, dayAgo));
    if (used.scans >= limits.scansPerDay || used.costMicros >= limits.spendMicrosPerDay)
      return checkForm(
        'Tenji has run as many free checks as it can today. Please try again tomorrow.',
        429,
      );
  }
  if (!deps.startScan) return checkForm('Checks cannot start on this server.', 503);
  const id =
    known?.id ??
    (await asApp(deps.sql, check.orgId, (tx) =>
      registerSite(tx, { orgId: check.orgId, baseUrl: siteUrl }),
    ));
  const started = deps.startScan({
    orgId: check.orgId,
    siteId: id,
    siteUrl,
    requestedBy: 'free check',
    connection: null,
    fixes: CHECK_FIXES,
  });
  return to(`/check/${id}?done=${started ? 'scan_started' : 'scan_running'}`);
}

/** A crop from one of the site's own runs (D-087); anything else is a 404. */
async function demoCrop(
  deps: AppDeps,
  demo: { orgId: string; siteId: string },
  name: string,
): Promise<WebResponse> {
  const ref = `blob://${name}`;
  const owned = await asApp(deps.sql, demo.orgId, async (tx) => {
    for (const run of await runsOf(tx, demo.siteId))
      if (await runHasCrop(tx, run.id, ref)) return true;
    return false;
  });
  const png = owned && deps.blobs ? await deps.blobs.get(ref) : null;
  if (!png) return notFound();
  // The name is the content's hash, so the bytes never change.
  return {
    status: 200,
    headers: {
      ...PRIVATE,
      'cache-control': 'private, max-age=86400, immutable',
      'content-type': 'image/png',
    },
    body: png,
  };
}

/**
 * A site anyone may watch being checked: the public demo (D-078), the owner's sample site scanned by
 * anyone one scan at a time, or a free check (FR-32, D-090), started from /check.
 * `action` is what follows the place's path: '', '/scan' or '/open'.
 */
async function demoRequest(
  deps: AppDeps,
  demo: { orgId: string; siteId: string; path: string; free: boolean },
  method: string,
  origin: string | null,
  action: string,
  query: string,
): Promise<WebResponse> {
  const to = (location: string): WebResponse => ({
    status: 303,
    headers: { ...PRIVATE, location },
    body: '',
  });
  if (method === 'POST' && origin !== deps.baseUrl)
    return {
      status: 403,
      headers: { ...PRIVATE, 'content-type': 'text/plain; charset=utf-8' },
      body: 'This action must come from the app.',
    };
  const now = deps.clock.now();
  const fresh = deps.newToken ?? (() => `bv_${randomBytes(12).toString('hex')}`);
  const found = await asApp(deps.sql, demo.orgId, async (tx) => {
    const { siteId } = demo;
    const [[row], shown, runs] = await Promise.all([
      tx<SiteRow[]>`
        select id, base_url, ownership_verified_at from sites
        where id = ${siteId} and deleted_at is null`,
      ownershipFresh(tx, { siteId, now }),
      runsOf(tx, siteId),
    ]);
    return row ? { row, runs, fresh: shown } : null;
  });
  if (!found) return missing(null);
  const latest = found.runs.find((r) => r.status === 'ready');

  if (action === '/open') {
    if (!latest) return to(demo.path);
    const token = randomBytes(32).toString('base64url');
    await asApp(deps.sql, demo.orgId, (tx) =>
      createReportLink(tx, {
        orgId: demo.orgId,
        runId: latest.id,
        token,
        expiresAt: new Date(now.getTime() + (demo.free ? CHECK_LINK_MS : LINK_MS)),
        canReview: false,
      }),
    );
    return to(`/r/${token}`);
  }

  if (action === '/scan') {
    if (found.runs.some(running) || !deps.startScan) return to('/demo?done=scan_running');
    if (deps.limits) {
      const used = await asApp(deps.sql, demo.orgId, (tx) =>
        usageSince(tx, new Date(now.getTime() - DAY_MS)),
      );
      if (used.scans >= deps.limits.scansPerDay || used.costMicros >= deps.limits.spendMicrosPerDay)
        return to('/demo?done=scan_limit');
    }
    // The proof lapses after 30 days; the sample site keeps its tag, so the demo renews it itself.
    if (!found.fresh) {
      const token = await asApp(deps.sql, demo.orgId, (tx) =>
        issueOwnershipToken(tx, { siteId: demo.siteId, token: fresh() }),
      );
      const result = await deps.verifySite({ siteUrl: found.row.base_url, token });
      if (!result.ok) return to('/demo?done=demo_unavailable');
      await asApp(deps.sql, demo.orgId, (tx) =>
        recordOwnershipProof(tx, { siteId: found.row.id, at: now }),
      );
    }
    const started = deps.startScan({
      orgId: demo.orgId,
      siteId: found.row.id,
      siteUrl: found.row.base_url,
      requestedBy: 'demo',
      connection: null,
    });
    return to(`/demo?done=${started ? 'scan_started' : 'scan_running'}`);
  }

  const done = new URLSearchParams(query).get('done') ?? '';
  let waiting = done === 'scan_started' && !found.runs.some(running);
  const notice =
    done === 'scan_limit'
      ? 'The sample shop has been checked as often as it may be today. Open the latest report, or come back tomorrow.'
      : Object.hasOwn(NOTICES, done)
        ? (NOTICES[done] ?? '')
        : '';
  const site = new URL(found.row.base_url);
  const cropUrl = (ref: string) => `${demo.path}/crops/${ref.slice('blob://'.length)}`;
  const open = `<form method="post" action="${demo.path}/open"><button type="submit" class="button primary">Open the report</button></form>`;
  const actions = (v: DemoView) =>
    demo.free
      ? `${v.phase === 'done' ? open : ''}<a class="button ${v.phase === 'done' ? 'secondary' : 'primary'}" href="/check">Check another site</a>`
      : `${v.phase === 'done' ? open : ''}<form method="post" action="/demo/scan"><button type="submit" class="button ${v.phase === 'done' ? 'secondary' : 'primary'}">${v.phase === 'done' ? 'Check it again' : 'Start the check'}</button></form>`;
  const keepWatching = `<a class="button primary" href="${demo.path}">Keep watching</a>`;
  const invite = demo.free
    ? 'Nothing has been checked here yet. Start a check from the free check page.'
    : undefined;
  const busyPhase = (v: DemoView) =>
    v.phase === 'starting' || v.phase === 'scanning' || v.phase === 'fixing';

  const first = await demoView(deps, demo, found.row.base_url, waiting);
  const busy = busyPhase(first);
  const stopped = !busy && found.runs[0]?.status === 'failed';
  const name = `${site.host}${site.pathname.replace(/\/$/, '')}`;
  const title = demo.free ? `A free check of ${name}` : 'Watch Tenji check a sample shop';
  const lede = demo.free
    ? 'Tenji opens up to 10 pages of the site, finds what stops people using them, and makes and tests fixes for the three most serious kinds of problem. It also suggests tested colours for faint text. It takes a few minutes. Keep this page’s address to come back to the report.'
    : 'This shop was built with real accessibility problems. Start a check and watch Tenji open each page, find what stops people using it, write a repair and test it on a copy of the page. It takes about five to seven minutes.';
  const stoppedNote = demo.free
    ? 'This check stopped before it finished. You can start it again from the free check page.'
    : 'The last check stopped before it finished. What you see below is from the check before it.';
  const res = page(
    200,
    title,
    null,
    `<h1>${esc(title)}</h1>
<p class="lede">${lede}</p>
${notice ? `<p class="notice" role="status">${esc(notice)}</p>` : ''}
${stopped ? `<p class="notice" role="status">${stoppedNote}</p>` : ''}
<section class="studio" aria-labelledby="shop">
<header class="studio-head"><h2 id="shop"><a href="${esc(found.row.base_url)}">${esc(name)}</a></h2><p class="small">Up to 10 pages. Nothing is changed on the ${demo.free ? 'site' : 'shop'} itself.</p></header>
<div class="reel"${busy ? ' aria-live="polite"' : ''}>${frameOf(first, { cropUrl, actions: actions(first), live: busy, ...(invite ? { invite } : {}) })}${busy ? '<!--more-->' : ''}</div>
</section>`,
  );
  if (!busy) return res;
  let previous = first;
  return streamed(res, (tail) =>
    follow(
      deps,
      keyOf(first),
      async () => {
        const v = await demoView(deps, demo, found.row.base_url, waiting);
        if (v.phase === 'scanning' || v.phase === 'fixing') waiting = false;
        const frame = frameOf(v, { cropUrl, actions: actions(v), live: busyPhase(v), previous });
        previous = v;
        return { key: keyOf(v), frame, over: !busyPhase(v) };
      },
      () =>
        Promise.resolve(
          frameOf(previous, { cropUrl, actions: keepWatching, live: false, previous }),
        ),
      tail,
    ),
  );
}

/** Everything the demo shows of its latest run, read fresh for each frame (D-087). */
async function demoView(
  deps: AppDeps,
  demo: { orgId: string; siteId: string },
  siteUrl: string,
  waiting: boolean,
): Promise<DemoView> {
  const now = deps.clock.now();
  return asApp(deps.sql, demo.orgId, async (tx) => {
    const runs = await runsOf(tx, demo.siteId);
    const active = runs.find(running);
    const shown = active ?? runs.find((r) => r.status === 'ready');
    const phase: DemoView['phase'] = active
      ? active.status === 'fixing' || active.status === 'verifying'
        ? 'fixing'
        : 'scanning'
      : waiting
        ? 'starting'
        : shown
          ? 'done'
          : 'idle';
    const empty = {
      siteUrl,
      now,
      pages: [],
      fixes: [],
      bench: [],
      issues: [],
      unwritten: 0,
      checking: null,
    };
    if (!shown || phase === 'starting') return { phase, elapsed: 0, ...empty };
    const id = shown.id;
    const [rows, fixes, issues, [failed], bench] = await Promise.all([
      tx<(Omit<DemoPage, 'problems'> & { rules: string[] })[]>`
      select p.url, p.scan_error as error,
        substring(p.served_html from '<title[^>]*>([^<]*)</title>') as title,
        array_remove(array_agg(f.rule_id), null) as rules
      from pages p left join findings f on f.page_id = p.id and f.rule_id <> ${ADVICE}
      where p.run_id = ${id}
      group by p.id
      order by length(p.url), p.url`,
      tx<DemoFix[]>`
      select title, verified, created_at, rationale, announced_before, announced_after, crop, rule_id
      from fix_previews where run_id = ${id} order by created_at, id`,
      tx<DemoIssue[]>`
        select rule_id, impact from findings where run_id = ${id} and rule_id <> ${ADVICE}`,
      tx<{ n: number }[]>`
      select count(*)::int as n from fix_jobs where run_id = ${id} and status = 'failed'`,
      // shortcut: while pages are being checked, the newest finding is taken by its row's place in
      // the table (findings carry no time); give findings a created_at if this ever looks wrong.
      phase === 'fixing'
        ? tx<DemoBench[]>`
            select crop, rule_id, page_url from (
              select distinct on (j.id) f.evidence->>'crop' as crop, f.rule_id, p.url as page_url,
                j.locked_until
              from fix_jobs j
              join findings f on f.run_id = j.run_id and f.fingerprint = j.fingerprint
              join pages p on p.id = f.page_id
              where j.run_id = ${id} and j.status = 'running'
              order by j.id, (f.evidence ? 'crop') desc
            ) b
            order by locked_until desc nulls last
            limit 3`
        : phase === 'scanning'
          ? tx<DemoBench[]>`
              select f.evidence->>'crop' as crop, f.rule_id, p.url as page_url
              from findings f join pages p on p.id = f.page_id
              where f.run_id = ${id} and f.evidence ? 'crop'
              order by f.ctid desc limit 1`
          : [],
    ]);
    const pages = rows.map(({ rules, ...p }) => ({ ...p, problems: causesOf(rules) }));
    const elapsed = active ? (now.getTime() - active.started_at.getTime()) / 1000 : 0;
    const planned = (phase === 'scanning' && active?.planned_urls) || [];
    const next = planned.find((url) => !rows.some((r) => r.url === url));
    const checking = next ? { url: next, n: rows.length + 1, of: planned.length } : null;
    const unwritten = failed?.n ?? 0;
    return { phase, elapsed, siteUrl, now, pages, fixes, bench, issues, unwritten, checking };
  });
}
