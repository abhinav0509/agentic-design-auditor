// Storing a run's scanned pages (v1.0 §9.1 steps 1-4 and 6, FR-05, NFR-03, D-038): the page as
// served and its visible text, its findings with their fingerprints, and one fix job per fingerprint,
// so a crashed run resumes from the database without scanning again.
import { blobRef, fingerprint, type DomainError, type RawFinding } from '@beacon/core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { loadFixJob, savePageScan } from './scans.ts';
import { asApp, createTestDb, seedOrg, type TestDb } from './test-db.ts';

const ORG = '00000000-0000-4000-8000-0000000000f1';
const URL_ = 'https://example.test/about';
const SERVED = '<html><body><img src="a.jpg"><input id="q"></body></html>';

let db: TestDb;
let seed: Record<string, string>;

beforeAll(async () => {
  db = await createTestDb('scans');
  seed = await seedOrg(db.sql, ORG);
});

afterAll(async () => {
  await db.drop();
});

const finding = (
  rule_id: string,
  target: string,
  html: string,
): RawFinding & { engine_rule: string } => ({
  page_url: URL_,
  rule_id,
  engine_rule: rule_id,
  impact: 'critical',
  target,
  html,
});

it('FR-05: a scanned page is stored as served with its findings and one job each, once', async () => {
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'scanning', 'abc', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  const findings = [
    finding('image-alt', 'img', '<img src="a.jpg">'),
    finding('label', '#q', '<input id="q">'),
  ];
  const save = () =>
    asApp(db.sql, ORG, (tx) =>
      savePageScan(tx, {
        orgId: ORG,
        runId,
        url: URL_,
        served: SERVED,
        text: 'About us',
        findings,
      }),
    );

  await save();
  await save(); // the scan step retried after a crash

  const pages = await db.sql`
    select url, served_html, visible_text from pages where run_id = ${runId}`;
  expect(pages).toEqual([{ url: URL_, served_html: SERVED, visible_text: 'About us' }]);
  const stored = await db.sql`
    select fingerprint, rule_id, selector, html_snippet from findings where run_id = ${runId}
    order by rule_id`;
  expect(stored).toEqual([
    {
      fingerprint: fingerprint(findings[0] as RawFinding),
      rule_id: 'image-alt',
      selector: 'img',
      html_snippet: '<img src="a.jpg">',
    },
    {
      fingerprint: fingerprint(findings[1] as RawFinding),
      rule_id: 'label',
      selector: '#q',
      html_snippet: '<input id="q">',
    },
  ]);
  const jobs = await db.sql`
    select fingerprint, status from fix_jobs where run_id = ${runId} order by fingerprint`;
  expect(jobs).toEqual(
    findings
      .map((f) => ({ fingerprint: fingerprint(f), status: 'queued' }))
      .sort((a, b) => (a.fingerprint < b.fingerprint ? -1 : 1)),
  );
});

it('FR-05: the same finding on two pages is stored for each page and fixed by one job', async () => {
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'scanning', 'abc', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  // A template-driven site: the same header logo on every page (v1.0 §9.1 step 4).
  const logo = (url: string): RawFinding & { engine_rule: string } => ({
    ...finding('image-alt', 'header > img', '<img src="logo.png">'),
    page_url: url,
  });
  for (const url of ['https://example.test/', 'https://example.test/contact'])
    await asApp(db.sql, ORG, (tx) =>
      savePageScan(tx, { orgId: ORG, runId, url, served: SERVED, text: '', findings: [logo(url)] }),
    );

  const [counts] = await db.sql<{ findings: number; jobs: number }[]>`
    select (select count(*)::int from findings where run_id = ${runId}) as findings,
           (select count(*)::int from fix_jobs where run_id = ${runId}) as jobs`;
  expect(counts).toEqual({ findings: 2, jobs: 1 });
});

