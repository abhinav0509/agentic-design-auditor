// The colour job (FR-18, D-099): one style sheet line, every faint text it colours, no model call.
// From a real scan to the saved proposal.
import { FakeLlm } from '@beacon/agent/testing';
import { InMemoryBlobStore } from '@beacon/core/testing';
import { asApp, decideProposal, ensureOperator, loadReportInput } from '@beacon/db';
import { createTestDb, seedOrg, type TestDb } from '@beacon/db/testing';
import { FakeGitProvider } from '@beacon/exporter/testing';
import { guardContext } from '@beacon/scanner';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { editAndApprove } from './edit-approve.ts';
import { exportRun } from './export-run.ts';
import { runFixJobs } from './run-fix-jobs.ts';
import { scanRun } from './scan-run.ts';
import { undoFix } from './undo-fix.ts';

const ORG = '00000000-0000-4000-8000-0000000000c9';
const ORIGIN = 'https://shop.example';
const page = (body: string) =>
  `<!doctype html><html lang="en"><head><title>Shop</title><link rel="stylesheet" href="/style.css"></head><body><main><h1>Shop</h1>${body}</main></body></html>`;
const CSS = `:root{--clay:#a8643a}
body{background:#f6f1e8;color:#2b2622}
.price{color:var(--clay)}
`;
type Files = Record<string, string>;
const SITE: Files = {
  'shop.html': page('<p class="price">£24</p><p class="price">£28</p>'),
  'mug.html': page('<p class="price">£18</p>'),
  'about.html': page('<p>One kiln.</p>'),
  'style.css': CSS,
};

