// The signed-in app (M2, D-068): the home page, adding a site and proving control of it. Every
// query runs as the session's organisation, so another organisation's site is simply not there.
import {
  asApp,
  resolveReviewLink,
  saveInstallation,
  signInGitHubUser,
  siteConnection,
  startSession,
} from '@beacon/db';
import { InMemoryBlobStore } from '@beacon/core/testing';
import { createTestDb, type TestDb } from '@beacon/db/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { handleAppRequest, type AppDeps } from './app-route.ts';

const NOW = new Date('2026-12-11T10:00:00Z');
const BASE = 'https://app.example.test';
let db: TestDb;
let proofs: Record<string, boolean> = {};
const checked: { siteUrl: string; token: string }[] = [];
const listed: string[] = [];
const started: unknown[] = [];
let accepting = true;
let limits: AppDeps['limits'];
let demo: AppDeps['demo'];
let check: AppDeps['check'];
let live: AppDeps['live'];
/** Moved forward only by tests about time; everywhere else the clock stands still. */
let passedMs = 0;
const blobs = new InMemoryBlobStore();
const orgs: Record<string, string> = {};

function deps(): AppDeps {
  return {
    sql: db.sql,
    clock: { now: () => new Date(NOW.getTime() + passedMs) },
    baseUrl: BASE,
    appSlug: 'beacon-fixes',
    newToken: () => 'bv_0123456789abcdef01234567',
    startScan: (job) => {
      if (accepting) started.push(job);
      return accepting;
    },
    ...(limits ? { limits } : {}),
    ...(demo ? { demo } : {}),
    ...(check ? { check } : {}),
    ...(live ? { live } : {}),
    blobs,
    listRepos: (installationId) => {
      listed.push(installationId);
      return Promise.resolve([
        { fullName: 'acme/site', defaultBranch: 'main' },
        { fullName: 'acme/<docs>', defaultBranch: 'trunk' },
      ]);
    },
    verifySite: (site) => {
      checked.push(site);
      return Promise.resolve(
        proofs[site.siteUrl] ? { ok: true, method: 'meta_tag' } : { ok: false },
      );
    },
  };
}

const call = (method: string, path: string, who: string | null, body = '', origin = BASE) =>
  handleAppRequest(deps(), {
    method,
    path,
    origin: method === 'GET' ? null : origin,
    host: 'app.example.test',
    cookie: who ? `beacon_session=${who}` : null,
    body,
  });
const text = (r: { body: string | Uint8Array } | null) => String(r?.body);
/** The whole page a streamed response sends, body then every later part. */
async function whole(r: Awaited<ReturnType<typeof call>>): Promise<string> {
  let page = String(r?.body);
  for await (const part of r?.stream ?? []) page += part;
  return page;
}

async function siteId(url: string): Promise<string> {
  const [row] = await db.sql<{ id: string }[]>`select id from sites where base_url = ${url}`;
  return row?.id ?? '';
}

beforeAll(async () => {
  db = await createTestDb('app_route');
  for (const [i, login] of ['ada', 'bo'].entries()) {
    const who = await signInGitHubUser(db.sql, {
      githubId: 700 + i,
      login,
      email: `${login}@example.test`,
      name: login,
    });
    orgs[login] = who.orgId;
    await startSession(db.sql, {
      userId: who.userId,
      token: `session-${login}`,
      at: NOW,
      expiresAt: new Date('2026-12-25T10:00:00Z'),
    });
  }
});
afterAll(async () => {
  await db.drop();
});

it('a visitor who is not signed in sees the sign-in page, and cannot post', async () => {
  const home = await call('GET', '/', null);
  expect(home?.status).toBe(200);
  expect(text(home)).toContain('href="/auth/github"');
  expect(text(home)).not.toContain('Add a site');

  expect((await call('POST', '/sites', null, 'url=https://acme.test'))?.status).toBe(303);
  expect(await siteId('https://acme.test/')).toBe('');
});

it('D-075: the app calls the product Tenji, signed in or not', async () => {
  for (const who of [null, 'session-ada']) {
    const page = text(await call('GET', '/', who));
    expect(page).toContain('Tenji');
    expect(page).not.toContain('Beacon');
  }
});

it('FR-03: a signed-in user adds a site and sees how to prove control of it', async () => {
  const added = await call('POST', '/sites', 'session-ada', 'url=https%3A%2F%2Facme.test');
  const id = await siteId('https://acme.test/');
  expect(added?.status).toBe(303);
  expect(added?.headers['location']).toBe(`/sites/${id}`);

  const page = text(await call('GET', `/sites/${id}`, 'session-ada'));
  expect(page).toContain('https://acme.test/');
  expect(page).toContain('beacon-verify=bv_0123456789abcdef01234567');
  expect(page).toContain('&lt;meta name=&quot;beacon-verification&quot;');
  expect(page).toContain('/.well-known/beacon-verification.txt');

  const home = text(await call('GET', '/', 'session-ada'));
  expect(home).toContain(`href="/sites/${id}"`);
  expect(home).toContain('Not proven yet');
  expect(home).toContain('href="/auth/github/install"');
});

