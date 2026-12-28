// The operator report end to end (D-045): org, site and run under RLS, the scan with crops, a ready
// run and a 14-day link that the report route serves. Pages come from Playwright routing.
import { FakeLlm, toolUse } from '@beacon/agent/testing';
import { InMemoryBlobStore } from '@beacon/core/testing';
import { createTestDb, type TestDb } from '@beacon/db/testing';
import { guardContext } from '@beacon/scanner';
import { handleReportRequest } from '@beacon/web';
import { chromium, type Browser, type BrowserContext } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { planReport } from './plan.ts';
import { runReport } from './run.ts';

const doc = (body: string) =>
  `<!doctype html><html lang="en"><head><title>t</title></head><body><main>${body}</main></body></html>`;
const PAGES: Record<string, string> = {
  'https://acme.test/': doc('<h1>Acme</h1><img src="/hero.png" width="40" height="30">'),
  'https://acme.test/contact': doc(
    '<h1>Contact</h1><a href="/x" style="display:inline-block;width:40px;height:20px"></a>',
  ),
};
const NOW = new Date('2026-11-17T09:00:00Z');
const TOKEN = 'Operatoroperatoroperatoroperatoroperator123';

let db: TestDb;
let browser: Browser;
let context: BrowserContext;

beforeAll(async () => {
  db = await createTestDb('report_cli');
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route('**/*', (route) => {
    const html = PAGES[route.request().url()];
    return html === undefined
      ? route.abort()
      : route.fulfill({ contentType: 'text/html', body: html });
  });
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
}, 60_000);
afterAll(async () => {
  await browser.close();
  await db.drop();
});

it(
  'FR-29: an operator run scans the pages, marks the run ready and returns a 14-day link the route serves',
  { timeout: 120_000 },
  async () => {
    const planned = planReport(['--requested-by', 'jo@acme.test', ...Object.keys(PAGES)]);
    if (!planned.ok) throw new Error(planned.error);
    const blobs = new InMemoryBlobStore();
    const deps = { sql: db.sql, context, blobs, clock: { now: () => NOW }, token: () => TOKEN };

    const first = await runReport(deps, planned.plan);
    const again = await runReport({ ...deps, token: () => `${TOKEN}x` }, planned.plan);

    expect(first).toEqual({ path: `/r/${TOKEN}`, expiresAt: new Date('2026-12-01T09:00:00Z') });
    const [run] = await db.sql<{ status: string; requested_by: string; n: number }[]>`
    select status, requested_by, (select count(*)::int from scan_runs) as n
    from scan_runs order by created_at limit 1`;
    expect(run).toEqual({ status: 'ready', requested_by: 'jo@acme.test', n: 2 });
    const [orgs] = await db.sql<{ orgs: number; sites: number }[]>`
    select (select count(*)::int from organizations) as orgs, (select count(*)::int from sites) as sites`;
    expect(orgs).toEqual({ orgs: 1, sites: 1 }); // a second report for the site reuses its org and site
    expect(again.path).toBe(`/r/${TOKEN}x`);

    const page = await handleReportRequest(
      { sql: db.sql, blobs, clock: { now: () => NOW } },
      first.path,
    );
    expect(page.status).toBe(200);
    expect(String(page.body)).toContain('Images need a text alternative');
    expect(String(page.body)).toContain('Links need words that say where they go');
    expect(blobs.blobs.size).toBeGreaterThan(0);
  },
);

