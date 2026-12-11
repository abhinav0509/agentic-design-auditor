// pnpm report:serve (D-045, D-055): serves /r/<token> (the shareable report) and, when bound to this
// computer only, /review/<token> (the reviewer page with Approve, Reject and Open pull request).
// Binds to 127.0.0.1 unless HOST says otherwise; put it behind HTTPS before sharing a link outside.
import { DomainError } from '@beacon/core';
import { asApp, type Sql } from '@beacon/db';
import { checkout, GitHubProvider } from '@beacon/exporter';
import { answerQuestion, editAndApprove, exportRun, FsBlobStore, undoFix } from '@beacon/worker';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import postgres from 'postgres';
import { liveModel } from './operator.ts';
import { createReportServer } from './server.ts';

const dbUrl = process.env['BEACON_DATABASE_URL'];
if (!dbUrl) {
  console.error('set BEACON_DATABASE_URL');
  process.exit(2);
}
const sql: Sql = postgres(dbUrl, { onnotice: () => undefined });
const clock = { now: () => new Date() };
const blobs = new FsBlobStore(process.env['BEACON_BLOB_DIR'] ?? '.data/blobs');
const host = process.env['HOST'] ?? '127.0.0.1';
const port = Number(process.env['PORT'] ?? 4180);
// Until sign-in exists (FR-01), the reviewer page is the operator's, so it is never served off-box.
const reviewOn = ['127.0.0.1', 'localhost', '::1'].includes(host);
const operatorEmail = process.env['BEACON_OPERATOR_EMAIL'] ?? '';

/** The GitHub repo recorded for a run's site, with the operator's token. */
async function repoFor(link: { orgId: string; runId: string }) {
  const token = process.env['GITHUB_TOKEN'];
  if (!token) throw new Error('set GITHUB_TOKEN to change pull requests');
  const [conn] = await asApp(
    sql,
    link.orgId,
    (tx) =>
      tx<{ repo_full_name: string }[]>`
      select c.repo_full_name from site_connections c
      join scan_runs r on r.site_id = c.site_id where r.id = ${link.runId}`,
  );
  if (!conn) return null;
  const [owner = '', repo = ''] = conn.repo_full_name.split('/');
  return new GitHubProvider({ owner, repo, token });
}

/** Undo a fix in its pull request (FR-15, D-058). */
async function undoForLink(
  link: { orgId: string; runId: string },
  proposalId: string,
  userId: string,
) {
  const git = await repoFor(link);
  if (!git) return { status: 'not_applied' };
  return undoFix({ sql, git, clock }, { orgId: link.orgId, proposalId, userId });
}

/** One verified PR with the run's approved fixes, on the repo recorded for the run's site. */
async function exportForLink(link: { orgId: string; runId: string }) {
  const token = process.env['GITHUB_TOKEN'];
  if (!token) throw new Error('set GITHUB_TOKEN to open pull requests');
  const [conn] = await asApp(
    sql,
    link.orgId,
    (tx) =>
      tx<{ repo_full_name: string }[]>`
      select c.repo_full_name from site_connections c
      join scan_runs r on r.site_id = c.site_id where r.id = ${link.runId}`,
  );
  if (!conn) return { status: 'nothing_to_export' };
  const [owner = '', repo = ''] = conn.repo_full_name.split('/');
  const git = new GitHubProvider({ owner, repo, token });
  // The verifier serves the checkout from memory and aborts every other request: no proxy needed.
  const browser = await chromium.launch();
  try {
    return await exportRun(
      { sql, browser, git, checkout: (sha) => checkout(git, sha), clock },
      link,
    );
  } finally {
    await browser.close();
  }
}

/** Edit then approve (FR-24, D-061): the edited value re-runs the guard, verifier and risk. */
async function editForLink(
  link: { orgId: string; runId: string },
  edit: { proposalId: string; userId: string; value: string; expectedVersion: number; key: string },
) {
  const git = await repoFor(link);
  if (!git) throw new Error('no repository is recorded for this run');
  const browser = await chromium.launch();
  try {
    return await editAndApprove(
      {
        sql,
        browser,
        checkout: (sha) => checkout(git, sha),
        clock,
        ids: { uuid: randomUUID },
      },
      {
        orgId: link.orgId,
        proposalId: edit.proposalId,
        userId: edit.userId,
        key: edit.key,
        expectedVersion: edit.expectedVersion,
        // The page offers only fixes made of one set_attr op (D-061).
        edits: [{ index: 0, value: edit.value }],
      },
    );
  } catch (e) {
    if (e instanceof DomainError && e.code === 'STALE_PROPOSAL') return { status: 'stale' };
    throw e;
  } finally {
    await browser.close();
  }
}

// Made on the first answer, so the server starts without a model key.
let fixer: ReturnType<typeof liveModel> | undefined;

/** Answer an agent question (D-064): the fixer runs again with the answer, on the live model. */
async function answerForLink(
  link: { orgId: string; runId: string },
  a: { proposalId: string; userId: string; answer: string; expectedVersion: number; key: string },
) {
  const git = await repoFor(link);
  if (!git) throw new Error('no repository is recorded for this run');
  fixer ??= liveModel('Answers');
  const browser = await chromium.launch();
  try {
    return await answerQuestion(
      {
        sql,
        browser,
        llm: fixer.llm,
        checkout: (sha) => checkout(git, sha),
        clock,
        ids: { uuid: randomUUID },
        blobs,
      },
      { orgId: link.orgId, ...a },
    );
  } catch (e) {
    if (e instanceof DomainError && e.code === 'STALE_PROPOSAL') return { status: 'stale' };
    throw e;
  } finally {
    await browser.close();
  }
}

createReportServer({
  sql,
  blobs,
  clock,
  ...(reviewOn && operatorEmail
    ? {
        review: {
          operatorEmail,
          exportRun: exportForLink,
          undoFix: undoForLink,
          editFix: editForLink,
          answerQuestion: answerForLink,
        },
      }
    : {}),
}).listen(port, host, () => {
  console.log(`Reports on http://${host}:${String(port)}/r/<token>`);
  if (reviewOn && operatorEmail)
    console.log(`Reviewer pages on http://${host}:${String(port)}/review/<token>`);
  else
    console.log(
      'Reviewer pages are off (they need HOST on this computer and BEACON_OPERATOR_EMAIL).',
    );
});