let next = 0;
const ids = { uuid: () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}` };
const clock = { now: () => new Date('2026-12-28T10:00:00.000Z') };
let db: TestDb;
let seed: Record<string, string>;
let browser: Browser;

beforeAll(async () => {
  db = await createTestDb('colour_job');
  seed = await seedOrg(db.sql, ORG);
  await db.sql`update sites set base_url = ${`${ORIGIN}/`} where org_id = ${ORG}`;
  browser = await chromium.launch();
}, 60_000);
afterAll(async () => {
  await browser.close();
  await db.drop();
});

/** Scans `live`, then runs the fix step on `repo`. */
async function run({
  live = SITE,
  repo = live,
  causes = true,
}: { live?: Files; repo?: Files; causes?: boolean } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route('**/*', (route) => {
    const path = new URL(route.request().url()).pathname.slice(1);
    const body = live[path];
    return body === undefined
      ? route.abort()
      : route.fulfill({
          contentType: `text/${path.endsWith('.css') ? 'css' : 'html'}; charset=utf-8`,
          body,
        });
  });
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
  const [row] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'queued', 'abc1234', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = row?.id ?? '';
  const urls = Object.keys(live)
    .filter((f) => f.endsWith('.html'))
    .map((f) => `${ORIGIN}/${f}`);
  await scanRun({ sql: db.sql, context, causes }, { orgId: ORG, runId, urls });
  await context.close();

  const llm = new FakeLlm([]);
  const blobs = new InMemoryBlobStore();
  await runFixJobs(
    { sql: db.sql, browser, llm, clock, ids, blobs },
    { orgId: ORG, runId, site: { files: repo, commitSha: 'abc1234', url: `${ORIGIN}/` } },
  );
  const proposals = await db.sql<
    { status: string; risk_level: string; payload: Record<string, unknown>; rationale: string }[]
  >`
    select status, risk_level, payload, payload->>'rationale' as rationale from proposals
    where run_id = ${runId}`;
  const jobs = await db.sql<{ status: string }[]>`
    select status from fix_jobs where run_id = ${runId}`;
  const [status] = await db.sql<{ status: string }[]>`
    select status from scan_runs where id = ${runId}`;
  return { proposals, jobs, llm, blobs, status: status?.status, runId };
}

describe('colour job', { timeout: 120_000 }, () => {
  it('FR-18: three faint texts on two pages become one checked, high risk proposal, without the model', async () => {
    const { proposals, jobs, llm, blobs, status } = await run();

    expect(proposals).toHaveLength(1);
    const [p] = proposals;
    expect(p).toMatchObject({
      status: 'pending',
      risk_level: 'high',
      payload: {
        rule: { id: 'color-contrast' },
        target: { file: 'style.css' },
        risk: { reasons: ['colour_change'] },
        verification: { violation_resolved: true, new_violations: 0 },
      },
    });
    const diff = (p?.payload['change'] as { diff: string }).diff;
    expect(diff).toMatch(/^-\.price\{color:var\(--clay\)\}$/m);
    expect(diff).toMatch(/^\+\.price\{color:#[0-9a-f]{6}\}$/m);
    expect(diff).not.toMatch(/^[+-].*--clay:/m); // the brand colour itself never changes
    expect(llm.calls).toHaveLength(0);
    expect(jobs).toEqual([{ status: 'done' }]);
    expect(status).toBe('ready');

    const shots = p?.payload['evidence'] as Record<string, string>;
    const [before, after] = await Promise.all(
      ['before_screenshot', 'after_screenshot'].map((k) => blobs.get(shots[k] ?? '')),
    );
    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
    expect(after).not.toEqual(before);
  });

  it('FR-18: says what it measured, how far the change reaches and what it did not check', async () => {
    const { proposals } = await run();
    const words = proposals[0]?.rationale ?? '';
    expect(words).toContain('#a8643a on #f6f1e8 has a contrast of 4.1 to 1. It needs 4.5 to 1.');
    expect(words).toContain('3 texts on 2 pages');
    expect(words).toContain('No other text on the scanned pages changes colour.');
    expect(words).toContain('Hover, focus and dark theme colours were not checked.');
  });

  it('FR-18: warns when the line also recolours text that was fine', async () => {
    const live = {
      ...SITE,
      'about.html': page('<p class="price" style="font-size:40px">Big</p>'),
    };
    const { proposals } = await run({ live });
    expect(proposals[0]?.rationale).toContain('It also changes 1 other text that was fine.');
  });

  it.each<[string, Parameters<typeof run>[0]]>([
    [
      'the style sheet is not in the site’s code',
      {
        repo: {
          'shop.html': SITE['shop.html'] ?? '',
          'mug.html': SITE['mug.html'] ?? '',
          'about.html': SITE['about.html'] ?? '',
        },
      },
    ],
    [
      'a scanned page is not in the site’s code',
      {
        repo: {
          'shop.html': SITE['shop.html'] ?? '',
          'mug.html': SITE['mug.html'] ?? '',
          'style.css': CSS,
        },
      },
    ],
    [
      'the code differs from the live style sheet',
      { repo: { ...SITE, 'style.css': `/* new */${CSS.replaceAll('\n', '')}` } },
    ],
    [
      'no shade can be read on both backgrounds',
      {
        live: {
          ...SITE,
          'mug.html': page('<div style="background:#5c4a3e"><p class="price">£18</p></div>'),
        },
      },
    ],
    [
      'the line gives different texts different colours',
      {
        live: {
          ...SITE,
          'mug.html': page('<div style="--clay:#b0703f"><p class="price">£18</p></div>'),
        },
      },
    ],
  ])('FR-18: makes no proposal when %s', async (_name, input) => {
    const { proposals, jobs, status } = await run(input);
    expect(proposals).toEqual([]);
    expect(jobs).toEqual([{ status: 'done' }]);
    expect(status).toBe('ready');
  });

  it('FR-18: with the scan’s `causes` off, nothing changes', async () => {
    const { proposals, jobs } = await run({ causes: false });
    expect(proposals).toEqual([]);
    expect(jobs).toEqual([]);
  });
});

describe('a reviewer decides on a colour', { timeout: 120_000 }, () => {
  const AT = clock.now().toISOString();
  const pending = async () => {
    const made = await run();
    const userId = await ensureOperator(db.sql, { orgId: ORG, email: 'operator@beacon.test' });
    const [p] = await db.sql<{ id: string }[]>`
      select id from proposals where run_id = ${made.runId}`;
    const id = p?.id ?? '';
    const statusOf = async (of = id) =>
      (await db.sql<{ status: string }[]>`select status from proposals where id = ${of}`)[0]
        ?.status;
    const edit = (value: string) =>
      editAndApprove(
        {
          sql: db.sql,
          browser,
          checkout: () => Promise.resolve(SITE),
          clock,
          ids,
          blobs: made.blobs,
        },
        {
          orgId: ORG,
          proposalId: id,
          userId,
          key: 'e1',
          expectedVersion: 1,
          edits: [{ index: 0, value }],
        },
      );
    const approve = () =>
      asApp(db.sql, ORG, (tx) =>
        decideProposal(tx, {
          orgId: ORG,
          proposalId: id,
          userId,
          input: { action: 'approve', key: 'k1', expectedVersion: 1 },
          at: AT,
        }),
      );
    const send = (files: Files = SITE) => {
      const git = new FakeGitProvider(files);
      const deps = { sql: db.sql, browser, git, checkout: () => Promise.resolve(files), clock };
      return exportRun(deps, { orgId: ORG, runId: made.runId }).then((result) => ({ git, result }));
    };
    return { ...made, id, userId, statusOf, edit, approve, send };
  };

  it('FR-18: an approved colour becomes a pull request, and undo takes it out again', async () => {
    const { id, userId, approve, send, statusOf } = await pending();
    await approve();
    const { git, result } = await send();

    if (result.status !== 'pr_open') throw new Error(result.status);
    const changed = git.file(result.branch, 'style.css') ?? '';
    expect(changed).toMatch(/^\.price\{color:#[0-9a-f]{6}\}$/m);
    expect(changed.replace(/(\.price\{color:)#[0-9a-f]{6}/, '$1var(--clay)')).toBe(CSS);
    expect(git.file('main', 'style.css')).toBe(CSS);
    expect(await statusOf()).toBe('applied');

    const undone = await undoFix(
      { sql: db.sql, git, clock },
      { orgId: ORG, proposalId: id, userId },
    );
    expect(undone.status).toBe('reverted_on_branch');
    expect(git.file(result.branch, 'style.css')).toBe(CSS);
  });

  it('FR-18: no pull request opens when the site changed and the colour is no longer readable', async () => {
    const { approve, send } = await pending();
    await approve();
    const { git, result } = await send({
      ...SITE,
      'mug.html': page('<div style="background:#5c4a3e"><p class="price">£18</p></div>'),
    });
    expect(result).toEqual({ status: 'verification_failed' });
    expect(git.prs).toEqual([]);
  });

  it('FR-24: a reviewer’s own colour goes through the same checks, then replaces the suggestion', async () => {
    const { edit, statusOf, send, blobs } = await pending();
    const r = await edit('#7A3E1D');

    if (r.status !== 'approved') throw new Error(r.status);
    expect(await statusOf()).toBe('superseded');
    const [next] = await db.sql<
      { status: string; risk_level: string; rationale: string; shot: string }[]
    >`
      select status, risk_level, payload->>'rationale' as rationale,
        payload->'evidence'->>'after_screenshot' as shot
      from proposals where id = ${r.revisionId}`;
    expect(next).toMatchObject({ status: 'approved', risk_level: 'high' });
    expect(next?.rationale).toContain('A reviewer chose #7a3e1d.');
    expect(next?.rationale).not.toContain('shade of the same colour');
    expect(await blobs.get(next?.shot ?? '')).not.toBeNull();

    const { git, result } = await send();
    if (result.status !== 'pr_open') throw new Error(result.status);
    expect(git.file(result.branch, 'style.css')).toBe(
      CSS.replace('color:var(--clay)', 'color:#7a3e1d'),
    );
  });

  it.each([
    ['too faint', '#c08a66', 'failed_verification'],
    ['not a colour code', 'red;} body{display:none', 'not_a_colour'],
    ['a colour name', 'maroon', 'not_a_colour'],
  ])(
    'FR-24: a colour that is %s is not approved, and the suggestion stays',
    async (_n, value, status) => {
      const { edit, statusOf } = await pending();
      expect(await edit(value)).toMatchObject({ status });
      expect(await statusOf()).toBe('pending');
    },
  );

  it.each<[string, Parameters<typeof run>[0], string]>([
    [
      'the page is not in the code',
      {
        repo: {
          'shop.html': SITE['shop.html'] ?? '',
          'mug.html': SITE['mug.html'] ?? '',
          'style.css': CSS,
        },
      },
      'A scanned page is not in the site’s code, so the change could not be checked there.',
    ],
    [
      'no shade works',
      {
        live: {
          ...SITE,
          'mug.html': page('<div style="background:#5c4a3e"><p class="price">£18</p></div>'),
        },
      },
      'No shade of this colour can be read on every background it sits on.',
    ],
  ])('FR-29: the report says why there is no colour fix when %s', async (_n, input, note) => {
    const { runId } = await run(input);
    const { left } = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, runId));
    expect(left).toEqual([
      expect.objectContaining({ ruleId: 'color-contrast', reason: 'declined', note }),
    ]);
  });
});
