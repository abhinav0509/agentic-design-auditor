// pnpm app (M2, D-069): the hosted app on this computer or a server. Sign-in, your sites and the
// ownership check; share links and reviewer pages come from the same server.
// Needs DATABASE_URL, GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET and GITHUB_APP_SLUG; see
// .env.example. APP_BASE_URL is the public address (default http://localhost:3000).
import { noModel } from '@beacon/agent';
import {
  asApp,
  dueForCheck,
  failInterruptedRuns,
  migrate,
  siteConnection,
  type SiteConnection,
  type Sql,
} from '@beacon/db';
import { checkout, GitHubProvider, installationRepos, installationToken } from '@beacon/exporter';
import {
  chromiumLaunchOptions,
  discoverPages,
  guardContext,
  systemResolver,
  verifyOwnership,
} from '@beacon/scanner';
import { createAppServer } from '@beacon/web';
import { FsBlobStore, meteredLlm } from '@beacon/worker';
import { randomBytes, randomUUID } from 'node:crypto';
import { promises as dns } from 'node:dns';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import postgres from 'postgres';
import { liveModel, reviewerBehindGate, startProxy } from './operator.ts';
import { reviewActions } from './review-actions.ts';
import { runReport } from './run.ts';

const env = (name: string): string => {
  const value = process.env[name];
  if (!value) {
    console.error(`set ${name} (see .env.example)`);
    process.exit(2);
  }
  return value;
};

// Read every setting before touching the database, so a half-configured start changes nothing.
const dbUrl = process.env['DATABASE_URL'] ?? env('BEACON_DATABASE_URL');
const github = {
  clientId: env('GITHUB_APP_CLIENT_ID'),
  clientSecret: env('GITHUB_APP_CLIENT_SECRET'),
  appSlug: env('GITHUB_APP_SLUG'),
};
// The app's private key signs requests for repository access. Without it people can sign in and
// scan, but not pick a repository.
const appId = process.env['GITHUB_APP_ID'];
const keyPath = process.env['GITHUB_APP_PRIVATE_KEY_PATH'];
// A host's secrets are environment variables (Fly), so the key itself may come in place of a path.
const privateKey = !appId
  ? null
  : (process.env['GITHUB_APP_PRIVATE_KEY'] ?? (keyPath ? readFileSync(keyPath, 'utf8') : null));
const port = Number(process.env['PORT'] ?? 3000);
// Per organisation over a rolling day (D-071). The defaults suit the first invited users.
const limits = {
  scansPerDay: Number(process.env['BEACON_ORG_SCANS_PER_DAY'] ?? 20),
  spendMicrosPerDay: Math.round(Number(process.env['BEACON_ORG_SPEND_USD_PER_DAY'] ?? 5) * 1e6),
};
if (!Object.values(limits).every((n) => Number.isFinite(n) && n >= 0)) {
  console.error('BEACON_ORG_SCANS_PER_DAY and BEACON_ORG_SPEND_USD_PER_DAY must be numbers');
  process.exit(2);
}
// The public demo (D-078): one of the owner's proven sites, which anyone may watch being scanned.
const demoOrg = process.env['BEACON_DEMO_ORG_ID'];
const demoSite = process.env['BEACON_DEMO_SITE_ID'];
const demo = demoOrg && demoSite ? { orgId: demoOrg, siteId: demoSite } : undefined;
// Free checks from a URL (FR-32, D-090) all run in this organisation, under its daily limits.
const checkOrg = process.env['BEACON_CHECK_ORG_ID'];
const baseUrl = (process.env['APP_BASE_URL'] ?? `http://localhost:${String(port)}`).replace(
  /\/$/,
  '',
);
const sql: Sql = postgres(dbUrl, { onnotice: () => undefined });
await migrate(sql);
if (checkOrg)
  await sql`insert into organizations (id, name) values (${checkOrg}, 'Free checks')
    on conflict (id) do nothing`;

const clock = { now: () => new Date() };
// Scans run in this process (D-070), so any run left unfinished was cut off by the last restart.
const interrupted = await failInterruptedRuns(sql, clock.now());
if (interrupted > 0) console.log(`Marked ${String(interrupted)} interrupted scan(s) as failed.`);

/** Looks for the ownership token in the scan sandbox: guarded browser, egress proxy (D-060). */
async function verifySite(site: { siteUrl: string; token: string }) {
  const proxy = await startProxy();
  const browser = await chromium.launch(chromiumLaunchOptions(proxy.url));
  try {
    const context = await browser.newContext();
    await guardContext(context, systemResolver);
    return await verifyOwnership({ context, resolveTxt: (h) => dns.resolveTxt(h) }, site);
  } finally {
    await browser.close();
    proxy.stop();
  }
}

const blobs = new FsBlobStore(process.env['BEACON_BLOB_DIR'] ?? '.data/blobs');
const hasModel = Boolean(process.env['ANTHROPIC_API_KEY'] ?? process.env['ANTHROPIC_AUTH_TOKEN']);
// One model client for the process, made on first use so the app starts without a key. Each
// organisation reaches it through its own meter, which records spend and stops at the limit.
let model: ReturnType<typeof liveModel> | undefined;
const llm = (orgId: string) =>
  meteredLlm({
    sql,
    orgId,
    clock,
    spendMicrosPerDay: limits.spendMicrosPerDay,
    inner: hasModel ? (model ??= liveModel('Model')).llm : noModel, // FR-35: a missing key is said, not hidden
  });

