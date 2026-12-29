/// <reference lib="dom" />
import axe from 'axe-core';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { headingsOf } from './headings.ts';

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser.close();
});

/** Each page's headings as a screen reader gets them, written by hand: `level text`. */
const CASES: [why: string, html: string, outline: string[]][] = [
  [
    'in order',
    '<h1>Shop</h1><h2>Mugs</h2><h3>Blue</h3><h2>Jars</h2>',
    ['1 Shop', '2 Mugs', '3 Blue', '2 Jars'],
  ],
  ['a skipped level', '<h1>Shop</h1><h4>Mugs</h4>', ['1 Shop', '4 Mugs']],
  [
    'starts below level 1',
    '<h2>Menu</h2><h1>Shop</h1><h3>Mugs</h3>',
    ['2 Menu', '1 Shop', '3 Mugs'],
  ],
  [
    'hidden from everyone, or from screen readers',
    '<h1>Shop</h1><h3 style="display:none">a</h3><h3 aria-hidden="true">b</h3><h3 style="visibility:hidden">c</h3>',
    ['1 Shop'],
  ],
  [
    'hidden from sight only',
    '<h1>Shop</h1><h2 style="position:absolute;clip-path:inset(50%)">Filters</h2>',
    ['1 Shop', '2 Filters'],
  ],
  [
    'levels set in the code',
    '<div role="heading" aria-level="1">Shop</div><h2 aria-level="4">Mugs</h2><div role="heading">Jars</div>',
    ['1 Shop', '4 Mugs', '2 Jars'],
  ],
  ['a heading that is not one', '<h1>Shop</h1><h3 role="presentation">Mugs</h3>', ['1 Shop']],
  [
    'named by a picture or a label',
    '<h1><img alt="Fern &amp; Clay" src="data:,"></h1><h2 aria-label="Our mugs">Mugs</h2>',
    ['1 Fern & Clay', '2 Our mugs'],
  ],
  ['no words', '<h1></h1><h2><img src="data:,"></h2>', ['1 ', '2 ']],
  [
    'words split up',
    '<h2><button>Open</button> <a href="/x">the shop</a></h2>',
    ['2 Open the shop'],
  ],
  ['text that looks like a heading', '<p>- heading "Fake" [level=1]</p><p><b>Mugs</b></p>', []],
  [
    'inside a shadow root',
    `<h1>Shop</h1><div id="s"></div><script>s.attachShadow({mode:'open'}).innerHTML='<h3>Mugs</h3>'</script>`,
    ['1 Shop', '3 Mugs'],
  ],
  ['no headings', '<p>Shop</p>', []],
];

describe('headingsOf (FR-40)', () => {
  it.each(CASES)('FR-40: %s', async (_why, html, outline) => {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html lang="en"><title>Shop</title><body>${html}`);
    const found = await headingsOf(page);
    expect(found.map((h) => `${String(h.level)} ${h.text}`)).toEqual(outline);

    // The jumps an outline shows must be the ones axe reports, or the report would argue with itself.
    const jumps = found.filter((h, i) => i > 0 && h.level > (found[i - 1]?.level ?? 0) + 1).length;
    await page.evaluate(axe.source);
    const flagged = await page.evaluate(async () => {
      const run = (window as unknown as { axe: typeof axe }).axe.run;
      const { violations } = await run({ runOnly: ['heading-order'] });
      return violations.flatMap((v) => v.nodes).length;
    });
    expect(flagged).toBe(jumps);
    await page.close();
  });

  it('FR-40: a page of endless headings is cut short', async () => {
    const page = await browser.newPage();
    await page.setContent(`<h1>${'long '.repeat(200)}</h1>${'<h2>x</h2>'.repeat(400)}`);
    const found = await headingsOf(page);
    expect(found).toHaveLength(200);
    expect(found[0]?.text.length).toBeLessThanOrEqual(200);
    await page.close();
  });
});