it('FR-29: issues outside the fixable rules are stored for the report, once, without a fix job', async () => {
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'scanning', 'abc', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  const link = {
    page_url: URL_,
    engine_rule: 'link-name',
    impact: 'serious',
    target: 'a',
    html: '<a href="/x"></a>',
    help: 'Links must have discernible text',
    tags: ['wcag2a', 'wcag244'],
  };
  const save = () =>
    asApp(db.sql, ORG, (tx) =>
      savePageScan(tx, {
        orgId: ORG,
        runId,
        url: URL_,
        served: SERVED,
        text: '',
        findings: [finding('image-alt', 'img', '<img src="a.jpg">')],
        reported: [link],
      }),
    );

  await save();
  await save(); // the scan step retried after a crash

  const stored = await db.sql`
    select rule_id, engine_rule, actionable, impact, selector, html_snippet, help, tags
    from findings where run_id = ${runId} order by rule_id`;
  expect(stored).toEqual([
    {
      rule_id: 'image-alt',
      engine_rule: 'image-alt',
      actionable: true,
      impact: 'critical',
      selector: 'img',
      html_snippet: '<img src="a.jpg">',
      help: null,
      tags: [],
    },
    {
      rule_id: 'link-name',
      engine_rule: 'link-name',
      actionable: false,
      impact: 'serious',
      selector: 'a',
      html_snippet: '<a href="/x"></a>',
      help: 'Links must have discernible text',
      tags: ['wcag2a', 'wcag244'],
    },
  ]);
  const [jobs] = await db.sql<{ n: number }[]>`
    select count(*)::int as n from fix_jobs where run_id = ${runId}`;
  expect(jobs?.n).toBe(1);
});

it('FR-29: each finding and reported issue keeps the ref of its element crop as evidence', async () => {
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'scanning', 'abc', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  const imgCrop = blobRef(new Uint8Array([1]), 'image/png');
  const linkCrop = blobRef(new Uint8Array([2]), 'image/png');

  await asApp(db.sql, ORG, (tx) =>
    savePageScan(tx, {
      orgId: ORG,
      runId,
      url: URL_,
      served: SERVED,
      text: '',
      findings: [
        finding('image-alt', 'img', '<img src="a.jpg">'),
        finding('label', '#q', '<input id="q">'),
      ],
      reported: [
        {
          page_url: URL_,
          engine_rule: 'link-name',
          impact: 'serious',
          target: 'a',
          html: '<a href="/x"></a>',
          help: 'Links must have discernible text',
          tags: [],
        },
      ],
      crops: { img: imgCrop, a: linkCrop },
    }),
  );

  const stored = await db.sql`
    select rule_id, evidence from findings where run_id = ${runId} order by rule_id`;
  expect(stored).toEqual([
    { rule_id: 'image-alt', evidence: { crop: imgCrop } },
    { rule_id: 'label', evidence: {} },
    { rule_id: 'link-name', evidence: { crop: linkCrop } },
  ]);
});

it('FR-29: refuses a crop ref that is not a blob ref', async () => {
  const error: unknown = await asApp(db.sql, ORG, (tx) =>
    savePageScan(tx, {
      orgId: ORG,
      runId: '00000000-0000-4000-8000-000000000000',
      url: URL_,
      served: SERVED,
      text: '',
      findings: [],
      crops: { img: 'file:///etc/passwd' },
    }),
  ).catch((e: unknown) => e);

  expect((error as DomainError).code).toBe('INVALID_BLOB_REF');
});

it('FR-33: stores the page as rendered, and a fix job loads it with the page (D-091)', async () => {
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'scanning', 'abc', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  const rendered = '<!DOCTYPE html>\n<html\n><body\n><img\n src="a.jpg"\n></body></html>';
  const found = finding('image-alt', 'img', '<img src="a.jpg">');

  await asApp(db.sql, ORG, (tx) =>
    savePageScan(tx, {
      orgId: ORG,
      runId,
      url: URL_,
      served: '<div id="root"></div>',
      rendered,
      text: '',
      findings: [found],
    }),
  );

  const job = await asApp(db.sql, ORG, (tx) =>
    loadFixJob(tx, { runId, fingerprint: fingerprint(found) }),
  );
  expect(job.page).toEqual({ url: URL_, served: '<div id="root"></div>', rendered, text: '' });
});
