// `pnpm site delete <address>` (FR-41, D-110): shows what Tenji keeps about a site, and deletes it only
// when the address is typed a second time.
import type { BlobStore } from '@beacon/core';
import { deleteSite, findSites, siteContents, type Sql } from '@beacon/db';

const count = (n: number, one: string) => `${String(n)} ${one}${n === 1 ? '' : 's'}`;

/** False when there was nothing to do, or the second address does not match the first. */
export async function deleteCommand(
  { sql, blobs, log }: { sql: Sql; blobs: BlobStore; log: (line: string) => void },
  url: string,
  confirm?: string,
): Promise<boolean> {
  const sites = await findSites(sql, url);
  const address = sites[0]?.baseUrl;
  if (address === undefined) {
    log(`No site with the address ${url}. The whole address must match.`);
    return false;
  }
  log(`${count(sites.length, 'record')} of ${address}:`);
  for (const s of sites) {
    const c = await siteContents(sql, s);
    log(
      `  ${[count(c.scans, 'scan'), count(c.pages, 'page'), count(c.findings, 'problem'), count(c.pictures, 'picture'), count(c.links, 'report link')].join(', ')}`,
    );
  }
  if (confirm !== address) {
    if (confirm !== undefined) log(`${confirm} is not the same address.`);
    log(`Nothing was deleted. To delete all of it, for good: add --confirm ${address}`);
    return confirm === undefined;
  }
  for (const s of sites) {
    const { pictures, sharedPictures } = await deleteSite({ sql, blobs }, s);
    log(
      `Deleted one record and ${count(pictures, 'picture')}.${sharedPictures ? ` Another site also shows ${count(sharedPictures, 'picture')}, so ${sharedPictures === 1 ? 'it stays' : 'they stay'}.` : ''}`,
    );
  }
  log(
    'What stays: the permanent logs of who decided what and when, with any reason or answer they typed, and what each scan cost.',
  );
  log('Not deleted: database backups made before today, and pull requests on GitHub.');
  return true;
}
