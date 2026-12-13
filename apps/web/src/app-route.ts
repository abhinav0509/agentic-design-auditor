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
import { FONTS, MARK, TOKENS } from '@beacon/report';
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
  /**
   * A site anyone may watch being scanned, without signing in (D-078). The owner names one of
   * their own proven sites; its organisation's limits and spend meter apply.
   */
  demo?: { orgId: string; siteId: string };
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
  demo_unavailable: 'The sample shop cannot be checked right now. Try again later.',
  scan_limit: 'Your organisation has reached today’s limit of {n} scans. You can scan again later.',
  spend_limit:
    'Your organisation has reached today’s limit for AI fixes. You can scan again within a day.',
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

// The app in Tenji's audio-guide world (D-073, D-077): the wall frames every page; the work
// happens on white labels at numbered stops, the same way the report reads.
// shortcut: fonts are inlined on every page (about 60 KB); serve them as a cached file once the
// app is busy enough for it to matter.
const CSS = `${FONTS}
${TOKENS}
*{box-sizing:border-box}
html{background:var(--wall)}
body{margin:0;background:var(--wall);color:var(--on-wall);font:17px/1.6 "Atkinson Hyperlegible Next",system-ui,sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
::selection{background:var(--yellow);color:var(--ink)}
a{color:inherit;text-decoration-color:var(--yellow);text-decoration-thickness:2px;text-underline-offset:3px}
.card a{color:var(--green)}
:focus-visible{outline:3px solid var(--yellow);outline-offset:3px;border-radius:2px}
.card :focus-visible{outline-color:var(--ink)}
.wrap{max-width:880px;margin:0 auto;padding:0 24px}
header.top{border-bottom:1px solid var(--wall-line)}
header.top .wrap{display:flex;justify-content:space-between;align-items:center;gap:16px;padding-top:14px;padding-bottom:14px;flex-wrap:wrap}
header.top form{margin:0;display:flex;align-items:center;gap:12px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;text-decoration:none}
main.wrap{padding-top:56px;padding-bottom:96px}
h1{font-size:clamp(1.9rem,4.5vw,2.9rem);line-height:1.08;letter-spacing:-.02em;font-weight:800;margin:0 0 14px;color:#fff;text-wrap:balance;overflow-wrap:anywhere}
h2{font-size:1.3rem;line-height:1.25;font-weight:800;margin:0 0 8px;color:inherit}
main>h2{color:#fff;margin:56px 0 12px}
p{margin:0 0 12px}
.lede{font-size:1.15rem;max-width:56ch;color:var(--on-wall)}
.small{font-size:.9rem;color:var(--on-wall-2);max-width:68ch}
h1 .scheme{color:var(--on-wall-2);font-weight:700}
h1 .path{color:var(--on-wall-2)}
details.again{margin:0 0 16px}
details.again summary{cursor:pointer;font-weight:700;color:var(--green);margin-bottom:8px}
.card .small{color:var(--ink-2)}
.back{margin-bottom:28px;font-size:.95rem}
.back a{color:var(--on-wall-2)}
.notice{padding:12px 16px;border-radius:4px;background:var(--label);color:var(--ink);border:2px solid var(--yellow);font-weight:700;margin:20px 0}
.steps{list-style:none;margin:32px 0 0;padding:0;display:grid;gap:20px}
.demo{margin-top:32px}
.card{position:relative;background:var(--label);color:var(--ink);border-radius:4px;padding:28px 32px;box-shadow:0 18px 40px -24px rgba(0,0,0,.55)}
.steps>.card{padding-left:96px}
.steps>.card::before{content:attr(data-stop) / "";position:absolute;left:28px;top:24px;width:48px;height:48px;border-radius:50%;background:transparent;box-shadow:inset 0 0 0 2.5px var(--ink-2);color:var(--ink-2);display:grid;place-items:center;font-weight:800;font-size:1.3rem}
.steps>.card.done::before{background:var(--yellow);box-shadow:none;color:var(--ink)}
.state{display:inline-flex;align-items:center;gap:7px;font-size:.85rem;font-weight:700;padding:3px 11px;border-radius:99px;border:1.5px solid var(--ink-2);margin:0 0 14px}
.state::before{content:"";width:8px;height:8px;border-radius:50%;border:2px solid currentColor}
.done .state{border-color:var(--green);color:var(--green)}
.done .state::before{background:currentColor}
.ways{margin:8px 0 18px;padding:0;list-style:none;display:grid;gap:10px}
.ways li{padding:12px 14px;border:1px solid var(--line);border-radius:3px;background:#fff}
.ways strong{display:block}
code{font:.88em/1.5 "Atkinson Hyperlegible Mono",ui-monospace,monospace;overflow-wrap:anywhere}
.ways code{display:block;margin-top:4px;padding:6px 8px;background:#f1eee5;border-radius:2px;user-select:all}
form{margin:0}
label{display:block;font-weight:700;margin-bottom:4px}
input[type=url],select{display:block;font:inherit;color:var(--ink);background:#fff;width:100%;max-width:34rem;padding:10px 12px;margin:0 0 12px;border:1.5px solid var(--ink-2);border-radius:3px}
.button{display:inline-flex;align-items:center;gap:8px;font:inherit;font-weight:700;border-radius:99px;padding:10px 22px;cursor:pointer;border:2px solid var(--green);text-decoration:none;transition:transform 120ms var(--out),background-color 160ms var(--out)}
.button:active{transform:scale(.97)}
.button.primary{background:var(--green);color:#fff}
.button.secondary{background:transparent;color:var(--green)}
.on-wall .button.primary,header .button.primary{background:var(--yellow);border-color:var(--yellow);color:var(--ink)}
.on-wall .button.secondary{color:var(--on-wall);border-color:var(--on-wall-2)}
header .button.secondary{color:var(--on-wall);border-color:var(--wall-line);padding:6px 16px}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:4px 0 12px}
.sites{list-style:none;margin:28px 0 0;padding:0;border-top:1px solid var(--wall-line)}
.sites a{display:grid;grid-template-columns:1fr auto;gap:4px 16px;align-items:center;padding:16px 12px 16px 0;border-bottom:1px solid var(--wall-line);text-decoration:none;transition:background-color 160ms var(--out),padding 160ms var(--out)}
.sites a:hover{background:#24453d;padding-left:8px}
.sites .url{font-weight:700;font-size:1.05rem;overflow-wrap:anywhere}
.sites .proof{font-size:.9rem;color:var(--on-wall-2)}
.sites .go{color:var(--yellow);font-weight:700;font-size:.9rem}
.stages{list-style:none;margin:18px 0 20px;padding:0;position:relative}
.stages li{position:relative;padding:0 0 16px 30px;color:var(--ink-2)}
.stages li::before{content:"";position:absolute;left:4px;top:7px;width:12px;height:12px;border-radius:50%;box-shadow:inset 0 0 0 2px var(--line);background:#fff}
.stages li:not(:last-child)::after{content:"";position:absolute;left:9px;top:22px;bottom:2px;width:2px;background:var(--line)}
.stages .done{color:var(--ink)}
.stages .done::before{background:var(--green);box-shadow:none}
.stages .done:not(:last-child)::after{background:var(--green)}
.stages .now{color:var(--ink);font-weight:700}
.stages .now::before{background:var(--yellow);box-shadow:0 0 0 2px var(--ink)}
.stages .now .pulse{position:absolute;left:0;top:3px;width:20px;height:20px;border-radius:50%;border:2px solid var(--yellow);animation:pulse 1600ms var(--out) infinite}
@keyframes pulse{from{transform:scale(.6);opacity:1}to{transform:scale(1.6);opacity:0}}
.stages .count{display:block;font-weight:400;font-size:.9rem;color:var(--ink-2)}
.work{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr);gap:28px;margin:8px 0 24px}
.work h3{font-size:.8rem;letter-spacing:.08em;text-transform:uppercase;color:var(--ink-2);margin:0 0 6px}
.log{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
.log li{display:flex;gap:12px;align-items:baseline;justify-content:space-between;padding:9px 0;border-bottom:1px solid var(--line);font-size:.95rem}
.log .what{font-weight:700;overflow-wrap:anywhere}
.log .n{color:var(--ink-2);font-size:.9rem;white-space:nowrap}
.fixes li{justify-content:flex-start;align-items:flex-start}
.fixes .how{display:block;color:var(--ink-2);font-size:.85rem}
.fixes .mark{flex:none;width:18px;height:18px;margin-top:3px;border-radius:50%;background:var(--green);position:relative}
.fixes .mark::after{content:"";position:absolute;left:6px;top:3px;width:4px;height:8px;border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg)}
.fixes .no .mark{background:transparent;box-shadow:inset 0 0 0 2px var(--ink-2)}
.fixes .no .mark::after{display:none}
.fixes .new{animation:arrive 420ms var(--out) both}
.fixes .new .mark{animation:stamp 380ms 160ms var(--out) both}
@keyframes arrive{from{opacity:0;transform:translateY(6px)}}
@keyframes stamp{from{transform:scale(.4);opacity:0}}
.more summary{cursor:pointer;font-weight:700;color:var(--green);padding:10px 0}
.sum{font-size:1.1rem;font-weight:700;max-width:52ch;margin:0 0 18px}
@media (max-width:720px){.work{grid-template-columns:1fr}}
.history{list-style:none;margin:16px 0 0;padding:0;border-top:1px solid var(--line)}
.history li{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 16px;padding:12px 0;border-bottom:1px solid var(--line)}
.history form{margin:0}
.intro{list-style:none;margin:40px 0 36px;padding:0;border-top:1px solid var(--wall-line);max-width:640px}
.intro li{display:grid;grid-template-columns:44px 1fr;gap:16px;align-items:start;padding:16px 0;border-bottom:1px solid var(--wall-line)}
.intro .stop{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;font-weight:800;background:var(--yellow);color:var(--ink)}
.intro strong{display:block;color:#fff}
.intro span.small{display:block}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media (max-width:640px){h1.address{font-size:1.55rem}.card,.steps>.card{padding:20px 18px 22px}.steps>.card::before{position:static;width:36px;height:36px;font-size:1.05rem;margin-bottom:10px}main.wrap{padding-top:36px}}
@media (prefers-reduced-motion:reduce){.stages .now .pulse{animation:none;opacity:.5}.fixes .new,.fixes .new .mark{animation:none}.button,.sites a{transition:none}.button:active{transform:none}}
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

const signInPage = (demo: boolean): WebResponse =>
  page(
    200,
    'Sign in',
    null,
    `<h1>Find what stops people using your site, and fix it</h1>
