// Small screens, large text, touch targets and the dark theme (FR-37, docs/plans/small-screens.md).
import { PILOT_VIEW_CASES, UNSEEN_VIEW_CASES, VIEW_CASES } from '@beacon/evals';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scanPageContent } from './scanner.ts';
import { guardContext } from './url-safety.ts';
import { checkViews } from './views.ts';

const PAGE = 'https://views.test/';
let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
}, 60_000);
afterAll(async () => {
  await browser.close();
});

async function on<T>(
  html: string,
  fn: (c: Awaited<ReturnType<Browser['newContext']>>) => Promise<T>,
) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route('**/*', (route) =>
    route.request().url() === PAGE
      ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
      : route.abort(),
  );
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
  try {
    return await fn(context);
  } finally {
    await context.close();
  }
}
const named = (xs: { engine_rule: string; target: string }[]) =>
  xs.map((x) => [x.engine_rule, x.target]);
const caseOf = (id: string) => VIEW_CASES.find((c) => c.id === id)?.html ?? '';

describe.concurrent('checkViews', { timeout: 60_000 }, () => {
  it.each(
    [...VIEW_CASES, ...UNSEEN_VIEW_CASES, ...PILOT_VIEW_CASES].map((c) => [c.id, c] as const),
  )('FR-37: %s', async (_id, c) => {
    const r = await on(c.html, (context) => checkViews(context, PAGE));
    expect({ problems: named(r.reported), check: named(r.undecided) }).toEqual({
      problems: c.problems,
      check: c.check,
    });
  });

  it('FR-37: each problem says which view it is in, with a picture taken there', async () => {
    const look = (id: string) => on(caseOf(id), (c) => checkViews(c, PAGE));
    const [narrow, zoomed, dark] = await Promise.all(
      ['fixed-box', 'cut-when-zoomed', 'dark-faint'].map(look),
    );
    const views = [narrow, zoomed, dark].map((r) => r?.reported[0]?.view);
    expect(views).toEqual([
      'At 320 pixels wide',
      'Zoomed to 200% on a laptop',
      'In the dark theme',
    ]);
    const png = Buffer.from(narrow?.reported[0]?.png ?? []);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(16)).toBeLessThanOrEqual(320);
  });

  it('FR-37: a scan adds the views only when asked, and faint text is not reported twice', async () => {
    const scan = (views: boolean) =>
      on(caseOf('faint-in-both'), (c) => scanPageContent(c, PAGE, { views }));
    const asked = await scan(true);
    const contrast = named(asked.reported).filter(([rule]) => rule?.startsWith('color-contrast'));
    expect(contrast).toEqual([['color-contrast', '#p']]);
    expect(asked.views).toBe(true);
    const wide = await on(caseOf('fixed-box'), (c) => scanPageContent(c, PAGE, {}));
    expect(named(wide.reported)).not.toContainEqual(['page-scrolls-sideways', '#wide']);
    expect(wide.views).toBe(false);
  });
});