it('FR-03: a site under a path keeps its path, as a folder, so the scan stays inside it', async () => {
  const cases: [typed: string, saved: string][] = [
    ['https://Pages.Test/beacon-demo-shop', 'https://pages.test/beacon-demo-shop/'],
    [
      'https://pages.test/beacon-demo-shop/about.html?x=1#top',
      'https://pages.test/beacon-demo-shop/',
    ],
    ['https://pages.test/', 'https://pages.test/'],
  ];
  for (const [typed, saved] of cases) {
    const res = await call('POST', '/sites', 'session-bo', `url=${encodeURIComponent(typed)}`);
    expect(res?.headers['location']).toBe(`/sites/${await siteId(saved)}`);
  }
  const id = await siteId('https://pages.test/beacon-demo-shop/');
  expect(text(await call('GET', `/sites/${id}`, 'session-bo'))).toContain(
    'https://pages.test/beacon-demo-shop/.well-known/beacon-verification.txt',
  );
});

it('FR-03: a site address that is not a web address is refused with a message', async () => {
  for (const url of ['', 'ftp://acme.test', 'not a url', 'x'.repeat(3000)]) {
    const res = await call('POST', '/sites', 'session-ada', `url=${encodeURIComponent(url)}`);
    expect(res?.status).toBe(400);
  }
});

it('FR-04: checking the proof records it only when the scanner finds the token', async () => {
  const id = await siteId('https://acme.test/');
  const miss = await call('POST', `/sites/${id}/verify`, 'session-ada');
  expect(miss?.headers['location']).toBe(`/sites/${id}?done=not_proven`);
  expect(text(await call('GET', `/sites/${id}?done=not_proven`, 'session-ada'))).toContain(
    'could not find the token',
  );

  proofs = { 'https://acme.test/': true };
  const hit = await call('POST', `/sites/${id}/verify`, 'session-ada');
  expect(hit?.headers['location']).toBe(`/sites/${id}?done=proven`);
  expect(checked.at(-1)).toEqual({
    siteUrl: 'https://acme.test/',
    token: 'bv_0123456789abcdef01234567',
  });
  expect(text(await call('GET', '/', 'session-ada'))).toContain('Proven until 10 January 2027');
});

it('NFR-16: another organisation cannot see, or act on, a site that is not theirs', async () => {
  const id = await siteId('https://acme.test/');
  expect((await call('GET', `/sites/${id}`, 'session-bo'))?.status).toBe(404);
  const before = checked.length;
  expect((await call('POST', `/sites/${id}/verify`, 'session-bo'))?.status).toBe(404);
  expect(checked.length).toBe(before);
  expect(text(await call('GET', '/', 'session-bo'))).not.toContain('acme.test');
});

it('a form posted from another origin is refused', async () => {
  const res = await call(
    'POST',
    '/sites',
    'session-ada',
    'url=https://x.test',
    'https://evil.test',
  );
  expect(res?.status).toBe(403);
  expect(await siteId('https://x.test/')).toBe('');
});

it('page text is escaped, and a path that is not an app route is not handled', async () => {
  await call(
    'POST',
    '/sites',
    'session-bo',
    `url=${encodeURIComponent('https://b.test/"><script>')}`,
  );
  const home = text(await call('GET', '/', 'session-bo'));
  expect(home).toContain('https://b.test/');
  expect(home).not.toContain('<script>');
  expect(await call('GET', '/nope', 'session-bo')).toBeNull();
});

it('FR-02: a site is connected to a repository the organisation installed the app on', async () => {
  const id = await siteId('https://acme.test/');
  const before = text(await call('GET', `/sites/${id}`, 'session-ada'));
  expect(before).toContain('href="/auth/github/install"');
  expect(before).not.toContain('<select');

  const org = orgs['ada'] ?? '';
  await asApp(db.sql, org, (tx) =>
    saveInstallation(tx, { orgId: org, installationId: '9001', account: 'acme' }),
  );
  const page = text(await call('GET', `/sites/${id}`, 'session-ada'));
  expect(page).toContain('<option value="9001:acme/site">acme/site</option>');
  expect(page).toContain('acme/&lt;docs&gt;');

  const res = await call('POST', `/sites/${id}/connect`, 'session-ada', 'repo=9001%3Aacme%2Fsite');
  expect(res?.headers['location']).toBe(`/sites/${id}?done=connected`);
  expect(await asApp(db.sql, org, (tx) => siteConnection(tx, id))).toEqual({
    installationId: '9001',
    repoFullName: 'acme/site',
    defaultBranch: 'main',
  });
  expect(text(await call('GET', `/sites/${id}`, 'session-ada'))).toContain(
    'Connected to <strong>acme/site</strong>',
  );
});

it('FR-02: a repository or installation that is not the organisation’s is refused', async () => {
  const id = await siteId('https://acme.test/');
  // An installation id of another organisation: never even asked about.
  const other = await call(
    'POST',
    `/sites/${id}/connect`,
    'session-ada',
    'repo=7777%3Aacme%2Fsite',
  );
  expect(other?.status).toBe(400);
  expect(listed).not.toContain('7777');
  // A repository the installation does not cover.
  const repo = await call('POST', `/sites/${id}/connect`, 'session-ada', 'repo=9001%3Aevil%2Frepo');
  expect(repo?.status).toBe(400);
  const org = orgs['ada'] ?? '';
  expect((await asApp(db.sql, org, (tx) => siteConnection(tx, id)))?.repoFullName).toBe(
    'acme/site',
  );
});