<p class="lede">Tenji checks the pages of your site, makes each fix on a copy of the page and checks that it works, and changes your code only after you approve.</p>
<ol class="intro">
<li><span class="stop" aria-hidden="true">1</span><span><strong>Prove the site is yours</strong><span class="small">A meta tag, a file or a DNS record. Nobody can scan a site that is not theirs.</span></span></li>
<li><span class="stop" aria-hidden="true">2</span><span><strong>Tenji checks it and makes the fixes</strong><span class="small">Each fix is tried on a copy of the page: the problem must be gone and nothing new may appear.</span></span></li>
<li><span class="stop" aria-hidden="true">3</span><span><strong>You approve, it arrives as a pull request</strong><span class="small">Nothing reaches your code until you say so, and every fix can be undone.</span></span></li>
</ol>
<p class="on-wall row"><a class="button primary" href="/auth/github">Sign in with GitHub</a>${demo ? '<a class="button secondary" href="/demo">Watch Tenji check a sample shop</a>' : ''}</p>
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

type RunRow = { id: string; status: string; started_at: Date; pages: number };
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
        ? `<span class="count">${plural(active.pages, 'page')} checked${stage === 0 ? ' so far' : ''}</span>`
        : '';
    return `<li class="${state}"${state === 'now' ? ' aria-current="step"' : ''}>${state === 'now' ? '<span class="pulse" aria-hidden="true"></span>' : ''}${name}${count}</li>`;
  }).join('')}</ol>`;
}

type WorkPage = { url: string; problems: number };
type WorkFix = { title: string; verified: boolean; created_at: Date };

/** A page as the report names it: "Home page" for the site's own address, else its path. */
const pageName = (url: string, siteUrl: string) => {
  const path = new URL(url).pathname.slice(new URL(siteUrl).pathname.length);
  return path === '' || path === 'index.html' ? 'Home page' : path;
};

/**
 * What the agent has done on one run (D-082): each page with its problems, each fix with its test.
 * A fix written since the last refresh slides in, so a visitor sees the work arrive.
 */
function workOf(
  pages: WorkPage[],
  fixes: WorkFix[],
  siteUrl: string,
  now: Date,
  done: boolean,
): string {
  if (pages.length === 0) return '';
  const fixRow = (f: WorkFix) =>
    `<li class="${f.verified ? 'ok' : 'no'}${!done && now.getTime() - f.created_at.getTime() < 6_000 ? ' new' : ''}"><span class="mark" aria-hidden="true"></span><span><span class="what">${esc(f.title)}</span><span class="how">${f.verified ? 'Tested on a copy of the page' : 'Did not pass its test, so it is not offered'}</span></span></li>`;
  const shown = done ? fixes.slice(0, 5) : fixes;
  const rest = done ? fixes.slice(5) : [];
  return `<div class="work">
