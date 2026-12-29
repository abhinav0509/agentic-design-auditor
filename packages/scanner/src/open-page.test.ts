/// <reference lib="dom" />
// A page that never goes quiet (FR-05): a chat widget that polls, or a file that never arrives. Its
// problems are still there, so it is scanned, not listed as "could not be loaded".
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { scanPageContent } from './scanner.ts';
import { guardContext } from './url-safety.ts';

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
}, 60_000);
afterAll(async () => {
  await browser.close();
});

const doc = (body: string) =>
  `<!doctype html><html lang="en"><head><title>Shop</title></head><body><main><h1>Shop</h1><img src="data:," width="40" height="30">${body}</main></body></html>`;

it.each([
  [
    'keeps asking for news',
    doc(`<div id="late"></div><script>
      setInterval(() => fetch('/news'), 100);
      setTimeout(() => { document.getElementById('late').innerHTML = '<button></button>' }, 300);
    </script>`),
    ['button-name', 'image-alt'],
  ],
  ['waits for a file that never comes', doc('<img src="/never.png" alt="A mug">'), ['image-alt']],
])(
  'FR-05: a page that %s is still scanned, with every view',
  async (_, body, found) => {
    const context = await browser.newContext();
    try {
      await context.route('**/*', async (r) => {
        const { pathname } = new URL(r.request().url());
        if (pathname === '/') return r.fulfill({ contentType: 'text/html', body });
        if (pathname === '/news') return r.fulfill({ body: 'none' });
        return undefined; // never answered
      });
      await guardContext(context, () => Promise.resolve(['93.184.215.14']));
      const started = performance.now();
      const page = await scanPageContent(context, 'https://busy.test/', { names: true });
      expect(performance.now() - started).toBeLessThan(28_000);
      expect(page.findings.map((f) => f.rule_id).sort()).toEqual(found);
      expect(page.served).toBe(body);
    } finally {
      await context.close();
    }
  },
  60_000,
);

it('FR-05: a page that never answers is still an error', async () => {
  const context = await browser.newContext();
  try {
    await context.route('**/*', (r) => r.abort());
    await guardContext(context, () => Promise.resolve(['93.184.215.14']));
    await expect(scanPageContent(context, 'https://gone.test/')).rejects.toThrow();
  } finally {
    await context.close();
  }
}, 60_000);
