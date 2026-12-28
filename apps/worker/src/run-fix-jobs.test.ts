// The fix step of a run (v1.0 §9.1 step 6, §9.2; FR-07, FR-08, NFR-03; D-039): claim each queued
// job, run the fix job on the stored page and the checkout, save its proposal and finish the job.
// One run end to end, scan to stored proposal. No real model: FakeLlm scripts every turn.
import { FakeLlm, toolUse } from '@beacon/agent/testing';
import { DomainError } from '@beacon/core';
import { InMemoryBlobStore } from '@beacon/core/testing';
import { ensureOperator } from '@beacon/db';
import { createTestDb, seedOrg, type TestDb } from '@beacon/db/testing';
import { IMAGES_DIR } from '@beacon/evals';
import { guardContext } from '@beacon/scanner';
import { readFileSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { editAndApprove } from './edit-approve.ts';
import { runFixJobs } from './run-fix-jobs.ts';
import { scanRun } from './scan-run.ts';

const ORG = '00000000-0000-4000-8000-0000000000a8';
const URL_ = 'https://studio.example/about';
const PAGE = readFileSync(new URL('../clean/about.html', IMAGES_DIR), 'utf8').replace(
  ' alt="Potter shaping a bowl on a wheel"',
  '',
);
const SITE = {
  files: {
    'about.html': PAGE,
    'img/studio.jpg': new Uint8Array(readFileSync(new URL('studio.jpg', IMAGES_DIR))),
  },
  commitSha: 'abc1234',
};
const IMG_AT = PAGE.indexOf('<img');

let next = 0;
const ids = { uuid: () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}` };
const clock = { now: () => new Date('2026-11-08T10:00:00.000Z') };

const patchTurn = toolUse([
  'submit_proposal',
  {
    kind: 'patch',
    title: 'Add alt text to the studio photo',
    rationale: 'The photo shows the work of the studio.',
    confidence: 0.9,
    ops: [{ op: 'set_attr', at: IMG_AT, name: 'alt', value: 'Potter shaping a bowl on a wheel' }],
  },
]);

let db: TestDb;
let seed: Record<string, string>;
let browser: Browser;
let context: BrowserContext;

beforeAll(async () => {
  db = await createTestDb('run_fix_jobs');
  seed = await seedOrg(db.sql, ORG);
  browser = await chromium.launch();
  context = await browser.newContext();
  await context.route('**/*', (route) =>
    route.request().url() === URL_
      ? route.fulfill({ contentType: 'text/html', body: PAGE })
      : route.abort(),
  );
  // studio.example stands in for a public site; the guard itself is tested in @beacon/scanner.
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
}, 60_000);

afterAll(async () => {
  await browser.close();
  await db.drop();
});

/** A new run of the about page, scanned and ready to fix. */
async function scannedRun(): Promise<string> {
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'queued', 'abc1234', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  await scanRun({ sql: db.sql, context }, { orgId: ORG, runId, urls: [URL_] });
  return runId;
}

const fixRun = (runId: string, llm: FakeLlm) =>
  runFixJobs({ sql: db.sql, browser, llm, clock, ids }, { orgId: ORG, runId, site: SITE });

it('FR-08: a scanned run ends with a pending proposal saved, its job done and the run ready', async () => {
  const runId = await scannedRun();

  await fixRun(runId, new FakeLlm([toolUse(['get_image', {}]), patchTurn]));

  const proposals = await db.sql`
    select p.kind, p.status, p.payload->'change'->>'diff' as diff, f.rule_id
    from proposals p join findings f on f.id = p.finding_id where p.run_id = ${runId}`;
  expect(proposals).toMatchObject([{ kind: 'patch', status: 'pending', rule_id: 'image-alt' }]);
  expect(proposals[0]?.['diff']).toContain('alt="Potter shaping a bowl on a wheel"');
  const jobs = await db.sql`select status, attempts from fix_jobs where run_id = ${runId}`;
  expect(jobs).toEqual([{ status: 'done', attempts: 1 }]);
  const [ops] = await db.sql`select edit_ops from proposals where run_id = ${runId}`;
  expect(ops?.['edit_ops']).toMatchObject([{ op: 'set_attr', name: 'alt' }]); // FR-24
  const [status] = await db.sql`select status from scan_runs where id = ${runId}`;
  expect(status).toEqual({ status: 'ready' });
}, 60_000);

it('NFR-03: a model error is retried once, and the retry saves the proposal', async () => {
  const runId = await scannedRun();

  await fixRun(
    runId,
    new FakeLlm([new Error('529 overloaded'), toolUse(['get_image', {}]), patchTurn]),
  );

  const proposals = await db.sql`select status from proposals where run_id = ${runId}`;
  expect(proposals).toEqual([{ status: 'pending' }]);
  const jobs = await db.sql`select status, attempts from fix_jobs where run_id = ${runId}`;
  expect(jobs).toEqual([{ status: 'done', attempts: 2 }]);
}, 60_000);

it('FR-10: with a blob store, a proposal keeps the crop of the fixed element and what a screen reader announces before and after', async () => {
  const runId = await scannedRun();
  const blobs = new InMemoryBlobStore();

  await runFixJobs(
    {
      sql: db.sql,
      browser,
      llm: new FakeLlm([toolUse(['get_image', {}]), patchTurn]),
      clock,
      ids,
      blobs,
    },
    { orgId: ORG, runId, site: SITE },
  );

  const [row] = await db.sql<
    { shot: string | null; announced_before: string; announced_after: string }[]
  >`
    select payload->'evidence'->>'after_screenshot' as shot, announced_before, announced_after
    from proposals where run_id = ${runId}`;
  expect(row).toMatchObject({
    announced_before: '- img',
    announced_after: '- img "Potter shaping a bowl on a wheel"',
  });
  expect(await blobs.get(row?.shot ?? '')).not.toBeNull();
}, 60_000);

describe('editAndApprove (FR-24)', () => {
  /** A run fixed to one pending proposal; returns its id and the operator who reviews it. */
  async function pendingFix(): Promise<{ id: string; reviewer: string }> {
    const runId = await scannedRun();
    await fixRun(runId, new FakeLlm([toolUse(['get_image', {}]), patchTurn]));
    const [p] = await db.sql<{ id: string }[]>`
      select id from proposals where run_id = ${runId} and status = 'pending'`;
    const reviewer = await ensureOperator(db.sql, { orgId: ORG, email: 'operator@beacon.test' });
    return { id: p?.id ?? '', reviewer };
  }
  const edit = (
    { id, reviewer }: { id: string; reviewer: string },
    value: string,
    files: Record<string, string | Uint8Array> = SITE.files,
  ) =>
    editAndApprove(
      { sql: db.sql, browser, checkout: () => Promise.resolve(files), clock, ids },
      {
        orgId: ORG,
        proposalId: id,
        userId: reviewer,
        key: `edit-${id}-${value}`,
        expectedVersion: 1,
        edits: [{ index: 0, value }],
      },
    );
  const statusOf = async (id: string) =>
    (await db.sql<{ status: string }[]>`select status from proposals where id = ${id}`)[0]?.status;

  it('FR-24: an edited value passes the guard, verifier and risk again and is approved as a revision', async () => {
    const fix = await pendingFix();

    const result = await edit(fix, 'A potter at the wheel');

    if (result.status !== 'approved') throw new Error(`expected approved, got ${result.status}`);
    const [revision] = await db.sql`
      select status, supersedes_id, payload->'change'->>'diff' as diff,
        payload->'verification'->>'violation_resolved' as resolved
      from proposals where id = ${result.revisionId}`;
    expect(revision).toMatchObject({ status: 'approved', supersedes_id: fix.id, resolved: 'true' });
    expect(revision?.['diff']).toContain('alt="A potter at the wheel"');
    expect(await statusOf(fix.id)).toBe('superseded');
  }, 60_000);

  it('FR-24: an edit the verifier rejects is not approved, and the fix stays pending', async () => {
    const fix = await pendingFix();

    const result = await edit(fix, ' '); // a space-only alt: axe still reports image-alt

    expect(result).toEqual({ status: 'failed_verification' });
    expect(await statusOf(fix.id)).toBe('pending');
  }, 60_000);

  it('FR-24: an edit the guard refuses returns its reasons, and the fix stays pending', async () => {
    const fix = await pendingFix();

    const result = await edit(fix, 'see https://evil.example'); // a URL is not alt text

    expect(result).toEqual({ status: 'blocked', reasons: ['VALUE_UNSAFE'] });
    expect(await statusOf(fix.id)).toBe('pending');
  }, 60_000);

  it('FR-24: an edit against a file that changed since the fix was made is STALE_PROPOSAL', async () => {
    const fix = await pendingFix();
    const changed = { ...SITE.files, 'about.html': PAGE.replace('<main>', '<main class="new">') };

    await expect(edit(fix, 'A potter at the wheel', changed)).rejects.toMatchObject({
      code: 'STALE_PROPOSAL',
    });
    expect(await statusOf(fix.id)).toBe('pending');
  }, 60_000);
});

it('FR-35: a fix job for the code keeps the reason the AI service failed', async () => {
  const runId = await scannedRun();
  const down = () => new DomainError('MODEL_UNAVAILABLE', 'overloaded');

  await fixRun(runId, new FakeLlm([down(), down()]));

  const jobs = await db.sql`select status, error_code from fix_jobs where run_id = ${runId}`;
  expect(jobs).toEqual([{ status: 'failed', error_code: 'MODEL_UNAVAILABLE' }]);
}, 60_000);
