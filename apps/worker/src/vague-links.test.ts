// Vague links from scan to report and pull request (FR-39, D-108), without the model.
import { FakeLlm } from '@beacon/agent/testing';
import { InMemoryBlobStore } from '@beacon/core/testing';
import {
  asApp,
  decideProposal,
  ensureOperator,
  loadReportInput,
  savePageReview,
  setAgentPaused,
} from '@beacon/db';
import { createTestDb, seedOrg, type TestDb } from '@beacon/db/testing';
import { FakeGitProvider } from '@beacon/exporter/testing';
import { guardContext } from '@beacon/scanner';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportRun } from './export-run.ts';
import { previewFixes } from './preview-fixes.ts';
import { runFixJobs } from './run-fix-jobs.ts';
import { scanRun } from './scan-run.ts';
import { undoFix } from './undo-fix.ts';

const ORG = '00000000-0000-4000-8000-0000000000d8';
const ORIGIN = 'https://studio.example';
const page = (title: string, body: string) =>
  `<!doctype html>\n<html lang="en"><head><title>${title} | Studio</title></head>\n<body><main><h1>${title}</h1>\n${body}\n</main></body></html>\n`;
type Files = Record<string, string>;
const SITE: Files = {
  'index.html': page(
    'Blog',
    `<article><h2>Glazing for beginners</h2><p>Start here.</p>\n<a href="/glazing.html">Read more</a></article>
<article><h2>Our news</h2><p>We won.</p>\n<a href="/prize.html">Read more</a></article>`,
  ),
  'glazing.html': page('Glazing for beginners', '<p>Dip it.</p>'),
};

