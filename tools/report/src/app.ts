// pnpm app (M2, D-069): the hosted app on this computer or a server. Sign-in, your sites and the
// ownership check; share links and reviewer pages come from the same server.
// Needs DATABASE_URL, GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET and GITHUB_APP_SLUG; see
// .env.example. APP_BASE_URL is the public address (default http://localhost:3000).
import { migrate, type Sql } from '@beacon/db';
import { installationRepos } from '@beacon/exporter';
import {
  chromiumLaunchOptions,
  guardContext,
  systemResolver,
  verifyOwnership,
} from '@beacon/scanner';
import { createAppServer } from '@beacon/web';
import { FsBlobStore } from '@beacon/worker';
import { promises as dns } from 'node:dns';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import postgres from 'postgres';
import { startProxy } from './operator.ts';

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
const privateKey = appId && keyPath ? readFileSync(keyPath, 'utf8') : null;
const port = Number(process.env['PORT'] ?? 3000);
const baseUrl = (process.env['APP_BASE_URL'] ?? `http://localhost:${String(port)}`).replace(
  /\/$/,
  '',
);
const sql: Sql = postgres(dbUrl, { onnotice: () => undefined });
await migrate(sql);

const clock = { now: () => new Date() };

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

createAppServer({
  sql,
  blobs: new FsBlobStore(process.env['BEACON_BLOB_DIR'] ?? '.data/blobs'),
  clock,
  baseUrl,
  github,
  verifySite,
  ...(appId && privateKey
    ? {
        listRepos: (installationId: string) =>
          installationRepos({ appId, privateKey, installationId, clock }),
      }
    : {}),
}).listen(port, process.env['HOST'] ?? '127.0.0.1', () => {
  console.log(`Beacon is on ${baseUrl}`);
});