<section aria-labelledby="w-pages"><h3 id="w-pages">Pages</h3>
<ol class="log pages">${pages
    .map(
      (p) =>
        `<li><span class="what">${esc(pageName(p.url, siteUrl))}</span><span class="n">${p.problems === 0 ? 'No problems' : plural(p.problems, 'problem')}</span></li>`,
    )
    .join('')}</ol></section>
${
  fixes.length
    ? `<section aria-labelledby="w-fixes"><h3 id="w-fixes">Fixes</h3>
<ol class="log fixes">${shown.map(fixRow).join('')}</ol>${
        rest.length
          ? `<details class="more"><summary>Show ${String(rest.length)} more</summary><ol class="log fixes" start="${String(shown.length + 1)}">${rest.map(fixRow).join('')}</ol></details>`
          : ''
      }</section>`
    : ''
}
</div>`;
}

/** One line for a finished run: what was checked, found and proven. */
function sumOf(pages: WorkPage[], fixes: WorkFix[]): string {
  const problems = pages.reduce((n, p) => n + p.problems, 0);
  const tested = fixes.filter((f) => f.verified).length;
  return `<p class="sum">Checked ${plural(pages.length, 'page')} and found ${plural(problems, 'problem')}. ${String(tested)} ${tested === 1 ? 'fix' : 'fixes'} tested on a copy of the page; the report explains the rest.</p>`;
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
  const proven = proofState(site, now).startsWith('Proven');
  const active = runs.find(running);
  const progress = busy ? stagesOf(active, starting) : '';
  const history = runs.filter((r) => r !== active);
  const scanned = runs.some((r) => r.status === 'ready');
  const scans = `<li class="card${scanned ? ' done' : ''}" data-stop="2">
