// Finding a site's pages from its sitemap (D-041, D-065), for a report on a URL alone. A sitemap is
// untrusted: only http(s) URLs on the site's own origin are kept, each sitemap fetch passes checkUrl
// and runs in the caller's guarded context (D-017, D-020), and the work is capped.
import type { BrowserContext } from 'playwright';
import { checkUrl, guardResolver } from './url-safety.ts';
import { closePage } from './open-page.ts';

const TIMEOUT_MS = 15_000;
/** /sitemap.xml plus the first sitemaps of an index (WordPress splits posts, pages and so on). */
const MAX_FILES = 4;
// shortcut: a sitemap over 2 MB is ignored rather than streamed; raise it if real sites need more.
const MAX_BYTES = 2 * 1024 * 1024;
const NOT_A_PAGE =
  /\.(?:pdf|jpe?g|png|gif|webp|avif|svg|ico|xml|json|txt|zip|gz|mp[34]|webm|css|js|woff2?)$/i;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** The same-origin entries of one sitemap file: pages of a urlset, or the sitemaps of an index. */
export function pagesFromSitemap(
  xml: string,
  siteUrl: string,
): { pages: string[]; sitemaps: string[] } {
  const origin = new URL(siteUrl).origin;
  // A site under a path (D-072) owns only its folder: the folder of the given page.
  const folder = new URL('./', siteUrl).pathname;
  const locs = [...xml.matchAll(/<loc>\s*([^<]*?)\s*<\/loc>/g)].flatMap((m) => {
    const raw = (m[1] ?? '').replace(
      /&(amp|lt|gt|quot|apos);/g,
      (_, e: string) => ENTITIES[e] ?? '',
    );
    try {
      const url = new URL(raw);
      return url.origin === origin &&
        /^https?:$/.test(url.protocol) &&
        url.pathname.startsWith(folder)
        ? [url]
        : [];
    } catch {
      return [];
    }
  });
  return /<sitemapindex[\s>]/.test(xml)
    ? { pages: [], sitemaps: locs.map((u) => u.href) }
    : { pages: locs.filter((u) => !NOT_A_PAGE.test(u.pathname)).map((u) => u.href), sitemaps: [] };
}

async function fetchText(context: BrowserContext, url: string): Promise<string | null> {
  try {
    await checkUrl(url, guardResolver(context));
  } catch {
    return null; // a private or disallowed address is simply not a sitemap
  }
  const page = await context.newPage();
  try {
    const res = await page.goto(url, { timeout: TIMEOUT_MS });
    if (res?.status() !== 200) return null;
    const body = await res.body();
    return body.length > MAX_BYTES ? null : body.toString('utf8');
  } catch {
    return null;
  } finally {
    await closePage(page);
  }
}

/**
 * Up to `limit` pages of the site: the given page first, then the pages its sitemap lists, in
 * order and without repeats. A site without a usable sitemap gives the given page alone.
 */
export async function discoverPages(
  context: BrowserContext,
  pageUrl: string,
  limit: number,
): Promise<string[]> {
  const first = new URL(pageUrl);
  const pages = new Set([first.href]);
  const queue = [new URL('sitemap.xml', new URL('./', first)).href];
  for (let files = 0; files < MAX_FILES && pages.size < limit; files++) {
    const url = queue.shift();
    if (url === undefined) break;
    const xml = await fetchText(context, url);
    if (xml === null) continue;
    const found = pagesFromSitemap(xml, first.href);
    queue.push(...found.sitemaps);
    for (const p of found.pages) pages.add(p);
  }
  return [...pages].slice(0, limit);
}
