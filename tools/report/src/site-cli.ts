// pnpm site add <url>      register a site and show how to prove control of it (FR-03, FR-04a, D-060)
// pnpm site verify <url>   check the proof in the scan sandbox and record it (fresh for 30 days)
// pnpm site results <url>  count what people decided about its fixes, scan by scan (FR-42)
// pnpm site delete <url>   show what is kept about a site; --confirm <url> deletes it for good (FR-41)
import {
  asApp,
  findSites,
  issueOwnershipToken,
  migrate,
  recordOwnershipProof,
  registerSite,
  siteResults,
} from '@beacon/db';
import { FsBlobStore } from '@beacon/worker';
import {
  chromiumLaunchOptions,
  guardContext,
  systemResolver,
  verifyOwnership,
} from '@beacon/scanner';
import { randomBytes } from 'node:crypto';
import { promises as dns } from 'node:dns';
import { chromium } from 'playwright';
import postgres from 'postgres';
import { deleteCommand } from './delete-site.ts';
import { resultLines } from './site-results.ts';
import { startProxy } from './operator.ts';
import { orgIdFor } from './plan.ts';

const [command, raw, flag, confirm] = process.argv.slice(2);
const dbUrl = process.env['BEACON_DATABASE_URL'];
if (
  !dbUrl ||
  (command !== 'add' && command !== 'verify' && command !== 'delete' && command !== 'results') ||
  !raw
) {
  console.error(
    'usage: pnpm site add <url> | pnpm site verify <url> | pnpm site results <url> | pnpm site delete <url> [--confirm <url>]   (needs BEACON_DATABASE_URL)',
  );
  process.exit(2);
}
let url: URL;
try {
  url = new URL(raw);
} catch {
  console.error(`not a URL: ${raw}`);
  process.exit(2);
}
if (url.protocol !== 'https:' && url.protocol !== 'http:') {
  console.error('the site must be an http(s) address');
  process.exit(2);
}
if (command === 'results') {
  const db = postgres(dbUrl, { onnotice: () => undefined });
  const sites = await findSites(db, raw);
  if (sites.length === 0) console.error(`No site with the address ${raw}.`);
  for (const s of sites) {
    console.log(s.baseUrl);
    for (const r of await siteResults(db, s)) console.log(resultLines(r).join('\n'));
  }
  await db.end();
  process.exit(sites.length ? 0 : 1);
}
if (command === 'delete') {
  if (flag !== undefined && (flag !== '--confirm' || !confirm)) {
    console.error('the only option is --confirm <url>');
    process.exit(2);
  }
  // No migrate() here: looking must change nothing.
  const db = postgres(dbUrl, { onnotice: () => undefined });
  try {
    const blobs = new FsBlobStore(process.env['BEACON_BLOB_DIR'] ?? '.data/blobs');
    const ok = await deleteCommand({ sql: db, blobs, log: console.log }, raw, confirm);
    process.exit(ok ? 0 : 1);
  } catch (e) {
    console.error(
      `Nothing was deleted from this record: ${e instanceof Error ? e.message : String(e)}`,
    );
    process.exit(1);
  }
}
const siteUrl = `${url.protocol}//${url.host}/`;
const orgId = orgIdFor(url.host.replace(/^www\./, ''));
const sql = postgres(dbUrl, { onnotice: () => undefined });
try {
  await migrate(sql);
  const { siteId, token } = await asApp(sql, orgId, async (tx) => {
    await tx`insert into organizations (id, name) values (${orgId}, ${url.host}) on conflict (id) do nothing`;
    const id = await registerSite(tx, { orgId, baseUrl: siteUrl });
    const t = await issueOwnershipToken(tx, {
      siteId: id,
      token: `bv_${randomBytes(12).toString('hex')}`,
    });
    return { siteId: id, token: t };
  });

  if (command === 'add') {
    console.log(
      `Site registered: ${siteUrl}\n\nProve you control it with any one of these, then run pnpm site verify ${siteUrl}\n`,
    );
    console.log(`  DNS:   a TXT record on ${url.hostname} with the value  beacon-verify=${token}`);
    console.log(
      `  Page:  <meta name="beacon-verification" content="${token}"> in the <head> of ${siteUrl}`,
    );
    console.log(`  File:  ${siteUrl}.well-known/beacon-verification.txt containing  ${token}`);
  } else {
    const proxy = await startProxy();
    const browser = await chromium.launch(chromiumLaunchOptions(proxy.url));
    try {
      const context = await browser.newContext();
      await guardContext(context, systemResolver);
      const result = await verifyOwnership(
        { context, resolveTxt: (h) => dns.resolveTxt(h) },
        { siteUrl, token },
      );
      if (result.ok) {
        await asApp(sql, orgId, (tx) => recordOwnershipProof(tx, { siteId, at: new Date() }));
        console.log(
          `Verified by ${result.method.replace(/_/g, ' ')}. Scans may run for 30 days: pnpm report --site-proven ...`,
        );
      } else {
        console.error(
          `No proof found for ${siteUrl}. Check the record, tag or file shows exactly: ${token}`,
        );
        process.exitCode = 1;
      }
    } finally {
      await browser.close();
      proxy.stop();
    }
  }
} finally {
  await sql.end();
}
