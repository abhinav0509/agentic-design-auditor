// About one page in a hundred that replaces itself is never reported as closed. The scan goes on (FR-05).
import { chromium, type Browser, type BrowserContext } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkKeyboard } from './keyboard.ts';
import { guardContext } from './url-safety.ts';
import { checkViews } from './views.ts';

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
}, 60_000);
afterAll(async () => {
  await browser.close();
});

/** A browser window in which no page ever says that it closed. */
async function neverCloses(): Promise<BrowserContext> {
  const context = await browser.newContext();
  await context.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html lang="en"><title>t</title><button>Pay</button></html>',
    }),
  );
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
  const newPage = context.newPage.bind(context);
  context.newPage = async () => {
    const page = await newPage();
    page.close = () => new Promise<void>(() => undefined);
    return page;
  };
  return context;
}

describe.concurrent('a page that never closes', { timeout: 30_000 }, () => {
  it('FR-36: the keyboard check still gives its result', async () => {
    const r = await checkKeyboard(await neverCloses(), 'https://stuck.test/');
    expect(r.stops.map((s) => s.name)).toEqual(['Pay']);
  });

  it('FR-37: the small screen check still gives its result', async () => {
    const r = await checkViews(await neverCloses(), 'https://stuck.test/');
    expect(r.reported).toEqual([]);
  });
});
