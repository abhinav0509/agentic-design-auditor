// The hosted app in a real browser (FR-01, FR-03, NFR-06, D-069): sign in through a scripted GitHub,
// add a site with the page's own form, and scan each page of the app with axe in light and dark.
import { InMemoryBlobStore } from '@beacon/core/testing';
import { asApp, signInGitHubUser, startSession } from '@beacon/db';
import { createTestDb, type TestDb } from '@beacon/db/testing';
import { guardContext, scanPageContent } from '@beacon/scanner';
import { createAppServer, type AppServerOptions } from '@beacon/web';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';

let db: TestDb;
let server: Server;
let browser: Browser;
let base: string;
const pages: Record<string, string> = {};
let options: AppServerOptions;

beforeAll(async () => {
  db = await createTestDb('app_browser');
  // The server reads baseUrl per request, so it can be filled in once the port is known.
  options = {
    sql: db.sql,
    blobs: new InMemoryBlobStore(),
    clock: { now: () => new Date('2026-12-11T10:00:00Z') },
    baseUrl: '',
    github: { clientId: 'client-1', clientSecret: 'secret-1', appSlug: 'beacon-fixes' },
    verifySite: () => Promise.resolve({ ok: false }),
    fetch: (url) => {
      const u = String(url);
      if (u.endsWith('/access_token')) return Promise.resolve(Response.json({ access_token: 't' }));
      if (u.endsWith('/user'))
        return Promise.resolve(Response.json({ id: 1, login: 'ada', name: 'Ada' }));
      return Promise.resolve(
        Response.json([{ email: 'ada@example.test', primary: true, verified: true }]),
      );
    },
  };
  server = createAppServer(options);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  options.baseUrl = base;
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser.close();
  await new Promise((done) => server.close(done));
  await db.drop();
});

it('FR-01, FR-03: a person signs in with GitHub and adds a site, using only the pages', async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(base);
    pages['sign-in'] = await page.content();
    const link = page.getByRole('link', { name: 'Sign in with GitHub' });
    expect(await link.getAttribute('href')).toBe('/auth/github');
    // The browser must not go to the real GitHub, and a route cannot catch a redirect's target. So
    // the test stands in for GitHub's consent screen: it takes the state and returns with a code.
    const start = await context.request.get(`${base}/auth/github`, { maxRedirects: 0 });
    const state = new URL(start.headers()['location'] ?? '').searchParams.get('state') ?? '';
    await page.goto(`${base}/auth/github/callback?code=c&state=${state}`);
    await page.getByRole('heading', { name: 'Your sites' }).waitFor();
    expect(await page.getByText('ada@example.test').count()).toBe(1);
    pages['home'] = await page.content();

    await page.getByLabel('Site address').fill('https://acme.test/shop');
    await page.getByRole('button', { name: 'Add site' }).click();
    await page.getByRole('heading', { name: 'https://acme.test/' }).waitFor();
    await page.getByRole('button', { name: 'Check now' }).click();
    await page.getByRole('status').waitFor();
    pages['site'] = await page.content();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('link', { name: 'Sign in with GitHub' }).waitFor();
  } finally {
    await context.close();
  }
}, 60_000);

it('D-078: a visitor reaches the demo from the sign-in page, without signing in', async () => {
  const owner = await signInGitHubUser(db.sql, {
    githubId: 9,
    login: 'owner',
    email: 'owner@example.test',
    name: 'Owner',
  });
  const [site] = await asApp(
    db.sql,
    owner.orgId,
    (tx) => tx<{ id: string }[]>`
      insert into sites (org_id, base_url, ownership_verified_at)
      values (${owner.orgId}, 'https://shop.example.test/', now()) returning id`,
  );
  options.demo = { orgId: owner.orgId, siteId: site?.id ?? '' };
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(base);
    await page.getByRole('link', { name: 'Watch Tenji check a sample shop' }).click();
    await page.getByRole('heading', { name: 'Watch Tenji check a sample shop' }).waitFor();
    expect(await page.getByRole('button', { name: 'Start the check' }).count()).toBe(1);
    pages['demo'] = await page.content();
  } finally {
    await context.close();
    delete options.demo;
  }
});

it('FR-21: an owner turns weekly checks on by keyboard, on a small screen', async () => {
  const owner = await signInGitHubUser(db.sql, {
    githubId: 10,
    login: 'grace',
    email: 'grace@example.test',
    name: 'Grace',
  });
  const [site] = await asApp(
    db.sql,
    owner.orgId,
    (tx) => tx<{ id: string }[]>`
      insert into sites (org_id, base_url, ownership_verified_at)
      values (${owner.orgId}, 'https://grace.example.test/', now()) returning id`,
  );
  await startSession(db.sql, {
    userId: owner.userId,
    token: 'grace-session',
    at: new Date('2026-12-11T09:00:00Z'),
    expiresAt: new Date('2026-12-12T09:00:00Z'),
  });
  options.weekly = { token: 't'.repeat(40), run: () => Promise.resolve(false) };
  const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
  try {
    await context.addCookies([{ name: 'beacon_session', value: 'grace-session', url: base }]);
    const page = await context.newPage();
    await page.goto(`${base}/sites/${site?.id ?? ''}`);
    const on = page.getByRole('button', { name: /every week/ });
    await on.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: /Stop/ }).waitFor();
    pages['watched'] = await page.content();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
  } finally {
    await context.close();
    delete options.weekly;
  }
});

it.each(
  (['sign-in', 'home', 'site', 'watched', 'demo'] as const).flatMap((p) =>
    (['light', 'dark'] as const).map((c) => [p, c] as const),
  ),
)(
  'NFR-06: the %s page of the app has no axe violations (%s)',
  { timeout: 60_000 },
  async (name, colorScheme) => {
    const context = await browser.newContext({ colorScheme });
    try {
      const url = 'https://app.test/';
      await context.route('**/*', (route) =>
        route.fulfill({ contentType: 'text/html', body: pages[name] ?? '' }),
      );
      await guardContext(context, () => Promise.resolve(['93.184.215.14']));
      const { findings, reported } = await scanPageContent(context, url);
      expect(pages[name]).toContain('<main');
      expect([...findings, ...reported].map((f) => `${f.engine_rule} ${f.target}`)).toEqual([]);
    } finally {
      await context.close();
    }
  },
);