it(
  'FR-29: with a reviewer, the served report shows the agent’s likely issues',
  { timeout: 120_000 },
  async () => {
    const planned = planReport([
      '--agent-review',
      '--requested-by',
      'jo@acme.test',
      'https://acme.test/contact',
    ]);
    if (!planned.ok) throw new Error(planned.error);
    const blobs = new InMemoryBlobStore();
    const llm = new FakeLlm([toolUse(['submit_review', { flags: [] }])]);
    const token = 'Reviewedreviewedreviewedreviewedreviewed12';

    const { path } = await runReport(
      {
        sql: db.sql,
        context,
        blobs,
        clock: { now: () => NOW },
        token: () => token,
        reviewer: { llm },
      },
      planned.plan,
    );

    const page = await handleReportRequest({ sql: db.sql, blobs, clock: { now: () => NOW } }, path);
    expect(String(page.body)).toContain('Likely issues the agent noticed');
    expect(String(page.body)).toContain('The agent flagged nothing on the pages it reviewed.');
  },
);

it(
  'FR-29: with a fix preview step, the served URL-only report shows the fixes Beacon would make',
  { timeout: 120_000 },
  async () => {
    const planned = planReport(['--requested-by', 'jo@acme.test', 'https://acme.test/']);
    if (!planned.ok) throw new Error(planned.error);
    const blobs = new InMemoryBlobStore();
    const page = PAGES['https://acme.test/'] ?? '';
    const llm = new FakeLlm([
      toolUse(['get_image', {}]),
      toolUse([
        'submit_proposal',
        {
          kind: 'patch',
          title: 'Add alt text to the hero',
          rationale: 'The hero shows the shop.',
          confidence: 0.9,
          ops: [
            {
              op: 'set_attr',
              at: page.indexOf('<img'),
              name: 'alt',
              value: 'Stoneware mugs on a shelf',
            },
          ],
        },
      ]),
    ]);
    const token = 'Previewpreviewpreviewpreviewpreviewpreview1';
    let n = 0;

    const { path } = await runReport(
      {
        sql: db.sql,
        context,
        blobs,
        clock: { now: () => NOW },
        token: () => token,
        preview: {
          llm,
          ids: { uuid: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` },
        },
      },
      planned.plan,
    );

    const html = String(
      (await handleReportRequest({ sql: db.sql, blobs, clock: { now: () => NOW } }, path)).body,
    );
    expect(html).toContain('Fixes Tenji would make');
    expect(html).toContain('Stoneware mugs on a shelf');
  },
);

it.each([
  [true, 1],
  [undefined, 0],
])(
  'FR-18: one switch turns colour fixes on; it is off unless asked for (colours: %s)',
  { timeout: 120_000 },
  async (colours, suggestions) => {
    const site = `https://faint-${String(suggestions)}.test/`;
    const page = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await page.route('**/*', (route) => {
      const path = route.request().url().slice(site.length);
      if (path === 'style.css')
        return route.fulfill({
          contentType: 'text/css',
          body: 'body{background:#f6f1e8}\n.price{color:#a8643a}\n',
        });
      return path === ''
        ? route.fulfill({
            contentType: 'text/html',
            body: doc('<h1>Shop</h1><p class="price">£24</p>').replace(
              '</head>',
              '<link rel="stylesheet" href="/style.css"></head>',
            ),
          })
        : route.abort();
    });
    await guardContext(page, () => Promise.resolve(['93.184.215.14']));
    const planned = planReport(['--requested-by', `jo@faint-${String(suggestions)}.test`, site]);
    if (!planned.ok) throw new Error(planned.error);
    let n = 0;
    try {
      await runReport(
        {
          sql: db.sql,
          context: page,
          blobs: new InMemoryBlobStore(),
          clock: { now: () => NOW },
          token: () => `Colourscolourscolourscolourscolourscolour${String(suggestions)}`,
          preview: {
            llm: new FakeLlm([]),
            ids: { uuid: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` },
          },
          ...(colours ? { colours } : {}),
        },
        planned.plan,
      );
    } finally {
      await page.close();
    }
    const made = await db.sql`
      select v.id from fix_previews v join scan_runs r on r.id = v.run_id
        join sites s on s.id = r.site_id
      where s.base_url = ${site} and v.rule_id = 'color-contrast'`;
    expect(made).toHaveLength(suggestions);
  },
);
