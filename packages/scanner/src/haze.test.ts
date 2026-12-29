// Text under a see-through layer (FR-18, D-113): a paper texture drawn with ::after made axe give up on
// every text of a real site. A layer this faint can only move the contrast a little, so most are clear.
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scanPageContent } from './scanner.ts';
import { guardContext } from './url-safety.ts';

const PAGE = 'https://haze.test/';
let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
}, 60_000);
afterAll(async () => {
  await browser.close();
});

const DOTS =
  'radial-gradient(rgba(0,0,0,.03) 1px,transparent 0),radial-gradient(rgba(0,0,0,.02) 1px,transparent 0)';
const layer = (css: string) =>
  `main::after{content:"";position:absolute;inset:0;pointer-events:none;${css}}`;

async function scan(body: string, css: string, views = false) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Shop</title><style>body{background:#f5f5f5;color:#222;font:16px sans-serif}main{position:relative;min-height:400px}${css}</style></head><body><main>${body}</main></body></html>`;
  await context.route('**/*', (r) =>
    r.request().url() === PAGE
      ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
      : r.abort(),
  );
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
  try {
    const page = await scanPageContent(context, PAGE, { views, causes: true });
    const contrast = (x: { engine_rule: string }) => x.engine_rule.startsWith('color-contrast');
    return {
      faint: page.reported.filter(contrast),
      check: page.undecided.filter(contrast).map((u) => u.target),
    };
  } finally {
    await context.close();
  }
}

const TEXTS = '<h1 id="h">Shop</h1><p id="grey">£24</p><p id="near">£28</p><p id="ok">£30</p>';
const COLOURS = '#grey{color:#888}#near{color:#737373}#ok{color:#333}';

describe.concurrent('text under a faint layer', { timeout: 60_000 }, () => {
  it('FR-18: text too faint whatever the layer adds is a problem, with its colours and its line', async () => {
    const { faint } = await scan(TEXTS, COLOURS + layer(`background-image:${DOTS};opacity:.5`));
    expect(faint.map((f) => f.target)).toEqual(['#grey']);
    expect(faint[0]?.colors).toMatchObject({ text: '#888888', background: '#f5f5f5', needed: 4.5 });
    expect(faint[0]?.colors?.haze).toBeCloseTo(0.025, 2);
    expect(faint[0]?.cause).toMatchObject({ value: '#888' });
  });

  it('FR-18: text so near the limit that the layer could decide it is left for a person', async () => {
    const { check } = await scan(TEXTS, COLOURS + layer(`background-image:${DOTS};opacity:.5`));
    expect(check).toEqual(['#near']);
  });

  it.each([
    ['a strong tint', 'background:rgba(0,0,0,.4)'],
    ['a picture', 'background-image:url(paper.png);opacity:.02'],
    ['a blend', `background-image:${DOTS};mix-blend-mode:multiply`],
    ['colours it cannot read', 'background:color(display-p3 0 0 0 / .02)'],
  ])('FR-18: under %s, nothing is claimed', async (_name, css) => {
    const { faint, check } = await scan(TEXTS, COLOURS + layer(css));
    expect(faint).toEqual([]);
    expect(check).toContain('#grey');
  });

  it('FR-18: with no layer, both faint texts are problems, as before', async () => {
    const plain = await scan(TEXTS, COLOURS);
    expect(plain.faint.map((f) => [f.target, f.colors?.haze])).toEqual([
      ['#grey', undefined],
      ['#near', undefined],
    ]);
  });

  it('FR-37: the dark theme is judged through a faint layer too', async () => {
    const dark =
      '@media (prefers-color-scheme:dark){body{background:#111}#h,#near,#ok{color:#eee}}';
    const { faint, check } = await scan(
      '<h1 id="h">Shop</h1><p id="ok">£30</p><p id="blue">£9</p>',
      `#blue{color:#334}${layer(`background-image:${DOTS};opacity:.5`)}${dark}`,
      true,
    );
    expect(faint.map((f) => [f.engine_rule, f.target])).toEqual([['color-contrast-dark', '#blue']]);
    expect(check).toEqual([]);
  });
});