// The agent review (D-120): off unless the host asks for it, since it adds to the cost of every scan.
// The gate is checked at start-up, so an unmeasured prompt or model stops the app, not a scan.
const inReview =
  process.env['BEACON_AGENT_REVIEW'] === 'on' && hasModel ? reviewerBehindGate().llm : null;

/** The connected repository, reached with a fresh one-hour token for that repository only. */
async function repoOf(connection: SiteConnection | null): Promise<GitHubProvider | null> {
  if (!connection || !appId || !privateKey) return null;
  const [owner = '', repo = ''] = connection.repoFullName.split('/');
  const token = await installationToken({
    appId,
    privateKey,
    installationId: connection.installationId,
    repo,
    clock,
  });
  return new GitHubProvider({ owner, repo, token });
}

/**
 * One scan, in this process: pages from the sitemap, the scan, then fixes against the connected
 * repository, or previews from the page alone when there is none (no-repo-first, D-056).
 * shortcut: runs inside the web process and is lost on restart, move it to the job queue with a second machine
 */
const starting = new Set<string>();
function scan(job: {
  orgId: string;
  siteId: string;
  siteUrl: string;
  requestedBy: string;
  connection: SiteConnection | null;
  fixes?: number;
  /** Only look, with no fixes and so no model (FR-21). */
  lookOnly?: boolean;
}): Promise<void> | null {
  // The run row appears only once the sitemap is read; until then this set stops a second click.
  if (starting.has(job.siteId)) return null;
  starting.add(job.siteId);
  return (async () => {
    const proxy = await startProxy();
    const browser = await chromium.launch(chromiumLaunchOptions(proxy.url));
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await guardContext(context, systemResolver);
      const urls = await discoverPages(context, job.siteUrl, 10);
      const ids = { uuid: () => randomUUID() };
      const git = hasModel && !job.lookOnly ? await repoOf(job.connection) : null;
      const branch = git ? await git.defaultBranch() : '';
      const head = git ? await git.headSha(branch) : null;
      await runReport(
        {
          sql,
          context,
          blobs,
          clock,
          token: () => randomBytes(32).toString('base64url'),
          colours: true,
          links: true,
          names: true,
          keyboard: true,
          views: true,
          ...(inReview && !job.lookOnly
            ? {
                reviewer: {
                  llm: meteredLlm({
                    sql,
                    orgId: job.orgId,
                    clock,
                    spendMicrosPerDay: limits.spendMicrosPerDay,
                    inner: inReview,
                    callerRecords: true,
                  }),
                },
              }
            : {}),
          ...(git && head && job.connection
            ? {
                fix: {
                  llm: llm(job.orgId),
                  ids,
                  files: await checkout(git, head),
                  commitSha: head,
                  repoFullName: job.connection.repoFullName,
                  defaultBranch: branch,
                },
              }
            : job.lookOnly
              ? {}
              : {
                  preview: {
                    llm: llm(job.orgId),
                    ids,
                    ...(job.fixes === undefined ? {} : { max: job.fixes }),
                  },
                }),
        },
        {
          orgId: job.orgId,
          siteUrl: job.siteUrl,
          urls,
          requestedBy: job.requestedBy,
          siteProven: true,
          ...(inReview && !job.lookOnly ? { agentReview: true as const } : {}),
        },
      );
    } finally {
      await browser.close();
      proxy.stop();
    }
  })()
    .catch(async (e: unknown) => {
      console.error(e);
      // The page shows the run as failed rather than scanning for ever.
      await asApp(
        sql,
        job.orgId,
        (tx) =>
          tx`update scan_runs set status = 'failed', finished_at = ${clock.now()}
         where status = 'scanning' and site_id in (select id from sites where base_url = ${job.siteUrl})`,
      ).catch(console.error);
    })
    .finally(() => {
      starting.delete(job.siteId);
    });
}

const startScan = (job: Parameters<typeof scan>[0]): boolean => scan(job) !== null;

// Weekly checks (FR-21, D-118): off until the host has a scheduler that knows this token.
const weeklyToken = process.env['BEACON_WEEKLY_TOKEN'];
if (weeklyToken !== undefined && weeklyToken.length < 32) {
  console.error('BEACON_WEEKLY_TOKEN must be at least 32 characters');
  process.exit(2);
}
async function checkOneDueSite(): Promise<boolean> {
  const due = await dueForCheck(sql, clock.now());
  if (!due) return false;
  const running = scan({ ...due, requestedBy: 'Weekly check', connection: null, lookOnly: true });
  await running;
  return running !== null;
}

const review = reviewActions({
  sql,
  clock,
  blobs,
  repoFor: (link) =>
    asApp(sql, link.orgId, async (tx) => {
      const [run] = await tx<{ site_id: string }[]>`
        select site_id from scan_runs where id = ${link.runId}`;
      return run ? siteConnection(tx, run.site_id) : null;
    }).then(repoOf),
  model: llm,
});

createAppServer({
  sql,
  blobs,
  clock,
  baseUrl,
  github,
  verifySite,
  startScan,
  limits,
  review,
  ...(weeklyToken ? { weekly: { token: weeklyToken, run: checkOneDueSite } } : {}),
  ...(demo ? { demo } : {}),
  ...(checkOrg ? { check: { orgId: checkOrg } } : {}),
  ...(appId && privateKey
    ? {
        listRepos: (installationId: string) =>
          installationRepos({ appId, privateKey, installationId, clock }),
      }
    : {}),
}).listen(port, process.env['HOST'] ?? '127.0.0.1', () => {
  console.log(`Tenji is on ${baseUrl}`);
});
