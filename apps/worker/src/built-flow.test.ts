// A Next.js site's fix all the way through (FR-14, FR-24, FR-47, D-115): scan, fix with a scripted model,
// approve, edit or answer, then a pull request on a fake GitHub that changes one line of a component.
import { FakeLlm, toolUse } from '@beacon/agent/testing';
import { asApp, decideProposal, ensureOperator } from '@beacon/db';
import { createTestDb, seedOrg, type TestDb } from '@beacon/db/testing';
import { FakeGitProvider } from '@beacon/exporter/testing';
import { guardContext } from '@beacon/scanner';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { answerQuestion } from './answer-question.ts';
import { editAndApprove } from './edit-approve.ts';
import { exportRun } from './export-run.ts';
import { runFixJobs } from './run-fix-jobs.ts';
import { scanRun } from './scan-run.ts';

const ORG = '00000000-0000-4000-8000-0000000000b7';
const URL_ = 'https://site.test/contact';
const FILE = 'app/contact/page.jsx';
const ROOT = join(import.meta.dirname, '../../../fixtures/next-site');
const CODE: Record<string, string> = Object.fromEntries(
  readdirSync(join(ROOT, 'code'), { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.\w+$/.test(f))
    .map((f) => [f, readFileSync(join(ROOT, 'code', f), 'utf8')]),
);
// Everything else on the page already has a name, so the run has this one problem.
const PAGE = readFileSync(join(ROOT, 'pages/contact.html'), 'utf8')
  .replace(/ data-loc="[^"]*"/g, '')
  .replace('<select ', '<select aria-label="Topic" ')
  .replace('<textarea ', '<textarea aria-label="Message" ');
CODE[FILE] = (CODE[FILE] ?? '')
  .replace('<select ', '<select aria-label="Topic" ')
  .replace('<textarea ', '<textarea aria-label="Message" ');
const AT = '2026-12-30T10:00:00.000Z';
let next = 0;
const ids = { uuid: () => `00000000-0000-4000-9000-${String(++next).padStart(12, '0')}` };
const clock = { now: () => new Date(AT) };

let db: TestDb;
let siteId: string;
let browser: Browser;
let context: BrowserContext;
let operator: string;
beforeAll(async () => {
  db = await createTestDb('built_flow');
  await seedOrg(db.sql, ORG);
  operator = await ensureOperator(db.sql, { orgId: ORG, email: 'operator@beacon.test' });
  const [site] = await db.sql<{ id: string }[]>`
    insert into sites (org_id, base_url) values (${ORG}, 'https://site.test/') returning id`;
  siteId = site?.id ?? '';
  browser = await chromium.launch();
  context = await browser.newContext();
  await context.route('**/*', (r) =>
    r.request().url() === URL_ ? r.fulfill({ contentType: 'text/html', body: PAGE }) : r.abort(),
  );
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
}, 60_000);
afterAll(async () => {
  await browser.close();
  await db.drop();
});

const SEND = PAGE.indexOf('<img src="/send');
const LOGO = PAGE.indexOf('<img src="/logo');
const alt = (value: string, at = SEND) =>
  toolUse([
    'submit_proposal',
    {
      kind: 'patch',
      title: 'Describe the picture',
      rationale: 'It has no text.',
      confidence: 0.9,
      ops: [{ op: 'set_attr', at, name: 'alt', value }],
    },
  ]);
const ask = toolUse([
  'submit_proposal',
  {
    kind: 'needs_input',
    title: 'Ask',
    rationale: 'Unclear.',
    confidence: 0.3,
    question: { text: 'What does this button do?', options: [] },
  },
]);

/** Scans and fixes; the model's turns are for the logo, then the send picture, then the language. */
async function run(turns: ReturnType<typeof toolUse>[]) {
  const git = new FakeGitProvider(CODE);
  const head = (await git.headSha('main')) ?? '';
  const [row] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${siteId}, 'queued', ${head}, 'a1', 'p1', 'm1', '{}', 'axe-4.14.0') returning id`;
  const runId = row?.id ?? '';
  await scanRun({ sql: db.sql, context }, { orgId: ORG, runId, urls: [URL_] });
  await db.sql`delete from fix_jobs where run_id = ${runId} and fingerprint not in (
    select fingerprint from findings where run_id = ${runId} and html_snippet like '%/send.svg%')`;
  const llm = new FakeLlm(turns);
  const site = { files: CODE, commitSha: head, url: 'https://site.test/' };
  await runFixJobs({ sql: db.sql, browser, llm, clock, ids }, { orgId: ORG, runId, site });
  const [p] = await db.sql<{ id: string; status: string }[]>`
    select id, status from proposals where run_id = ${runId}`;
  if (!p) throw new Error('no proposal');
  return { git, runId, p };
}
const deps = (files = CODE) => ({
  sql: db.sql,
  browser,
  clock,
  ids,
  checkout: () => Promise.resolve(files),
});
const approve = (id: string) =>
  asApp(db.sql, ORG, (tx) =>
    decideProposal(tx, {
      orgId: ORG,
      proposalId: id,
      userId: operator,
      input: { action: 'approve', key: `k-${id}`, expectedVersion: 1 },
      at: AT,
    }),
  );
const sent = (words: string) =>
  (CODE[FILE] ?? '').replace('src="/send.svg"', `src="/send.svg" alt="${words}"`);

it('FR-14: an approved fix becomes a pull request that changes one line of the component', async () => {
  expect(LOGO).toBeGreaterThan(0);
  const { git, runId, p } = await run([alt('Send')]);
  expect(p.status).toBe('pending');
  await approve(p.id);
  const result = await exportRun({ ...deps(), git }, { orgId: ORG, runId });
  if (result.status !== 'pr_open') throw new Error(JSON.stringify(result));
  expect(git.file(result.branch, FILE)).toBe(sent('Send'));
  expect(git.file('main', FILE)).toBe(CODE[FILE]);
  expect(git.prs[0]?.body).toContain('Tenji did not build or run the site. Check the preview');
}, 120_000);

it('FR-25: when the code no longer draws the element there, nothing is sent', async () => {
  const { git, runId, p } = await run([alt('Send')]);
  await approve(p.id);
  const moved = {
    ...CODE,
    'app/layout.jsx': (CODE['app/layout.jsx'] ?? '').replace('"page"', '"new"'),
  };
  const result = await exportRun({ ...deps(moved), git }, { orgId: ORG, runId });
  expect(result).toEqual({ status: 'verification_failed' });
  expect(git.prs).toEqual([]);
}, 120_000);

it("FR-24: a reviewer's own words go to the same line, after the same checks", async () => {
  const { git, runId, p } = await run([alt('Send')]);
  const edit = (value: string, key: string) =>
    editAndApprove(deps(), {
      orgId: ORG,
      proposalId: p.id,
      userId: operator,
      key,
      expectedVersion: 1,
      edits: [{ index: 0, value }],
    });
  expect(await edit('javascript:alert(1)', 'e1')).toEqual({
    status: 'blocked',
    reasons: ['VALUE_UNSAFE'],
  });
  expect(await edit('Send the message', 'e2')).toMatchObject({ status: 'approved' });
  const result = await exportRun({ ...deps(), git }, { orgId: ORG, runId });
  if (result.status !== 'pr_open') throw new Error(JSON.stringify(result));
  expect(git.file(result.branch, FILE)).toBe(sent('Send the message'));
}, 120_000);

it('FR-09: an answered question becomes a fix in the component', async () => {
  const { p } = await run([ask]);
  expect(p.status).toBe('awaiting_input');
  const llm = new FakeLlm([alt('Send the message')]);
  const result = await answerQuestion(
    { ...deps(), llm },
    {
      orgId: ORG,
      proposalId: p.id,
      userId: operator,
      key: 'a1',
      expectedVersion: 1,
      answer: 'It sends it.',
    },
  );
  expect(result).toMatchObject({ status: 'reproposed', next: 'pending' });
  const [row] = await db.sql<{ file: string }[]>`
    select payload->'target'->>'file' as file from proposals where id = ${result.status === 'reproposed' ? result.nextId : ''}`;
  expect(row?.file).toBe(FILE);
}, 120_000);
