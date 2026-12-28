// Fix previews from the URL alone (FR-29, D-056): no repo. The fixer works on the page as served and
// sees images through the scan's crops of the live page; the verifier checks the fix on that copy.
import { noModel } from '@beacon/agent';
import { FakeLlm, toolUse } from '@beacon/agent/testing';
import { InMemoryBlobStore } from '@beacon/core/testing';
import { asApp, loadReportInput } from '@beacon/db';
import { createTestDb, seedOrg, type TestDb } from '@beacon/db/testing';
import { IMAGES_DIR } from '@beacon/evals';
import { guardContext } from '@beacon/scanner';
import { readFileSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { leftOf, type FixJobResult } from './fix-job.ts';
import { previewFixes } from './preview-fixes.ts';
import { scanRun } from './scan-run.ts';

const ORG = '00000000-0000-4000-8000-0000000000aa';
const URL_ = 'https://studio.example/about';
const PAGE = readFileSync(new URL('../clean/about.html', IMAGES_DIR), 'utf8').replace(
  ' alt="Potter shaping a bowl on a wheel"',
  '',
);
const IMAGE = readFileSync(new URL('studio.jpg', IMAGES_DIR));
let next = 0;
const ids = { uuid: () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}` };
const clock = { now: () => new Date('2026-11-22T10:00:00.000Z') };

let db: TestDb;
let seed: Record<string, string>;
let browser: Browser;
let context: BrowserContext;

beforeAll(async () => {
  db = await createTestDb('preview_fixes');
  seed = await seedOrg(db.sql, ORG);
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (url === URL_) return route.fulfill({ contentType: 'text/html', body: PAGE });
    if (url === 'https://studio.example/img/studio.jpg')
      return route.fulfill({ contentType: 'image/jpeg', body: IMAGE });
    return route.abort();
  });
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
}, 60_000);
afterAll(async () => {
  await browser.close();
  await db.drop();
});

it('FR-29: with only the URL, a finding gets the fix Beacon would make, verified on a copy of the live page', async () => {
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'queued', 'none', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  const blobs = new InMemoryBlobStore();
  await scanRun({ sql: db.sql, context, blobs }, { orgId: ORG, runId, urls: [URL_] });
  const llm = new FakeLlm([
    toolUse(['get_image', {}]),
    toolUse([
      'submit_proposal',
      {
        kind: 'patch',
        title: 'Add alt text to the studio photo',
        rationale: 'The photo shows the studio at work.',
        confidence: 0.9,
        ops: [
          {
            op: 'set_attr',
            at: PAGE.indexOf('<img'),
            name: 'alt',
            value: 'Potter shaping a bowl on a wheel',
          },
        ],
      },
    ]),
  ]);

  await previewFixes({ sql: db.sql, browser, llm, clock, ids, blobs }, { orgId: ORG, runId });

  const input = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, runId));
  expect(input.previews).toEqual([
    expect.objectContaining({
      pageUrl: URL_,
      ruleId: 'image-alt',
      before: '<img src="/img/studio.jpg">',
      after: '<img src="/img/studio.jpg" alt="Potter shaping a bowl on a wheel">',
      announcedBefore: '- img',
      announcedAfter: '- img "Potter shaping a bowl on a wheel"',
      verified: true,
    }),
  ]);
  expect(input.previews[0]?.crop).not.toBeNull();
  // The model saw the live page's image, not an error.
  const imageResult = llm.calls[1]?.messages.find((m) => m.role === 'tool');
  expect(JSON.stringify(imageResult)).toContain('"type":"image"');
  const [status] = await db.sql`select status from scan_runs where id = ${runId}`;
  expect(status).toEqual({ status: 'ready' });
}, 120_000);

it('FR-29, D-081: fixes run up to `concurrency` at a time, and the run is ready once all are done', async () => {
  const many = PAGE.replace(
    '<img',
    ['a', 'b', 'c', 'd'].map((n) => `<img src="/img/${n}.jpg">`).join('') + '<img',
  );
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'queued', 'none', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  const page = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await page.route('**/*', (route) =>
    route.request().url() === URL_
      ? route.fulfill({ contentType: 'text/html', body: many })
      : route.abort(),
  );
  await guardContext(page, () => Promise.resolve(['93.184.215.14']));
  const blobs = new InMemoryBlobStore();
  await scanRun({ sql: db.sql, context: page, blobs }, { orgId: ORG, runId, urls: [URL_] });
  await page.close();

  // Every call waits until three are in flight (or a moment passes), then asks a question.
  let inFlight = 0;
  let most = 0;
  const llm = {
    async complete() {
      most = Math.max(most, ++inFlight);
      for (let i = 0; i < 50 && inFlight < 3; i++) await new Promise((r) => setTimeout(r, 10));
      inFlight--;
      return toolUse([
        'submit_proposal',
        {
          kind: 'needs_input',
          title: 'Ask',
          rationale: 'Unclear purpose.',
          confidence: 0.4,
          question: { text: 'What does this image show?', options: ['Skip'] },
        },
      ]);
    },
  };

  await previewFixes(
    { sql: db.sql, browser, llm, clock, ids, blobs, concurrency: 3 },
    { orgId: ORG, runId },
  );

  expect(most).toBe(3);
  const jobs = await db.sql`select status from fix_jobs where run_id = ${runId}`;
  expect(jobs.length).toBeGreaterThanOrEqual(5);
  expect(jobs.every((j) => j['status'] === 'done')).toBe(true);
  const [status] = await db.sql`select status from scan_runs where id = ${runId}`;
  expect(status).toEqual({ status: 'ready' });
}, 120_000);

it('FR-29, D-083: a fix shows the element where it sits on the page, the scan shot outlined in yellow', async () => {
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'queued', 'none', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  const blobs = new InMemoryBlobStore();
  await scanRun({ sql: db.sql, context, blobs }, { orgId: ORG, runId, urls: [URL_] });
  const llm = new FakeLlm([
    toolUse([
      'submit_proposal',
      {
        kind: 'patch',
        title: 'Add alt text to the studio photo',
        rationale: 'The photo shows the studio at work.',
        confidence: 0.9,
        ops: [
          { op: 'set_attr', at: PAGE.indexOf('<img'), name: 'alt', value: 'Potter at a wheel' },
        ],
      },
    ]),
  ]);

  await previewFixes({ sql: db.sql, browser, llm, clock, ids, blobs }, { orgId: ORG, runId });

  const [row] = await db.sql<{ shot: string | null; crop: string | null }[]>`
    select f.evidence->>'crop' as shot, p.crop from fix_previews p
    join findings f on f.id = p.finding_id where p.run_id = ${runId}`;
  expect(row?.shot).toMatch(/^blob:/);
  expect(row?.crop).toBe(row?.shot);
}, 120_000);

it('FR-32: with `max`, only that many fixes are tried, one per rule, most severe first; the rest wait for the code', async () => {
  // Two images with no text (critical), a field with no label (critical), no page language (serious).
  const mixed = PAGE.replace('<html lang="en-GB">', '<html>')
    .replace('<label for="news-email">Email address</label>', '')
    .replace('<img', '<img src="/img/a.jpg"><img');
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'queued', 'none', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  const page = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await page.route('**/*', (route) =>
    route.request().url() === URL_
      ? route.fulfill({ contentType: 'text/html', body: mixed })
      : route.abort(),
  );
  await guardContext(page, () => Promise.resolve(['93.184.215.14']));
  const blobs = new InMemoryBlobStore();
  await scanRun({ sql: db.sql, context: page, blobs }, { orgId: ORG, runId, urls: [URL_] });
  await page.close();
  const ask = toolUse([
    'submit_proposal',
    {
      kind: 'needs_input',
      title: 'Ask',
      rationale: 'Unclear purpose.',
      confidence: 0.4,
      question: { text: 'What is this for?', options: ['Skip'] },
    },
  ]);
  const llm = { complete: () => Promise.resolve(ask) };

  await previewFixes(
    { sql: db.sql, browser, llm, clock, ids, blobs, concurrency: 3, max: 2 },
    { orgId: ORG, runId },
  );

  const jobs = await db.sql<{ status: string; rule_id: string; impact: string }[]>`
    select distinct on (j.id) j.status, f.rule_id, f.impact
    from fix_jobs j join findings f on f.run_id = j.run_id and f.fingerprint = j.fingerprint
    where j.run_id = ${runId}`;
  const tried = jobs.filter((j) => j.status !== 'queued');
  expect(jobs.length).toBeGreaterThanOrEqual(4);
  expect(tried).toHaveLength(2);
  expect(new Set(tried.map((j) => j.rule_id)).size).toBe(2);
  expect(tried.every((j) => j.impact === 'critical')).toBe(true);
  const [status] = await db.sql`select status from scan_runs where id = ${runId}`;
  expect(status).toEqual({ status: 'ready' });
}, 120_000);

it('FR-33: on a client-rendered page, the fix is made and verified on the page as rendered (D-091)', async () => {
  // The served page is an app shell: the unlabelled field exists only once its script has run.
  const shell =
    '<!doctype html><html lang="en"><head><title>Search</title></head><body><main id="root"></main>' +
    '<script>document.getElementById("root").innerHTML = \'<h1>Search</h1><input type="text" name="q">\'</script>' +
    '</body></html>';
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'queued', 'none', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  const page = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await page.route('**/*', (route) =>
    route.request().url() === URL_
      ? route.fulfill({ contentType: 'text/html', body: shell })
      : route.abort(),
  );
  await guardContext(page, () => Promise.resolve(['93.184.215.14']));
  const blobs = new InMemoryBlobStore();
  await scanRun({ sql: db.sql, context: page, blobs }, { orgId: ORG, runId, urls: [URL_] });
  await page.close();
  const [stored] = await db.sql<{ rendered_html: string }[]>`
    select rendered_html from pages where run_id = ${runId}`;
  const rendered = stored?.rendered_html ?? '';
  const llm = new FakeLlm([
    toolUse([
      'submit_proposal',
      {
        kind: 'patch',
        title: 'Name the search field',
        rationale: 'The heading says what the field is for.',
        confidence: 0.9,
        ops: [
          { op: 'set_attr', at: rendered.indexOf('<input'), name: 'aria-label', value: 'Search' },
        ],
      },
    ]),
  ]);

  await previewFixes({ sql: db.sql, browser, llm, clock, ids, blobs }, { orgId: ORG, runId });

  const input = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, runId));
  expect(input.previews).toEqual([
    expect.objectContaining({
      ruleId: 'label',
      before: expect.stringContaining('<input type="text" name="q"') as unknown,
      after: expect.stringContaining('<input type="text" name="q" aria-label="Search"') as unknown,
      verified: true,
    }),
  ]);
}, 120_000);

it('FR-33: a fix on the rendered copy shows the element’s start tag as it is and as it will be', async () => {
  // The served page is an app shell: the unlabelled field exists only once its script has run.
  const shell =
    '<!doctype html><html lang="en"><head><title>Search</title></head><body><main id="root"></main>' +
    '<script>document.getElementById("root").innerHTML = \'<h1>Search</h1><input type="text" name="q">\'</script>' +
    '</body></html>';
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'queued', 'none', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  const page = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await page.route('**/*', (route) =>
    route.request().url() === URL_
      ? route.fulfill({ contentType: 'text/html', body: shell })
      : route.abort(),
  );
  await guardContext(page, () => Promise.resolve(['93.184.215.14']));
  const blobs = new InMemoryBlobStore();
  await scanRun({ sql: db.sql, context: page, blobs }, { orgId: ORG, runId, urls: [URL_] });
  await page.close();
  const [stored] = await db.sql<{ rendered_html: string }[]>`
    select rendered_html from pages where run_id = ${runId}`;
  const rendered = stored?.rendered_html ?? '';
  const llm = new FakeLlm([
    toolUse([
      'submit_proposal',
      {
        kind: 'patch',
        title: 'Name the search field',
        rationale: 'The heading says what the field is for.',
        confidence: 0.9,
        ops: [
          { op: 'set_attr', at: rendered.indexOf('<input'), name: 'aria-label', value: 'Search' },
        ],
      },
    ]),
  ]);

  await previewFixes({ sql: db.sql, browser, llm, clock, ids, blobs }, { orgId: ORG, runId });

  const input = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, runId));
  expect(input.previews).toEqual([
    expect.objectContaining({
      before: '<input type="text" name="q">',
      after: '<input type="text" name="q" aria-label="Search">',
    }),
  ]);
}, 120_000);

it('FR-35: when the AI service fails, the run still ends and each job keeps the reason', async () => {
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'queued', 'none', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  const blobs = new InMemoryBlobStore();
  await scanRun({ sql: db.sql, context, blobs }, { orgId: ORG, runId, urls: [URL_] });

  await previewFixes(
    { sql: db.sql, browser, llm: noModel, clock, ids, blobs },
    { orgId: ORG, runId },
  );

  const jobs = await db.sql`select status, error_code from fix_jobs where run_id = ${runId}`;
  expect(jobs).toEqual([{ status: 'failed', error_code: 'MODEL_KEY_MISSING' }]);
  const input = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, runId));
  expect(input.unwritten).toEqual(['image-alt']);
  const [status] = await db.sql`select status from scan_runs where id = ${runId}`;
  expect(status).toEqual({ status: 'ready' });
}, 120_000);

it.each([
  [
    'a question',
    {
      kind: 'needs_input',
      title: 'Ask',
      rationale: 'The photo is unclear.',
      confidence: 0.4,
      question: { text: 'Who is in this photo?', options: ['Skip'] },
    },
    { reason: 'question', note: 'Who is in this photo?' },
  ],
  [
    'a refusal',
    {
      kind: 'decline',
      title: 'Leave it',
      rationale: 'It may be a trap for bots.',
      confidence: 0.8,
    },
    { reason: 'declined', note: 'It may be a trap for bots.' },
  ],
])(
  'FR-29: when the agent ends with %s, the report input says so (D-098)',
  async (_n, draft, why) => {
    const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'queued', 'none', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
    const runId = run?.id ?? '';
    const blobs = new InMemoryBlobStore();
    await scanRun({ sql: db.sql, context, blobs }, { orgId: ORG, runId, urls: [URL_] });
    const llm = new FakeLlm([toolUse(['get_image', {}]), toolUse(['submit_proposal', draft])]);

    await previewFixes({ sql: db.sql, browser, llm, clock, ids, blobs }, { orgId: ORG, runId });

    const input = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, runId));
    expect(input.previews).toEqual([]);
    expect(input.left).toEqual([expect.objectContaining({ ruleId: 'image-alt', ...why })]);
  },
  120_000,
);

it('FR-29: every way a job can end without a fix has its own reason; a fix or an outage has none', () => {
  const spent = { steps: 1, usage: { inputTokens: 0, outputTokens: 0, costMicros: 0 }, trace: [] };
  expect(leftOf({ kind: 'unmapped', reason: 'UNMAPPED_LOCAL_MISMATCH' })).toEqual({
    reason: 'unmapped',
  });
  const ended = (fixer: object) =>
    leftOf({ kind: 'no_proposal', fixer: { ...spent, ...fixer } } as unknown as FixJobResult);
  expect(ended({ kind: 'blocked', reasons: ['VALUE_UNSAFE'] })).toEqual({ reason: 'blocked' });
  expect(ended({ kind: 'failed', reason: 'MAX_STEPS' })).toEqual({ reason: 'unsettled' });
  expect(ended({ kind: 'failed', reason: 'LLM_ERROR', code: 'MODEL_ERROR' })).toBeUndefined();
  expect(
    leftOf({ kind: 'proposal', proposal: { kind: 'patch' } } as unknown as FixJobResult),
  ).toBeUndefined();
});

it('FR-18: a waiting colour job is never given to the model', async () => {
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'queued', 'none', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  const blobs = new InMemoryBlobStore();
  await scanRun({ sql: db.sql, context, blobs }, { orgId: ORG, runId, urls: [URL_] });
  await db.sql`
    insert into fix_jobs (org_id, run_id, fingerprint, cause_key)
    values (${ORG}, ${runId}, 'https://studio.example/s.css#1:7',
      'https://studio.example/s.css#1:7')`;

  await previewFixes(
    { sql: db.sql, browser, llm: noModel, clock, ids, blobs },
    { orgId: ORG, runId },
  );

  const jobs = await db.sql`
    select status, cause_key is not null as colour from fix_jobs where run_id = ${runId}
    order by colour`;
  expect(jobs).toEqual([
    { status: 'failed', colour: false },
    { status: 'queued', colour: true },
  ]);
}, 120_000);