async function addRun(site: string, org: string, status: string): Promise<string> {
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version, started_at)
    values (${org}, ${site}, ${status}, 'none', 'none', 'none', 'none', '{}', 'axe', ${NOW})
    returning id`;
  return run?.id ?? '';
}

it('FR-04: a scan does not start until the site has proved control', async () => {
  const added = await call('POST', '/sites', 'session-ada', 'url=https://unproven.test');
  const path = added?.headers['location'] ?? '';

  const res = await call('POST', `${path}/scan`, 'session-ada');

  expect(res?.headers['location']).toBe(`${path}?done=prove_first`);
  expect(started).toEqual([]);
  expect(text(await call('GET', `${path}?done=prove_first`, 'session-ada'))).toContain(
    'Prove you control this site before scanning it',
  );
});

it('FR-05: a proven site starts one scan at a time, asked for by the signed-in person', async () => {
  const id = await siteId('https://acme.test/');
  const res = await call('POST', `/sites/${id}/scan`, 'session-ada');

  expect(res?.headers['location']).toBe(`/sites/${id}?done=scan_started`);
  expect(started).toEqual([
    {
      orgId: orgs['ada'],
      siteId: id,
      siteUrl: 'https://acme.test/',
      requestedBy: 'ada@example.test',
      connection: { installationId: '9001', repoFullName: 'acme/site', defaultBranch: 'main' },
    },
  ]);

  await addRun(id, orgs['ada'] ?? '', 'scanning');
  const again = await call('POST', `/sites/${id}/scan`, 'session-ada');
  expect(again?.headers['location']).toBe(`/sites/${id}?done=scan_running`);
  expect(started).toHaveLength(1);
  expect(text(await call('GET', `/sites/${id}`, 'session-ada'))).toContain('Scanning');
});

it('FR-10: a finished scan opens as a reviewer page, for its own organisation only', async () => {
  const id = await siteId('https://acme.test/');
  const run = await addRun(id, orgs['ada'] ?? '', 'ready');
  expect(text(await call('GET', `/sites/${id}`, 'session-ada'))).toContain(
    `action="/runs/${run}/open"`,
  );

  expect((await call('POST', `/runs/${run}/open`, 'session-bo'))?.status).toBe(404);
  const res = await call('POST', `/runs/${run}/open`, 'session-ada');
  expect(res?.status).toBe(303);
  const token = /^\/review\/([\w-]{32,})$/.exec(res?.headers['location'] ?? '')?.[1] ?? '';
  expect(await resolveReviewLink(db.sql, token, NOW)).toEqual({ orgId: orgs['ada'], runId: run });
  // The link is for this visit: it stops working the next day.
  const tomorrow = new Date(NOW.getTime() + 25 * 60 * 60 * 1000);
  expect(await resolveReviewLink(db.sql, token, tomorrow)).toBeNull();
});

async function provenSite(url: string, who: string): Promise<string> {
  const added = await call('POST', '/sites', who, `url=${url}`);
  const path = added?.headers['location'] ?? '';
  proofs = { [`${url}/`]: true };
  await call('POST', `${path}/verify`, who);
  return path;
}

it('FR-05: a second click before the first scan has written its run is told a scan is running', async () => {
  const path = await provenSite('https://double.test', 'session-bo');
  accepting = false;
  try {
    const res = await call('POST', `${path}/scan`, 'session-bo');
    expect(res?.headers['location']).toBe(`${path}?done=scan_running`);
  } finally {
    accepting = true;
  }
});

it('NFR-05: an organisation over its daily scans or model spend cannot start another scan', async () => {
  const path = await provenSite('https://limits.test', 'session-bo');
  const id = path.split('/').at(-1) ?? '';
  const bo = orgs['bo'] ?? '';
  const before = started.length;
  limits = { scansPerDay: 2, spendMicrosPerDay: 1_000_000 };
  try {
    await addRun(id, bo, 'ready');
    await addRun(id, bo, 'failed');
    const scans = await call('POST', `${path}/scan`, 'session-bo');
    expect(scans?.headers['location']).toBe(`${path}?done=scan_limit`);
    expect(text(await call('GET', `${path}?done=scan_limit`, 'session-bo'))).toContain(
      'reached today’s limit of 2 scans',
    );

    limits = { scansPerDay: 10, spendMicrosPerDay: 1_000_000 };
    await db.sql`
      insert into usage_ledger (org_id, kind, units, cost_micros) values (${bo}, 'model', 1, 1000000)`;
    const spend = await call('POST', `${path}/scan`, 'session-bo');
    expect(spend?.headers['location']).toBe(`${path}?done=spend_limit`);
    expect(started).toHaveLength(before);

    // Ada's organisation is not held back by Bo's usage.
    const ada = await provenSite('https://ada-limits.test', 'session-ada');
    expect((await call('POST', `${ada}/scan`, 'session-ada'))?.headers['location']).toBe(
      `${ada}?done=scan_started`,
    );
  } finally {
    limits = undefined;
  }
});

it('FR-05, D-086: the site page shows a starting or running scan and streams it live until it ends, with no refresh', async () => {
  const path = await provenSite('https://progress.test', 'session-bo');
  const id = path.split('/').at(-1) ?? '';
  const refresh = `<meta http-equiv="refresh" content="5;url=${path}">`;

  // Just after the click the run may not be written yet: the page still says a scan is under way.
  const starting = text(await call('GET', `${path}?done=scan_started`, 'session-bo'));
  expect(starting).toContain('Scanning');
  expect(starting).not.toContain(refresh);
  live = { steps: 0 };
  expect((await call('GET', `${path}?done=scan_started`, 'session-bo'))?.stream).toBeDefined();

  await addRun(id, orgs['bo'] ?? '', 'scanning');
  const running = await call('GET', path, 'session-bo');
  expect(text(running)).not.toContain(refresh);
  expect(running?.stream).toBeDefined();
  live = undefined;

  await db.sql`update scan_runs set status = 'ready' where site_id = ${id}`;
  expect(text(await call('GET', path, 'session-bo'))).not.toContain('http-equiv="refresh"');
});

it('FR-05: a running scan shows which stage it is in and how many pages it has checked so far', async () => {
  const path = await provenSite('https://stages.test', 'session-bo');
  const id = path.split('/').at(-1) ?? '';
  const bo = orgs['bo'] ?? '';
  const run = await addRun(id, bo, 'fixing');
  for (const url of ['https://stages.test/', 'https://stages.test/about'])
    await db.sql`insert into pages (org_id, run_id, url) values (${bo}, ${run}, ${url})`;

  const html = text(await call('GET', path, 'session-bo'));
  const stages = /<ol class="stages"[^]*?<\/ol>/.exec(html)?.[0] ?? '';
  expect(stages).toContain('Checking pages');
  expect(stages).toContain('2 pages checked');
  expect(stages).toMatch(/<li class="now"[^>]*aria-current="step"[^>]*>[^]*?Making fixes/);
  expect(stages).toContain('Checking the fixes');
});

async function demoSite(): Promise<string> {
  await asApp(
    db.sql,
    orgs['ada'] ?? '',
    (tx) =>
      tx`insert into sites (org_id, base_url, ownership_verified_at)
       values (${orgs['ada'] ?? ''}, 'https://shop.example.test/', ${NOW})
       on conflict do nothing`,
  );
  return siteId('https://shop.example.test/');
}

it('D-078: without a demo site set, /demo is not a page', async () => {
  demo = undefined;
  expect(await call('GET', '/demo', null)).toBeNull();
  expect(await call('POST', '/demo/scan', null)).toBeNull();
});

it('FR-05, D-078: anyone can start a scan of the demo site without signing in', async () => {
  const id = await demoSite();
  demo = { orgId: orgs['ada'] ?? '', siteId: id };
  started.length = 0;
  const page = text(await call('GET', '/demo', null));
  expect(page).toContain('shop.example.test');
  expect(page).toContain('action="/demo/scan"');

  const res = await call('POST', '/demo/scan', null);
  expect(res?.status).toBe(303);
  expect(res?.headers['location']).toBe('/demo?done=scan_started');
  expect(started).toEqual([
    expect.objectContaining({
      orgId: orgs['ada'],
      siteId: id,
      siteUrl: 'https://shop.example.test/',
    }),
  ]);
  demo = undefined;
});

it('D-078: the demo scans only from the app pages, one at a time, within the day limit', async () => {
  const id = await demoSite();
  demo = { orgId: orgs['ada'] ?? '', siteId: id };
  started.length = 0;
  expect((await call('POST', '/demo/scan', null, '', 'https://evil.test'))?.status).toBe(403);

  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version, started_at)
    values (${orgs['ada'] ?? ''}, ${id}, 'fixing', 'none', 'none', 'none', 'none', '{}', 'axe', ${NOW})
    returning id`;
  const running = text(await call('GET', '/demo', null));
  expect(running).toContain('aria-current="step"');
  expect(running).not.toContain('http-equiv="refresh"');
  expect(running).not.toContain('action="/demo/scan"');
  expect((await call('POST', '/demo/scan', null))?.headers['location']).toBe(
    '/demo?done=scan_running',
  );

  await db.sql`update scan_runs set status = 'ready' where id = ${run?.id ?? ''}`;
  limits = { scansPerDay: 0, spendMicrosPerDay: 1 };
  expect((await call('POST', '/demo/scan', null))?.headers['location']).toBe(
    '/demo?done=scan_limit',
  );
  limits = undefined;
  expect(started).toEqual([]);
  demo = undefined;
});

