// The verifier for a style sheet colour (FR-18, docs/plans/contrast-fix.md step 5): one line can colour
// text on many pages, so every scanned page that uses the file is checked.
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyColour, type ColourVerification } from './verify-colour.ts';

const page = (body: string, head = '<link rel="stylesheet" href="/style.css">') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shop</title>${head}</head><body><main><h1>Shop</h1>${body}</main></body></html>`;
const CSS =
  'body{background:#f6f1e8;color:#2b2622}\n.price{color:#a8643a}\n.dark{background:#2b2622}';
const fix = (css = CSS) => css.replace('#a8643a', '#a05d33');
const SITE = {
  'shop.html': page('<p class="price" id="a">£24</p><p class="price" id="b">£28</p>'),
  'mug.html': page('<p class="price" id="c">£18</p>'),
  'about.html': page('<p>We started with one kiln.</p>'),
  'style.css': CSS,
};
const TEXTS = [
  { page: 'shop.html', target: '#a' },
  { page: 'shop.html', target: '#b' },
  { page: 'mug.html', target: '#c' },
];

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser.close();
});

const run = (over: Partial<Parameters<typeof verifyColour>[1]> = {}) =>
  verifyColour(browser, {
    files: SITE,
    pages: Object.keys(SITE).filter((f) => f.endsWith('.html')),
    texts: TEXTS,
    patch: { path: 'style.css', after: fix() },
    ...over,
  });
const checked = (v: ColourVerification) => {
  if (v.status === 'unmapped') throw new Error('unexpected: unmapped');
  return v;
};

describe.concurrent('verifyColour', { timeout: 60_000 }, () => {
  it('FR-18: every faint text on every page is readable, and nothing else changed: pass', async () => {
    const v = checked(await run());
    expect(v).toMatchObject({
      status: 'passed',
      reasons: [],
      violationResolved: true,
      newViolations: 0,
      alsoChanged: 0,
    });
    expect(v.pages).toEqual(['about.html', 'mug.html', 'shop.html']);
  });

  it('FR-18: gives a real picture of before and after for each page with faint text', async () => {
    const { pictures } = checked(await run());
    expect(pictures.map((p) => [p.page, p.target])).toEqual([
      ['mug.html', '#c'],
      ['shop.html', '#a'],
    ]);
    for (const { before, after } of pictures) {
      expect(Buffer.from(before).subarray(1, 4).toString()).toBe('PNG');
      expect(Buffer.from(after).equals(Buffer.from(before))).toBe(false);
    }
  });

  it('FR-18: one text that stays faint on its own background fails the fix', async () => {
    const files = {
      ...SITE,
      'mug.html': page('<div style="background:#e4d9c6"><p class="price" id="c">£18</p></div>'),
    };
    expect(await run({ files })).toMatchObject({
      status: 'failed',
      reasons: ['violation_not_resolved'],
      violationResolved: false,
    });
  });

  it('FR-18: text the check can no longer judge does not count as fixed', async () => {
    const after = CSS.replace(
      'color:#a8643a',
      'color:#a05d33;background-image:linear-gradient(#f6f1e8,#f6f1e7)',
    );
    expect(await run({ patch: { path: 'style.css', after } })).toMatchObject({
      status: 'failed',
      reasons: ['violation_not_resolved'],
    });
  });

  it('FR-18: a new problem on a page that had none fails the fix', async () => {
    // Readable on dark today, too dark once changed.
    const light = CSS.replace('#a8643a', '#cc8355');
    const files = {
      ...SITE,
      'style.css': light,
      'about.html': page('<div class="dark"><p class="price" id="d">£9</p></div>'),
    };
    const after = light.replace('#cc8355', '#a05d33');
    expect(await run({ files, patch: { path: 'style.css', after } })).toMatchObject({
      status: 'failed',
      reasons: ['new_violations'],
      violationResolved: true,
      newViolations: 1,
    });
  });

  it('FR-18: a problem the site already had is not counted as new', async () => {
    const files = {
      ...SITE,
      'about.html': page('<p style="color:#bbb">Faint</p><button></button>'),
    };
    expect(await run({ files })).toMatchObject({ status: 'passed', newViolations: 0 });
  });

  it('FR-18: counts other text the line recolours, such as text that inherits it', async () => {
    const css = 'body{background:#f6f1e8}\nmain{color:#a8643a}\nh1{color:#2b2622}';
    const files = {
      'shop.html': page('<p id="a">£24</p><p style="font-size:40px">Big</p><p>  </p>'),
      'about.html': page('<p style="font-size:40px">Also big</p>'),
      'style.css': css,
    };
    const v = await run({
      files,
      pages: ['shop.html', 'about.html'],
      texts: [{ page: 'shop.html', target: '#a' }],
      patch: { path: 'style.css', after: fix(css) },
    });
    expect(v).toMatchObject({ status: 'passed', alsoChanged: 2 });
  });

  it('FR-18: says it cannot tell what else changed when a page differs on every load', async () => {
    const files = {
      ...SITE,
      'about.html': page(
        '<div id="r"></div><script>for(let i=0,n=1+Math.floor(Math.random()*1e4)%997;i<n;i++)r.insertAdjacentHTML("beforeend","<b>x</b>")</script>',
      ),
    };
    expect(checked(await run({ files })).alsoChanged).toBeNull();
  });

  it('FR-18: checks pages that import the file, and skips pages that do not use it', async () => {
    const files = {
      ...SITE,
      'about.html': page('<p class="price">£9</p>', ''),
      'mug.html': page('<p class="price" id="c">£18</p>', '<style>@import "/style.css";</style>'),
    };
    const v = checked(await run({ files }));
    expect(v.status).toBe('passed');
    expect(v.pages).toEqual(['mug.html', 'shop.html']);
  });

  it.each([
    ['the dark theme', '@media (prefers-color-scheme:dark){body{background:#1a1714}}'],
    ['a phone', '@media (max-width:600px){body{background:#1a1714}}'],
  ])('FR-18: a colour that turns faint only on %s fails the fix', async (_name, rule) => {
    const css = `${CSS.replace('#a8643a', '#b8744a')}\n${rule}`;
    const v = checked(
      await run({
        files: { ...SITE, 'style.css': css },
        patch: { path: 'style.css', after: css.replace('#b8744a', '#8f5128') },
      }),
    );
    expect(v).toMatchObject({ status: 'failed', reasons: ['new_violations'] });
    expect(v.violationResolved).toBe(true);
  });

  it.each([
    ['the site’s own', '/kiln.jpg'],
    ['another site’s', 'https://cdn.example/kiln.jpg'],
  ])('FR-18: a picture that is not in the files (%s) does not push text away', async (_n, src) => {
    // The Workshops page of the sample shop, cut down to what matters: a broken picture keeps its full
    // width, so the price runs across the edge of the screen and axe cannot judge it.
    const css = `* { box-sizing: border-box; }
