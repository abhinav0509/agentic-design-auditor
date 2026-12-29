import { LINK_CASES, LINK_PAGE, LINK_TITLES } from '@beacon/evals';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findVagueLinks } from './vague-links.ts';

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
}, 60_000);
afterAll(() => browser.close());

describe('links that only say "Read more" (FR-39)', () => {
  it('FR-39: the set has pages to fix and more pages to leave alone', () => {
    expect(LINK_CASES.filter((c) => c.fixes.length > 0).length).toBeGreaterThanOrEqual(12);
    expect(LINK_CASES.filter((c) => c.fixes.length === 0).length).toBeGreaterThanOrEqual(12);
  });

  it.each(LINK_CASES)('FR-39: $id: $why', async ({ html, fixes }) => {
    const page = await browser.newPage();
    try {
      await page.setContent(html);
      const found = await findVagueLinks(page, { url: LINK_PAGE, titles: LINK_TITLES });
      const got = await Promise.all(
        found.map(async (f) => ({
          id: await page.locator(f.target).getAttribute('id'),
          heading: f.heading.text,
        })),
      );
      expect(got).toEqual(fixes.map((f) => ({ id: f.link.slice(1), heading: f.heading })));
    } finally {
      await page.close();
    }
  });
});