it('D-078: the latest demo report opens through a short link without signing in', async () => {
  const id = await demoSite();
  demo = { orgId: orgs['ada'] ?? '', siteId: id };
  await db.sql`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version, started_at)
    values (${orgs['ada'] ?? ''}, ${id}, 'ready', 'none', 'none', 'none', 'none', '{}', 'axe', ${NOW})`;
  expect(text(await call('GET', '/demo', null))).toContain('action="/demo/open"');
  const res = await call('POST', '/demo/open', null);
  expect(res?.status).toBe(303);
  const token = (res?.headers['location'] ?? '').replace('/r/', '');
  expect(token).toMatch(/^[\w-]{43}$/);
  const [link] = await db.sql<{ can_review: boolean; expires_at: Date }[]>`
    select can_review, expires_at from report_links order by created_at desc limit 1`;
  expect(link?.can_review).toBe(false);
  expect(link?.expires_at.getTime()).toBe(NOW.getTime() + 24 * 60 * 60 * 1000);
  demo = undefined;
});

it('D-078: the sign-in page offers the demo when there is one', async () => {
  demo = { orgId: orgs['ada'] ?? '', siteId: await demoSite() };
  expect(text(await call('GET', '/', null))).toContain('href="/demo"');
  demo = undefined;
  expect(text(await call('GET', '/', null))).not.toContain('href="/demo"');
});