body { margin: 0; background: #f6f1e8; color: #2b2622; font: 17px / 1.6 Georgia, serif; }
main { max-width: 1040px; margin: 0 auto; padding: 40px; }
img { max-width: 100%; height: auto; }
.split { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; align-items: start; }
.price { color: #a8643a; }`;
    const body = `<div class="split">
<img src="${src}" width="960" height="720">
<div>
<p>Two hours on the wheel with one of our potters. Four people at a time, all clay and firing included. Your pieces are glazed and ready to collect three weeks later.</p>
<p class="price" id="a">₹1,500 a person, all in</p>
<img src="${src}" width="320" height="240">
</div>
</div>`;
    const v = await run({
      files: { ...SITE, 'shop.html': page(body), 'style.css': css },
      texts: [{ page: 'shop.html', target: '#a' }],
      patch: { path: 'style.css', after: fix(css) },
    });
    expect(v.status).toBe('passed');
  });

  it('FR-18: a change that repaints the page is over the cap', async () => {
    const after = fix().replace('background:#f6f1e8', 'background:#ffffff');
    expect(await run({ patch: { path: 'style.css', after } })).toMatchObject({
      status: 'failed',
      reasons: ['visual_diff_over_cap'],
    });
  });

  it.each<[string, Partial<Parameters<typeof verifyColour>[1]>]>([
    [
      'one of the texts is not faint here',
      { files: { ...SITE, 'mug.html': page('<p id="c">£18</p>') } },
    ],
    [
      'a page with faint text does not use the file',
      {
        files: {
          ...SITE,
          'mug.html': page('<p style="color:#a8643a;background:#f6f1e8" id="c">£18</p>', ''),
        },
      },
    ],
    ['a page is missing', { texts: [...TEXTS, { page: 'gone.html', target: '#a' }] }],
    ['there is nothing to check', { texts: [] }],
  ])('FR-18: UNMAPPED_LOCAL_MISMATCH: %s', async (_name, over) => {
    expect(await run(over)).toEqual({ status: 'unmapped', code: 'UNMAPPED_LOCAL_MISMATCH' });
  });
});