<h2>Scan</h2>
<p class="state">${busy ? 'Scanning' : scanned ? 'Results ready' : 'Not scanned yet'}</p>
${progress}
${busy ? '' : `<div class="row"><form method="post" action="/sites/${site.id}/scan"><button type="submit" class="button primary">Scan now</button></form></div>`}
<p class="small">Up to 10 pages, found from the site's sitemap.${busy ? ' This page updates by itself.' : ''}</p>
${
  history.length
    ? `<ul class="history">${history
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
  return page(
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
    busy ? `<meta http-equiv="refresh" content="5;url=/sites/${site.id}">` : '',
  );
}

/** Answers an app route, or null when the path is not one. */
export async function handleAppRequest(deps: AppDeps, req: Request): Promise<WebResponse | null> {
  const [pathname = '', query = ''] = req.path.split('?');
  if (pathname === '/demo' || pathname === '/demo/scan' || pathname === '/demo/open')
    return deps.demo && req.method === (pathname === '/demo' ? 'GET' : 'POST')
      ? demoRequest(deps, deps.demo, req.method, req.origin, pathname, query)
      : null;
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
      ? signInPage(!!deps.demo)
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
            select id, status, started_at,
              (select count(*)::int from pages p where p.run_id = scan_runs.id) as pages
            from scan_runs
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

/** The public demo (D-078): the owner's sample site, scanned by anyone, one scan at a time. */
async function demoRequest(
  deps: AppDeps,
  demo: { orgId: string; siteId: string },
  method: string,
  origin: string | null,
  pathname: string,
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
    const [row] = await tx<SiteRow[]>`
      select id, base_url, ownership_verified_at from sites
      where id = ${demo.siteId} and deleted_at is null`;
    return row
      ? {
          row,
          token: await issueOwnershipToken(tx, { siteId: row.id, token: fresh() }),
          fresh: await ownershipFresh(tx, { siteId: row.id, now }),
          runs: await tx<RunRow[]>`
            select id, status, started_at,
              (select count(*)::int from pages p where p.run_id = scan_runs.id) as pages
            from scan_runs
            where site_id = ${row.id} and started_at is not null
            order by started_at desc, id limit 10`,
        }
      : null;
  });
  if (!found) return missing(null);
  const latest = found.runs.find((r) => r.status === 'ready');

  if (pathname === '/demo/open') {
    if (!latest) return to('/demo');
    const token = randomBytes(32).toString('base64url');
    await asApp(deps.sql, demo.orgId, (tx) =>
      createReportLink(tx, {
        orgId: demo.orgId,
        runId: latest.id,
        token,
        expiresAt: new Date(now.getTime() + LINK_MS),
        canReview: false,
      }),
    );
    return to(`/r/${token}`);
  }

  if (pathname === '/demo/scan') {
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
      const result = await deps.verifySite({ siteUrl: found.row.base_url, token: found.token });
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
  const starting = done === 'scan_started' && !found.runs.some(running);
  const busy = starting || found.runs.some(running);
  const notice =
    done === 'scan_limit'
      ? 'The sample shop has been checked as often as it may be today. Open the latest report, or come back tomorrow.'
      : Object.hasOwn(NOTICES, done)
        ? (NOTICES[done] ?? '')
        : '';
  const host = new URL(found.row.base_url).host;
  const shown = found.runs.find(running) ?? latest;
  const work = shown
    ? await asApp(deps.sql, demo.orgId, async (tx) => ({
        pages: await tx<WorkPage[]>`
          select p.url, count(f.id)::int as problems
          from pages p left join findings f on f.page_id = p.id
          where p.run_id = ${shown.id}
          group by p.id, p.url
          order by length(p.url), p.url`,
        fixes: await tx<WorkFix[]>`
          select title, verified, created_at from fix_previews
          where run_id = ${shown.id} order by created_at, id`,
      }))
    : { pages: [], fixes: [] };
  const finished = !busy && shown !== undefined;
  return page(
    200,
    'Watch Tenji check a sample shop',
    null,
    `<h1>Watch Tenji check a sample shop</h1>
<p class="lede">This shop was built with real accessibility problems. Start a check and follow each stage as Tenji opens the pages, writes fixes and tries every fix on a copy of the page. It takes about three minutes.</p>
${notice ? `<p class="notice" role="status">${esc(notice)}</p>` : ''}
<section class="card demo${latest && !busy ? ' done' : ''}" aria-labelledby="shop">
<h2 id="shop"><a href="${esc(found.row.base_url)}">${esc(host)}${esc(new URL(found.row.base_url).pathname.replace(/\/$/, ''))}</a></h2>
<p class="state">${busy ? 'Scanning' : latest ? 'Results ready' : 'Not scanned yet'}</p>
${busy ? stagesOf(found.runs.find(running), starting) : ''}
${finished ? sumOf(work.pages, work.fixes) : ''}
${starting ? '' : workOf(work.pages, work.fixes, found.row.base_url, now, finished)}
<div class="row">${latest ? `<form method="post" action="/demo/open"><button type="submit" class="button ${busy ? 'secondary' : 'primary'}">Open the latest report</button></form>` : ''}${busy ? '' : `<form method="post" action="/demo/scan"><button type="submit" class="button ${latest ? 'secondary' : 'primary'}">${latest ? 'Check it again' : 'Start the check'}</button></form>`}</div>
<p class="small">${busy ? 'This page updates by itself.' : `Up to 10 pages. Nothing is changed on the shop itself.${latest ? ` Last checked ${esc(day(latest.started_at))}.` : ''}`}</p>
</section>`,
    busy ? '<meta http-equiv="refresh" content="5;url=/demo">' : '',
  );
}
