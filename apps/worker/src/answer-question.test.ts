// Answering an agent question (addendum 1.3, D-064): the reviewer's answer goes back to the fixer,
// and what it proposes next supersedes the question. One run end to end; FakeLlm scripts every turn.
import { FakeLlm, toolUse } from '@beacon/agent/testing';
import { DomainError } from '@beacon/core';
import { asApp, ensureOperator, setAgentPaused } from '@beacon/db';
import { createTestDb, seedOrg, type TestDb } from '@beacon/db/testing';
import { IMAGES_DIR } from '@beacon/evals';
import { guardContext } from '@beacon/scanner';
import { readFileSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { answerQuestion } from './answer-question.ts';
import { runFixJobs } from './run-fix-jobs.ts';
import { scanRun } from './scan-run.ts';

const ORG = '00000000-0000-4000-8000-0000000000b9';
const SITE_URL = 'https://studio.example/';
const URL_ = `${SITE_URL}about.html`;
const PAGE = readFileSync(new URL('../clean/about.html', IMAGES_DIR), 'utf8').replace(
  ' alt="Potter shaping a bowl on a wheel"',
  '',
);
const FILES = {
  'about.html': PAGE,
  'img/studio.jpg': new Uint8Array(readFileSync(new URL('studio.jpg', IMAGES_DIR))),
};
const QUESTION = { text: 'What is the person in the photo doing?', options: ['Throwing a pot'] };
const ANSWER = 'Shaping a bowl on the wheel';

let next = 0;
const ids = { uuid: () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}` };
const clock = { now: () => new Date('2026-12-11T10:00:00.000Z') };

const askTurn = toolUse([
  'submit_proposal',
  {
    kind: 'needs_input',
    title: 'Ask what the studio photo shows',
    rationale: 'The photo could not be told apart from a decorative one.',
    confidence: 0.4,
    question: QUESTION,
  },
]);
const patchTurn = toolUse([
  'submit_proposal',
  {
    kind: 'patch',
    title: 'Add alt text to the studio photo',
    rationale: 'The reviewer said what the photo shows.',
    confidence: 0.9,
    ops: [
      { op: 'set_attr', at: PAGE.indexOf('<img'), name: 'alt', value: 'Potter shaping a bowl' },
    ],
  },
]);

let db: TestDb;
let seed: Record<string, string>;
let browser: Browser;
let context: BrowserContext;
let reviewer: string;

beforeAll(async () => {
  db = await createTestDb('answer_question');
  seed = await seedOrg(db.sql, ORG);
  await db.sql`update sites set base_url = ${SITE_URL} where id = ${seed['site'] ?? ''}`;
  reviewer = await ensureOperator(db.sql, { orgId: ORG, email: 'operator@beacon.test' });
  browser = await chromium.launch();
  context = await browser.newContext();
  await context.route('**/*', (route) =>
    route.request().url() === URL_
      ? route.fulfill({ contentType: 'text/html', body: PAGE })
      : route.abort(),
  );
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
}, 60_000);

afterAll(async () => {
  await browser.close();
  await db.drop();
});

/** A run whose one finding ended in a question from the agent; returns the question's id. */
async function question(): Promise<string> {
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'queued', 'abc1234', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  await scanRun({ sql: db.sql, context }, { orgId: ORG, runId, urls: [URL_] });
  await runFixJobs(
    { sql: db.sql, browser, llm: new FakeLlm([askTurn]), clock, ids },
    { orgId: ORG, runId, site: { files: FILES, commitSha: 'abc1234', url: SITE_URL } },
  );
  const [p] = await db.sql<{ id: string }[]>`
    select id from proposals where run_id = ${runId} and status = 'awaiting_input'`;
  if (!p) throw new Error('the run did not end in a question');
  return p.id;
}
const answer = (id: string, llm: FakeLlm, files: Record<string, string | Uint8Array> = FILES) =>
  answerQuestion(
    { sql: db.sql, browser, llm, checkout: () => Promise.resolve(files), clock, ids },
    {
      orgId: ORG,
      proposalId: id,
      userId: reviewer,
      key: 'answer-v1',
      expectedVersion: 1,
      answer: ANSWER,
    },
  );
const statusOf = async (id: string) =>
  (await db.sql<{ status: string }[]>`select status from proposals where id = ${id}`)[0]?.status;

it('FR-09: an answer runs the fixer again with it, and the new fix waits for review in place of the question', async () => {
  const id = await question();
  const llm = new FakeLlm([toolUse(['get_image', {}]), patchTurn]);

  const result = await answer(id, llm);

  if (result.status !== 'reproposed') throw new Error(`expected reproposed, got ${result.status}`);
  expect(result.next).toBe('pending');
  const first = llm.calls[0]?.messages[0];
  expect(first?.role === 'user' ? first.content : '').toContain(ANSWER);
  const [fix] = await db.sql`
    select status, attempt, supersedes_id, payload->'change'->>'diff' as diff,
      payload->'verification'->>'violation_resolved' as resolved
    from proposals where id = ${result.nextId}`;
  expect(fix).toMatchObject({ status: 'pending', attempt: 2, supersedes_id: id, resolved: 'true' });
  expect(fix?.['diff']).toContain('alt="Potter shaping a bowl"');
  expect(await statusOf(id)).toBe('answered');
}, 60_000);

it('FR-13: a double-submitted answer returns the same fix without running the model again', async () => {
  const id = await question();
  const first = await answer(id, new FakeLlm([toolUse(['get_image', {}]), patchTurn]));
  const idle = new FakeLlm([]);

  const again = await answer(id, idle);

  expect(again).toEqual(first);
  expect(idle.calls).toHaveLength(0);
}, 60_000);

it('an answer that leads to no proposal leaves the question waiting, to be answered again', async () => {
  const id = await question();

  const result = await answer(id, new FakeLlm([new Error('529 overloaded')]));

  expect(result).toEqual({ status: 'no_proposal' });
  expect(await statusOf(id)).toBe('awaiting_input');
}, 60_000);

it('a question about a file that has changed since is stale, and the model is not run', async () => {
  const id = await question();
  const llm = new FakeLlm([]);

  const refused = answer(id, llm, { ...FILES, 'about.html': `${PAGE}<!-- edited -->` });

  await expect(refused).rejects.toSatisfy(
    (e) => e instanceof DomainError && e.code === 'STALE_PROPOSAL',
  );
  expect(llm.calls).toHaveLength(0);
  expect(await statusOf(id)).toBe('awaiting_input');
}, 60_000);

it('FR-28: while the organisation is paused an answer runs nothing and the question waits', async () => {
  const id = await question();
  const llm = new FakeLlm([]);
  await asApp(db.sql, ORG, (tx) => setAgentPaused(tx, { paused: true, at: clock.now() }));

  const result = await answer(id, llm);

  await asApp(db.sql, ORG, (tx) => setAgentPaused(tx, { paused: false, at: clock.now() }));
  expect(result).toEqual({ status: 'paused' });
  expect(llm.calls).toHaveLength(0);
  expect(await statusOf(id)).toBe('awaiting_input');
}, 60_000);