it('D-082: the demo page shows the work as it happens, each page with its problems and each fix with its test, then sums it up', async () => {
  const id = await demoSite();
  const org = orgs['ada'] ?? '';
  demo = { orgId: org, siteId: id };
  const later = new Date(NOW.getTime() + 60_000);
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version, started_at)
    values (${org}, ${id}, 'fixing', 'none', 'none', 'none', 'none', '{}', 'axe', ${later})
    returning id`;
  const runId = run?.id ?? '';
  const pages = await db.sql<{ id: string }[]>`
    insert into pages (org_id, run_id, url) values
      (${org}, ${runId}, 'https://shop.example.test/'),
      (${org}, ${runId}, 'https://shop.example.test/shop.html')
    returning id`;
  const [home, shop] = pages.map((p) => p.id);
  const found = await db.sql<{ id: string }[]>`
    insert into findings (org_id, run_id, page_id, fingerprint, rule_id, impact, selector, html_snippet) values
      (${org}, ${runId}, ${home ?? ''}, 'f1', 'image-alt', 'critical', 'img', '<img>'),
      (${org}, ${runId}, ${home ?? ''}, 'f2', 'html-has-lang', 'serious', 'html', '<html>'),
      (${org}, ${runId}, ${shop ?? ''}, 'f3', 'label', 'critical', 'input', '<input>')
    returning id`;
  await db.sql`
    insert into fix_previews (org_id, run_id, finding_id, rule_id, title, rationale, before_html, after_html, verified)
    values (${org}, ${runId}, ${found[0]?.id ?? ''}, 'image-alt', 'Add alt text to the <logo>', 'r', '<img>', '<img alt="x">', true)`;

  const busy = text(await call('GET', '/demo', null));
  expect(busy).toContain('Home page');
  expect(busy).toMatch(/Home page[^]*2 problems[^]*shop\.html[^]*1 problem\b/);
  expect(busy).toContain('Add alt text to the &lt;logo&gt;');
  expect(busy).toContain('Tested on a copy of the page');

  await db.sql`update scan_runs set status = 'ready' where id = ${runId}`;
  const done = text(await call('GET', '/demo', null));
  expect(done).toContain('Checked 2 pages and found 3 problems');
  expect(done).toContain('1 fix tested');
  expect(done).toContain('Add alt text to the &lt;logo&gt;');
  await db.sql`update scan_runs set started_at = ${NOW} where id = ${runId}`;
  demo = undefined;
});

async function liveRun(url: string): Promise<{ site: string; run: string; org: string }> {
  const org = orgs['ada'] ?? '';
  await asApp(
    db.sql,
    org,
    (tx) =>
      tx`insert into sites (org_id, base_url, ownership_verified_at) values (${org}, ${url}, ${NOW})`,
  );
  const site = await siteId(url);
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version, started_at)
    values (${org}, ${site}, 'fixing', 'none', 'none', 'none', 'none', '{}', 'axe',
      ${new Date(NOW.getTime() - 102_000)})
    returning id`;
  return { site, run: run?.id ?? '', org };
}

it('D-089: the demo counts problems by cause, as the report does, so the same mistake twice is one problem', async () => {
  const { site, run, org } = await liveRun('https://causes.example.test/');
  demo = { orgId: org, siteId: site };
  const [page] = await db.sql<{ id: string }[]>`
    insert into pages (org_id, run_id, url) values (${org}, ${run}, 'https://causes.example.test/')
    returning id`;
  await db.sql`
    insert into findings (org_id, run_id, page_id, fingerprint, rule_id, impact, selector, html_snippet) values
      (${org}, ${run}, ${page?.id ?? ''}, 'c1', 'image-alt', 'critical', 'img.a', '<img class="a">'),
      (${org}, ${run}, ${page?.id ?? ''}, 'c2', 'image-alt', 'critical', 'img.b', '<img class="b">'),
      (${org}, ${run}, ${page?.id ?? ''}, 'c3', 'list', 'serious', 'ul', '<ul>'),
      (${org}, ${run}, ${page?.id ?? ''}, 'c4', 'listitem', 'serious', 'li', '<li>')`;
  await db.sql`update scan_runs set status = 'ready' where id = ${run}`;
  try {
    const done = text(await call('GET', '/demo', null));
    expect(done).toContain('Checked 1 page and found 2 problems');
    expect(done).toMatch(/Home page[^]*2 problems/);
  } finally {
    await db.sql`update scan_runs set started_at = ${NOW} where id = ${run}`;
    demo = undefined;
  }
});

it('FR-39: advice with a fix never adds to the problems the demo counts', async () => {
  const { site, run, org } = await liveRun('https://advice.example.test/');
  demo = { orgId: org, siteId: site };
  const [page] = await db.sql<{ id: string }[]>`
    insert into pages (org_id, run_id, url) values (${org}, ${run}, 'https://advice.example.test/')
    returning id`;
  await db.sql`
    insert into findings (org_id, run_id, page_id, fingerprint, rule_id, impact, selector, html_snippet) values
      (${org}, ${run}, ${page?.id ?? ''}, 'a1', 'image-alt', 'critical', 'img', '<img>'),
      (${org}, ${run}, ${page?.id ?? ''}, 'a2', 'vague-link', 'minor', 'a', '<a>')`;
  await db.sql`update scan_runs set status = 'ready' where id = ${run}`;
  try {
    const done = text(await call('GET', '/demo', null));
    expect(done).toContain('Checked 1 page and found 1 problem');
    expect(done).toMatch(/Home page[^]*1 problem\b/);
  } finally {
    await db.sql`update scan_runs set started_at = ${NOW} where id = ${run}`;
    demo = undefined;
  }
});