let next = 0;
const ids = { uuid: () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}` };
const clock = { now: () => new Date('2026-12-29T10:00:00.000Z') };
let db: TestDb;
let seed: Record<string, string>;
let browser: Browser;
beforeAll(async () => {
  db = await createTestDb('vague_links');
  seed = await seedOrg(db.sql, ORG);
  await db.sql`update sites set base_url = ${`${ORIGIN}/`} where org_id = ${ORG}`;
  browser = await chromium.launch();
}, 60_000);
afterAll(async () => {
  await browser.close();
  await db.drop();
});

async function scan(live: Files) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route('**/*', (route) => {
    const path = new URL(route.request().url()).pathname.slice(1) || 'index.html';
    const body = live[path];
    return body === undefined
      ? route.abort()
      : route.fulfill({ contentType: 'text/html; charset=utf-8', body });
  });
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
  const [row] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'queued', 'abc1234', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = row?.id ?? '';
  const urls = Object.keys(live).map((f) => `${ORIGIN}/${f}`);
  await scanRun({ sql: db.sql, context }, { orgId: ORG, runId, urls });
  await context.close();
  return runId;
}
const deps = () => ({
  sql: db.sql,
  browser,
  llm: new FakeLlm([]),
  clock,
  ids,
  blobs: new InMemoryBlobStore(),
});
const input = (runId: string) => asApp(db.sql, ORG, (tx) => loadReportInput(tx, runId));

describe('vague links', { timeout: 120_000 }, () => {
  it('FR-39: from the address alone, suggests the one join the page proves, without the model', async () => {
    const runId = await scan(SITE);
    const d = deps();
    await previewFixes({ ...d, links: true }, { orgId: ORG, runId });

    const { previews } = await input(runId);
    expect(previews).toHaveLength(1);
    expect(previews[0]).toMatchObject({
      ruleId: 'vague-link',
      pageUrl: `${ORIGIN}/index.html`,
      verified: true,
      announcedBefore: expect.stringContaining('link "Read more"') as string,
      announcedAfter: expect.stringContaining('"Read more Glazing for beginners"') as string,
    });
    expect(previews[0]?.after).toContain('aria-labelledby=');
    expect(previews[0]?.rationale).toContain('This is advice, not a problem');
    expect(d.llm.calls).toHaveLength(0);
  });

  it('FR-39: it is off unless asked for', async () => {
    const runId = await scan(SITE);
    await previewFixes(deps(), { orgId: ORG, runId });
    expect((await input(runId)).previews).toEqual([]);
  });

  it('FR-39: it is advice, so it never joins the problems or their number', async () => {
    const runId = await scan(SITE);
    const before = (await input(runId)).issues;
    await previewFixes({ ...deps(), links: true }, { orgId: ORG, runId });
    const after = await input(runId);
    expect(after.previews).toHaveLength(1);
    expect(after.issues).toEqual(before);
  });

  it('FR-39: the AI review’s flag on the same link becomes one entry with the fix', async () => {
    const runId = await scan(SITE);
    const flag = (n: number) => ({
      candidate: 'link' as const,
      kind: 'vague_link' as const,
      selector: `html > body:nth-of-type(1) > main:nth-of-type(1) > article:nth-of-type(${String(n)}) > a:nth-of-type(1)`,
      text: 'Read more',
      reason: 'Vague.',
      suggestion: 'Read about it',
      crop: null,
    });
    await asApp(db.sql, ORG, (tx) =>
      savePageReview(tx, {
        orgId: ORG,
        runId,
        url: `${ORIGIN}/index.html`,
        flags: [flag(1), flag(2)],
        usage: { inputTokens: 0, outputTokens: 0, costMicros: 0 },
      }),
    );
    await previewFixes({ ...deps(), links: true }, { orgId: ORG, runId });
    const report = await input(runId);
    expect(report.previews).toHaveLength(1);
    expect(report.reviewFlags).toHaveLength(1); // "Our news" keeps its advice
  });

  it('FR-28/FR-39: a paused org gets nothing', async () => {
    const runId = await scan(SITE);
    await asApp(db.sql, ORG, (tx) => setAgentPaused(tx, { paused: true, at: clock.now() }));
    try {
      await previewFixes({ ...deps(), links: true }, { orgId: ORG, runId });
      expect((await input(runId)).previews).toEqual([]);
    } finally {
      await asApp(db.sql, ORG, (tx) => setAgentPaused(tx, { paused: false, at: clock.now() }));
    }
  });

  it('NFR-03/FR-39: running it again adds nothing', async () => {
    const runId = await scan(SITE);
    for (let i = 0; i < 2; i++)
      await previewFixes({ ...deps(), links: true }, { orgId: ORG, runId });
    expect((await input(runId)).previews).toHaveLength(1);
  });

  it('FR-39: a page stored without its HTML is skipped, and the run still finishes', async () => {
    const runId = await scan(SITE);
    await db.sql`insert into pages (org_id, run_id, url) values (${ORG}, ${runId}, ${`${ORIGIN}/x`})`;
    await previewFixes({ ...deps(), links: true }, { orgId: ORG, runId });
    expect((await input(runId)).previews).toHaveLength(1);
    const [run] = await db.sql<{ status: string }[]>`
      select status from scan_runs where id = ${runId}`;
    expect(run?.status).toBe('ready');
  });

  it('FR-39: from the code, one medium risk fix goes to a pull request and can be undone', async () => {
    const runId = await scan(SITE);
    await runFixJobs(
      { ...deps(), links: true },
      { orgId: ORG, runId, site: { files: SITE, commitSha: 'abc1234', url: `${ORIGIN}/` } },
    );
    const [p, ...rest] = await db.sql<{ id: string; status: string; risk_level: string }[]>`
      select id, status, risk_level from proposals where run_id = ${runId}`;
    expect(rest).toEqual([]);
    expect(p).toMatchObject({ status: 'pending', risk_level: 'medium' });
    // Two ids and their order are not something to type over.
    expect((await input(runId)).fixes[0]).not.toHaveProperty('edit');

    const userId = await ensureOperator(db.sql, { orgId: ORG, email: 'operator@beacon.test' });
    await asApp(db.sql, ORG, (tx) =>
      decideProposal(tx, {
        orgId: ORG,
        proposalId: p?.id ?? '',
        userId,
        input: { action: 'approve', key: 'k1', expectedVersion: 1 },
        at: clock.now().toISOString(),
      }),
    );
    const git = new FakeGitProvider(SITE);
    const done = await exportRun(
      { sql: db.sql, git, browser, checkout: () => Promise.resolve(SITE), clock },
      { orgId: ORG, runId },
    );
    expect(done.status).toBe('pr_open');
    const undone = await undoFix(
      { sql: db.sql, git, clock },
      { orgId: ORG, proposalId: p?.id ?? '', userId },
    );
    expect(undone.status).toBe('reverted_on_branch');
  });

  it('FR-39: code that differs from the live page gets no fix', async () => {
    const runId = await scan(SITE);
    const files = { ...SITE, 'index.html': (SITE['index.html'] ?? '').replace('Start here', 'Go') };
    await runFixJobs(
      { ...deps(), links: true },
      { orgId: ORG, runId, site: { files, commitSha: 'abc1234', url: `${ORIGIN}/` } },
    );
    expect(await db.sql`select 1 from proposals where run_id = ${runId}`).toHaveLength(0);
  });
});
