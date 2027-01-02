/// <reference lib="dom" />
// A page that never goes quiet (FR-05): a chat widget that polls, or a file that never arrives. Its
// problems are still there, so it is scanned, not listed as "could not be loaded".
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { openPage } from './open-page.ts';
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

it('FR-05: a page that sends its visitors on is scanned where they end up', async () => {
  const context = await browser.newContext();
  const next = doc('<button></button>');
  try {
    await context.route('**/*', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: r.request().url().endsWith('/next')
          ? next
          : '<!doctype html><title>Moved</title><meta http-equiv="refresh" content="0; url=/next">',
      }),
    );
    await guardContext(context, () => Promise.resolve(['93.184.215.14']));
    const page = await scanPageContent(context, 'https://moved.test/', { names: true });
    expect(page.served).toBe(next);
    expect(page.findings.map((f) => f.rule_id).sort()).toEqual(['button-name', 'image-alt']);
  } finally {
    await context.close();
  }
}, 60_000);

it('FR-50: asks about a page marked with the wrong language, and leaves out quoted parts', async () => {
  const context = await browser.newContext();
  const german =
    'Wir machen jeden Topf von Hand in unserem kleinen Atelier am Fluss, und das seit mehr als zehn Jahren. Sie können uns an jedem Tag der Woche besuchen, oder Sie bestellen auf dieser Seite und wir schicken es Ihnen nach Hause. ';
  const pages: Record<string, string> = {
    '/wrong': doc(`<p>${german.repeat(2)}</p>`),
    '/quote': doc(`<p>We like this text from our friends.</p><p lang="de">${german.repeat(2)}</p>`),
  };
  try {
    await context.route('**/*', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: pages[new URL(r.request().url()).pathname] ?? '',
      }),
    );
    await guardContext(context, () => Promise.resolve(['93.184.215.14']));
    const asked = async (path: string) =>
      (await scanPageContent(context, `https://lang.test${path}`)).undecided
        .filter((u) => u.engine_rule === 'page-language')
        .map((u) => [u.target, u.reason]);
    expect(await asked('/wrong')).toEqual([
      ['html', 'The page says it is in English, but most of its words look German.'],
    ]);
    expect(await asked('/quote')).toEqual([]);
  } finally {
    await context.close();
  }
}, 60_000);

it('FR-50: a page forced on its side is reported', async () => {
  const context = await browser.newContext();
  const turned = doc(
    '<style>@media (orientation: portrait) { html { transform: rotate(90deg) } }</style>',
  );
  try {
    await context.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: turned }));
    await guardContext(context, () => Promise.resolve(['93.184.215.14']));
    const { reported } = await scanPageContent(context, 'https://turned.test/');
    expect(reported.map((r) => r.engine_rule)).toContain('css-orientation-lock');
  } finally {
    await context.close();
  }
}, 60_000);

it('NFR-04, D-124: 3D graphics are drawn once a second, whole, not at every frame', async () => {
  const context = await browser.newContext();
  try {
    await context.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: doc('') }));
    const page = await context.newPage();
    await openPage(page, 'https://three.test/');
    const seen = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true });
      if (!gl) return null; // no 3D on this machine
      const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
      const paint = (r: number, g: number) => {
        gl.clearColor(r, g, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        const px = new Uint8Array(4);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return [...px].join();
      };
      const first = [paint(0, 1), paint(1, 0)]; // two steps of one frame
      await wait(50);
      const next = paint(0, 1);
      await wait(1100);
      return { first, next, later: paint(0, 1) };
    });
    const [red, green] = ['255,0,0,255', '0,255,0,255'];
    expect([null, { first: [green, red], next: red, later: green }]).toContainEqual(seen);
  } finally {
    await context.close();
  }
}, 30_000);