it('D-086: the running demo streams a new view each time the work changes, with no refresh, and ends when the run is ready', async () => {
  const { site, run, org } = await liveRun('https://stream.example.test/');
  demo = { orgId: org, siteId: site };
  const [page] = await db.sql<{ id: string }[]>`
    insert into pages (org_id, run_id, url, served_html)
    values (${org}, ${run}, 'https://stream.example.test/shop.html', '<title>Shop | Fern &amp; Clay</title>')
    returning id`;
  const [finding] = await db.sql<{ id: string }[]>`
    insert into findings (org_id, run_id, page_id, fingerprint, rule_id, impact, selector, html_snippet)
    values (${org}, ${run}, ${page?.id ?? ''}, 'f1', 'image-alt', 'critical', 'img', '<img>')
    returning id`;
  const ticks = [
    () => Promise.resolve(), // nothing changed: no new view
    () =>
      db.sql`insert into fix_previews (org_id, run_id, finding_id, rule_id, title, rationale,
          before_html, after_html, announced_before, announced_after, verified)
        values (${org}, ${run}, ${finding?.id ?? ''}, 'image-alt', 'Add alt text to the mug photo',
          'I looked at the image. It shows a speckled mug.', '<img>', '<img alt="x">',
          '- img', '- img "Speckled cream mug"', true)`.then(() => undefined),
    () => db.sql`update scan_runs set status = 'ready' where id = ${run}`.then(() => undefined),
  ];
  live = { steps: 10, wait: () => (ticks.shift() ?? (() => Promise.resolve()))() };
  try {
    const res = await call('GET', '/demo', null);
    expect(text(res)).not.toContain('http-equiv="refresh"');
    expect(text(res)).toContain('1:42');
    expect(text(res)).toContain('Shop');
    const page = await whole(res);
    expect(page.match(/<div class="frame/g)?.length).toBe(3);
    expect(page).toContain('I looked at the image. It shows a speckled mug.');
    expect(page).toContain('Image, with no name');
    expect(page).toContain('“Speckled cream mug”, image');
    expect(page).toContain('Checked 1 page and found 1 problem');
    expect(page).toContain('action="/demo/open"');
    expect(page.trimEnd().endsWith('</html>')).toBe(true);
  } finally {
    live = undefined;
    demo = undefined;
    await db.sql`update scan_runs set status = 'ready' where id = ${run}`;
  }
});

it('D-086: a stream that reaches its time limit closes the page with a link to keep watching', async () => {
  const { site, run, org } = await liveRun('https://limit.example.test/');
  demo = { orgId: org, siteId: site };
  live = { steps: 2, wait: () => Promise.resolve() };
  try {
    const page = await whole(await call('GET', '/demo', null));
    expect(page).toContain('<a class="button primary" href="/demo">Keep watching</a>');
    expect(page.trimEnd().endsWith('</html>')).toBe(true);
  } finally {
    live = undefined;
    demo = undefined;
    await db.sql`update scan_runs set status = 'ready' where id = ${run}`;
  }
});

it('D-086, D-124: a page stops following by the clock, before the server cuts it at five minutes', async () => {
  const { site, run, org } = await liveRun('https://slow-look.example.test/');
  demo = { orgId: org, siteId: site };
  // Each look takes long on a busy server, so counting looks is not counting time.
  live = {
    wait: () => {
      passedMs += 10_000;
      return Promise.resolve();
    },
  };
  try {
    const page = await whole(await call('GET', '/demo', null));
    expect(passedMs).toBeLessThanOrEqual(250_000);
    expect(passedMs).toBeGreaterThanOrEqual(200_000);
    expect(page).toContain('<a class="button primary" href="/demo">Keep watching</a>');
  } finally {
    passedMs = 0;
    live = undefined;
    demo = undefined;
    await db.sql`update scan_runs set status = 'ready' where id = ${run}`;
  }
});

it('FR-05, D-124: while pages are checked, the page says which one is being checked and how many there are', async () => {
  const { site, run, org } = await liveRun('https://which.example.test/');
  demo = { orgId: org, siteId: site };
  live = { steps: 0 };
  const urls = ['', 'shop.html', '<b>.html'].map((p) => `https://which.example.test/${p}`);
  await db.sql`update scan_runs set status = 'scanning' where id = ${run}`;
  try {
    // A scan started before this was saved: no list, so nothing is guessed.
    expect(text(await call('GET', '/demo', null))).not.toContain('Checking page');

    await db.sql`update scan_runs set planned_urls = ${urls} where id = ${run}`;
    const first = text(await call('GET', '/demo', null));
    expect(first).toContain('Checking page 1 of 3: Home page');

    await db.sql`insert into pages (org_id, run_id, url) values
      (${org}, ${run}, ${urls[0] ?? ''}), (${org}, ${run}, ${urls[1] ?? ''})`;
    const last = text(await call('GET', '/demo', null));
    expect(last).toContain('Checking page 3 of 3: ');
    expect(last).not.toContain('<b>');
    expect(text(await call('GET', `/sites/${site}`, 'session-ada'))).toContain(
      '2 of 3 pages checked so far',
    );

    await db.sql`update scan_runs set status = 'fixing' where id = ${run}`;
    expect(text(await call('GET', '/demo', null))).not.toContain('Checking page');
  } finally {
    live = undefined;
    demo = undefined;
    await db.sql`update scan_runs set status = 'ready' where id = ${run}`;
  }
});

it('D-087: the demo shows the element on the bench from its own run, and serves no other crop', async () => {
  const { site, run, org } = await liveRun('https://bench.example.test/');
  demo = { orgId: org, siteId: site };
  const png = new Uint8Array([137, 80, 78, 71, 1]);
  const ref = await blobs.put(png, 'image/png');
  const stranger = await blobs.put(new Uint8Array([137, 80, 78, 71, 2]), 'image/png');
  const [page] = await db.sql<{ id: string }[]>`
    insert into pages (org_id, run_id, url) values (${org}, ${run}, 'https://bench.example.test/')
    returning id`;
  await db.sql`
    insert into findings (org_id, run_id, page_id, fingerprint, rule_id, impact, selector, html_snippet, evidence)
    values (${org}, ${run}, ${page?.id ?? ''}, 'f1', 'image-alt', 'critical', 'img', '<img>',
      ${db.sql.json({ crop: ref })})`;
  await db.sql`insert into fix_jobs (org_id, run_id, fingerprint, status) values (${org}, ${run}, 'f1', 'running')`;
  live = { steps: 0 };
  try {
    const html = text(await call('GET', '/demo', null));
    const src = `/demo/crops/${ref.slice('blob://'.length)}`;
    expect(html).toContain(`src="${src}"`);
    expect(html).toContain('Images need a text alternative');
    const img = await call('GET', src, null);
    expect(img?.headers['content-type']).toBe('image/png');
    expect(img?.body).toEqual(png);
    expect(
      (await call('GET', `/demo/crops/${stranger.slice('blob://'.length)}`, null))?.status,
    ).toBe(404);
  } finally {
    live = undefined;
    demo = undefined;
    await db.sql`update scan_runs set status = 'ready' where id = ${run}`;
  }
});

const CHECK_ORG = '00000000-0000-4000-8000-00000000c4ec';
const form = (url: string, consent = true) =>
  `url=${encodeURIComponent(url)}${consent ? '&consent=yes' : ''}`;
async function freeChecks(): Promise<void> {
  await db.sql`insert into organizations (id, name) values (${CHECK_ORG}, 'Free checks')
    on conflict do nothing`;
  check = { orgId: CHECK_ORG };
}

it('FR-32: without a free-check organisation, /check is not a page', async () => {
  check = undefined;
  expect(await call('GET', '/check', null)).toBeNull();
  expect(await call('POST', '/check', null, form('https://fern.example.test'))).toBeNull();
});

it('FR-32: anyone can check a site from its address, without signing in or proving it, and gets a capped scan', async () => {
  await freeChecks();
  started.length = 0;
  const page = text(await call('GET', '/check', null));
  expect(page).toContain('action="/check"');
  expect(page).toMatch(/<input[^>]*name="url"/);
  expect(page).toMatch(/<input[^>]*type="checkbox"[^>]*name="consent"[^>]*required/);

  const res = await call(
    'POST',
    '/check',
    null,
    form('https://Fern.example.test/shop/cart.html?x=1'),
  );
  const id = await siteId('https://fern.example.test/shop/');
  expect(id).not.toBe('');
  expect(res?.status).toBe(303);
  expect(res?.headers['location']).toBe(`/check/${id}?done=scan_started`);
  expect(started).toEqual([
    {
      orgId: CHECK_ORG,
      siteId: id,
      siteUrl: 'https://fern.example.test/shop/',
      requestedBy: 'free check',
      connection: null,
      fixes: 3,
    },
  ]);
  const watching = text(await call('GET', `/check/${id}?done=scan_started`, null));
  expect(watching).toContain('fern.example.test/shop');
  expect(watching).toContain('class="studio"');
  check = undefined;
});

it('FR-32: a check needs the permission box, a web address and a post from the app itself', async () => {
  await freeChecks();
  started.length = 0;
  const unticked = await call('POST', '/check', null, form('https://nobox.example.test', false));
  expect(unticked?.status).toBe(400);
  expect(text(unticked)).toContain('permission');
  const bad = await call('POST', '/check', null, form('ftp://files.example.test'));
  expect(bad?.status).toBe(400);
  expect(text(bad)).toContain('web address');
  const forged = await call(
    'POST',
    '/check',
    null,
    form('https://x.example.test'),
    'https://evil.test',
  );
  expect(forged?.status).toBe(403);
  expect(started).toEqual([]);
  expect(await siteId('https://nobox.example.test/')).toBe('');
  check = undefined;
});

it('FR-32: a site is checked at most once a day, and all free checks share one daily limit', async () => {
  await freeChecks();
  started.length = 0;
  await call('POST', '/check', null, form('https://daily.example.test'));
  const id = await siteId('https://daily.example.test/');
  await db.sql`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version, started_at)
    values (${CHECK_ORG}, ${id}, 'ready', 'none', 'none', 'none', 'none', '{}', 'axe',
      ${new Date(NOW.getTime() - 60 * 60 * 1000)})`;
  const again = await call('POST', '/check', null, form('https://daily.example.test/about.html'));
  expect(again?.headers['location']).toBe(`/check/${id}?done=checked_today`);
  expect(started).toHaveLength(1);

  limits = { scansPerDay: 0, spendMicrosPerDay: 1 };
  const full = await call('POST', '/check', null, form('https://other.example.test'));
  expect(full?.status).toBe(429);
  expect(text(full)).toContain('tomorrow');
  limits = undefined;
  expect(started).toHaveLength(1);
  check = undefined;
});

it('FR-32: a finished check opens a private 14-day report, and its page shows only its own crops', async () => {
  await freeChecks();
  await call('POST', '/check', null, form('https://done.example.test'));
  const id = await siteId('https://done.example.test/');
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version, started_at)
    values (${CHECK_ORG}, ${id}, 'ready', 'none', 'none', 'none', 'none', '{}', 'axe', ${NOW})
    returning id`;
  const ref = await blobs.put(new Uint8Array([137, 80, 78, 71, 9]), 'image/png');
  const [page] = await db.sql<{ id: string }[]>`
    insert into pages (org_id, run_id, url) values (${CHECK_ORG}, ${run?.id ?? ''}, 'https://done.example.test/')
    returning id`;
  await db.sql`
    insert into findings (org_id, run_id, page_id, fingerprint, rule_id, impact, selector, html_snippet, evidence)
    values (${CHECK_ORG}, ${run?.id ?? ''}, ${page?.id ?? ''}, 'k1', 'image-alt', 'critical', 'img', '<img>',
      ${db.sql.json({ crop: ref })})`;

  const done = text(await call('GET', `/check/${id}`, null));
  expect(done).toContain(`action="/check/${id}/open"`);
  const crop = `/check/${id}/crops/${ref.slice('blob://'.length)}`;
  expect((await call('GET', crop, null))?.headers['content-type']).toBe('image/png');
  const res = await call('POST', `/check/${id}/open`, null);
  expect(res?.status).toBe(303);
  expect(res?.headers['location']).toMatch(/^\/r\/[\w-]{43}$/);
  const [link] = await db.sql<{ can_review: boolean; expires_at: Date }[]>`
    select can_review, expires_at from report_links order by created_at desc limit 1`;
  expect(link?.can_review).toBe(false);
  expect(link?.expires_at.getTime()).toBe(NOW.getTime() + 14 * 24 * 60 * 60 * 1000);

  // A signed-in organisation's site is not a free check, whatever its id.
  const theirs = await siteId('https://acme.test/');
  expect((await call('GET', `/check/${theirs}`, null))?.status).toBe(404);
  expect((await call('POST', `/check/${theirs}/open`, null))?.status).toBe(404);
  check = undefined;
});

it('FR-32: the sign-in page offers a free check when there is one', async () => {
  await freeChecks();
  expect(text(await call('GET', '/', null))).toContain('href="/check"');
  check = undefined;
  expect(text(await call('GET', '/', null))).not.toContain('href="/check"');
});

it('FR-35: when the AI service fails, the demo and the free check say the fixes could not be written', async () => {
  const { site, run, org } = await liveRun('https://down.example.test/');
  const [page] = await db.sql<{ id: string }[]>`
    insert into pages (org_id, run_id, url) values (${org}, ${run}, 'https://down.example.test/')
    returning id`;
  const [finding] = await db.sql<{ id: string }[]>`
    insert into findings (org_id, run_id, page_id, fingerprint, rule_id, impact, selector, html_snippet) values
      (${org}, ${run}, ${page?.id ?? ''}, 'd1', 'image-alt', 'critical', 'img', '<img>')
    returning id`;
  await db.sql`
    insert into fix_jobs (org_id, run_id, fingerprint, status, error_code) values
      (${org}, ${run}, 'd1', 'failed', 'MODEL_KEY_REJECTED'),
      (${org}, ${run}, 'd2', 'failed', 'MODEL_KEY_REJECTED')`;
  await db.sql`update scan_runs set status = 'ready' where id = ${run}`;
  try {
    demo = { orgId: org, siteId: site };
    check = { orgId: org };
    for (const path of ['/demo', `/check/${site}`]) {
      const none = text(await call('GET', path, null));
      expect(none, path).toContain(
        'Checked 1 page and found 1 problem. Tenji could not write fixes this time.',
      );
      expect(none, path).not.toContain('No repairs this time');
      expect(none, path).not.toContain('MODEL_KEY_REJECTED');
    }
    await db.sql`
      insert into fix_previews (org_id, run_id, finding_id, rule_id, title, rationale, before_html, after_html, verified)
      values (${org}, ${run}, ${finding?.id ?? ''}, 'image-alt', 'Add alt text', 'r', '<img>', '<img alt="x">', true)`;
    const some = text(await call('GET', '/demo', null));
    expect(some).toContain('1 fix tested on a copy of the page');
    expect(some).toContain('2 more could not be written this time');
  } finally {
    await db.sql`update scan_runs set started_at = ${NOW} where id = ${run}`;
    demo = undefined;
    check = undefined;
  }
});

it('D-123: page titles and the clock use Barlow, and a site address stays in Atkinson', async () => {
  const page = text(await call('GET', '/', null));
  expect(page).toMatch(/\nh1\{font-family:var\(--headline\);font-weight:600/);
  // An address has to be read letter by letter, so I, l and 1 must look different.
  expect(page).toMatch(/\nh1\.address\{font-family:"Atkinson Hyperlegible Next"/);
  expect(page).toMatch(/\n\.clock \.t\{font:600 [^;]*var\(--headline\)/);
});
