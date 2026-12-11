// pnpm report:serve (D-045, D-055): serves /r/<token> (the shareable report) and, when bound to this
// computer only, /review/<token> (the reviewer page with Approve, Reject and Open pull request).
// Binds to 127.0.0.1 unless HOST says otherwise; put it behind HTTPS before sharing a link outside.
import { asApp, type Sql } from '@beacon/db';
import { GitHubProvider } from '@beacon/exporter';
import { FsBlobStore } from '@beacon/worker';
import postgres from 'postgres';
import { liveModel } from './operator.ts';
import { reviewActions } from './review-actions.ts';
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
  if (!token) throw new Error('set GITHUB_TOKEN to open or change pull requests');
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

// Made on the first answer, so the server starts without a model key.
let fixer: ReturnType<typeof liveModel> | undefined;
const actions = reviewActions({
  sql,
  clock,
  blobs,
  repoFor,
  model: () => (fixer ??= liveModel('Answers')).llm,
});

createReportServer({
  sql,
  blobs,
  clock,
  ...(reviewOn && operatorEmail
    ? {
        review: { operatorEmail, ...actions },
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
