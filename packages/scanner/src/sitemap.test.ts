// Finding a site's pages from its sitemap (D-041, D-065): the given page first, then same-origin
// pages in sitemap order, capped. Sitemaps are untrusted: every URL is checked, fetches go through
// the guarded context, and nothing off the site's origin is ever listed or fetched.
import { chromium, type Browser, type BrowserContext } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { discoverPages, pagesFromSitemap } from './sitemap.ts';
import { guardContext } from './url-safety.ts';

const urlset = (...locs: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${locs
    .map((l) => `<url><loc>${l}</loc><lastmod>2026-01-01</lastmod></url>`)
    .join('')}</urlset>`;
const index = (...locs: string[]) =>
  `<?xml version="1.0"?><sitemapindex>${locs.map((l) => `<sitemap><loc>${l}</loc></sitemap>`).join('')}</sitemapindex>`;

describe('pagesFromSitemap', () => {
  it('lists same-origin pages in order, decoding entities and trimming space', () => {
    const xml = urlset('https://shop.test/a', ' https://shop.test/b?x=1&amp;y=2\n');

    expect(pagesFromSitemap(xml, 'https://shop.test/')).toEqual({
      pages: ['https://shop.test/a', 'https://shop.test/b?x=1&y=2'],
      sitemaps: [],
    });
  });

  it('NFR-09: drops URLs on another origin, scheme or port, and anything that is not a URL', () => {
    const xml = urlset(
      'https://evil.test/a',
      'http://shop.test/plain',
      'https://shop.test:8443/admin',
      'http://169.254.169.254/latest/meta-data',
      'javascript:alert(1)',
      'not a url',
      'https://shop.test/ok',
    );

    expect(pagesFromSitemap(xml, 'https://shop.test/').pages).toEqual(['https://shop.test/ok']);
  });

  it('skips files that are not pages', () => {
    const xml = urlset(
      'https://shop.test/menu.pdf',
      'https://shop.test/hero.JPG',
      'https://shop.test/feed.xml',
      'https://shop.test/about.html',
      'https://shop.test/v2.0/',
    );

    expect(pagesFromSitemap(xml, 'https://shop.test/').pages).toEqual([
      'https://shop.test/about.html',
      'https://shop.test/v2.0/',
    ]);
  });

  it('a sitemap index lists its same-origin sitemaps, not pages', () => {
    const xml = index('https://shop.test/pages.xml', 'https://evil.test/sitemap.xml');

    expect(pagesFromSitemap(xml, 'https://shop.test/')).toEqual({
      pages: [],
      sitemaps: ['https://shop.test/pages.xml'],
    });
  });
});

describe('discoverPages', () => {
  const FILES: Record<string, string> = {
    'https://shop.test/sitemap.xml': urlset(
      'https://shop.test/',
      'https://shop.test/about',
      'https://shop.test/about',
      ...Array.from({ length: 20 }, (_, i) => `https://shop.test/p${String(i)}`),
    ),
    'https://pages.test/shop/sitemap.xml': urlset(
      'https://pages.test/shop/about.html',
      'https://pages.test/',
      'https://pages.test/other/x.html',
      'https://pages.test/shopping/y',
      'https://pages.test/shop/contact.html',
    ),
    'https://pages.test/sitemap.xml': urlset('https://pages.test/shop/from-root'),
    'https://wp.test/sitemap.xml': index(
      'https://wp.test/wp-sitemap-posts.xml',
      'https://wp.test/wp-sitemap-pages.xml',
      'https://internal.test/sitemap.xml',
    ),
    'https://wp.test/wp-sitemap-posts.xml': urlset('https://wp.test/hello'),
    'https://wp.test/wp-sitemap-pages.xml': urlset('https://wp.test/contact'),
    'https://loop.test/sitemap.xml': index(
      ...Array.from({ length: 30 }, (_, i) => `https://loop.test/s${String(i)}.xml`),
    ),
    'https://html.test/sitemap.xml': '<!doctype html><html><body>Not found</body></html>',
  };
  const fetched: string[] = [];
  let browser: Browser;
  let context: BrowserContext;

  beforeAll(async () => {
    browser = await chromium.launch();
    context = await browser.newContext();
    await context.route('**/*', (route) => {
      const url = route.request().url();
      fetched.push(url);
      const body = FILES[url] ?? (url.startsWith('https://loop.test/s') ? index() : undefined);
      return body === undefined
        ? route.fulfill({ status: 404, body: '' })
        : route.fulfill({ contentType: 'application/xml', body });
    });
    await guardContext(context, (host) =>
      Promise.resolve(host === 'internal.test' ? ['10.0.0.5'] : ['93.184.215.14']),
    );
  }, 60_000);
  afterAll(async () => {
    await browser.close();
  });

  it('FR-05: lists the given page first, then sitemap pages without repeats, up to the limit', async () => {
    const pages = await discoverPages(context, 'https://shop.test/about', 10);

    expect(pages).toHaveLength(10);
    expect(pages.slice(0, 4)).toEqual([
      'https://shop.test/about',
      'https://shop.test/',
      'https://shop.test/p0',
      'https://shop.test/p1',
    ]);
  });

  it('FR-05: a site under a path reads the sitemap in that path and keeps only its pages', async () => {
    expect(await discoverPages(context, 'https://pages.test/shop/', 10)).toEqual([
      'https://pages.test/shop/',
      'https://pages.test/shop/about.html',
      'https://pages.test/shop/contact.html',
    ]);
  });

  it('follows a sitemap index to its sitemaps, as WordPress serves them', async () => {
    expect(await discoverPages(context, 'https://wp.test/', 10)).toEqual([
      'https://wp.test/',
      'https://wp.test/hello',
      'https://wp.test/contact',
    ]);
  });

  it('NFR-09: a sitemap on a private address is never fetched', async () => {
    fetched.length = 0;

    await discoverPages(context, 'https://wp.test/', 10);
    const own = await discoverPages(context, 'https://internal.test/', 10);

    expect(own).toEqual(['https://internal.test/']);
    expect(fetched.filter((u) => u.includes('internal.test'))).toEqual([]);
  });

  it('stops after a few sitemap files, however many an index lists', async () => {
    fetched.length = 0;

    await discoverPages(context, 'https://loop.test/', 10);

    expect(fetched.length).toBeLessThanOrEqual(5);
  });

  it('a site with no sitemap, or one that is not XML, gives the given page alone', async () => {
    expect(await discoverPages(context, 'https://none.test/x', 10)).toEqual([
      'https://none.test/x',
    ]);
    expect(await discoverPages(context, 'https://html.test/', 10)).toEqual(['https://html.test/']);
  });
});
