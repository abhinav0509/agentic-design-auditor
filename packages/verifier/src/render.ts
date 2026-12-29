/// <reference lib="dom" />
// What both verifiers share: a page of the checkout served from memory and checked with axe, and the
// screenshot comparison. Only withCheckoutPage is part of the package's public API.
import { seeThroughHaze } from '@beacon/core';
import axe from 'axe-core';
import type { Browser, BrowserContextOptions, Page } from 'playwright';

/** The checkout: path relative to the site root (no leading slash) -> file contents. */
export type SiteFiles = Record<string, string | Uint8Array>;
// Never resolvable, so nothing is fetched: every request is answered by the route below.
const ORIGIN = 'https://checkout.beacon.invalid';
// shortcut: k, the cap and the tile size are first guesses; calibrate on real sites before Phase 1 exit.
const NOISE_K = 3;
export const HARD_CAP = 0.2;
const TILE = 16;
/** One see-through pixel. It keeps the size the page asks for; a broken picture would not shrink. */
const BLANK_PICTURE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=',
  'base64',
);
const FROZEN_TIME = new Date('2026-01-01T00:00:00Z');
const TYPES: Record<string, string> = {
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  json: 'application/json',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  woff2: 'font/woff2',
};

type Violation = { rule: string; target: string };

/**
 * Opens one page of the checkout. `prepare` runs before it loads; `use` gets what that returned.
 * `requested` holds the files the page asked for.
 */
export async function withCheckoutPage<S, T>(
  browser: Browser,
  files: SiteFiles,
  page: string,
  prepare: (p: Page) => Promise<S>,
  use: (p: Page, prepared: S, requested: Set<string>) => Promise<T>,
  /** How the visitor sees it, when not on a wide, light screen. */
  view: BrowserContextOptions = {},
): Promise<T> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    ...view,
  });
  const requested = new Set<string>();
  try {
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      const missing =
        route.request().resourceType() === 'image'
          ? { contentType: 'image/png', body: BLANK_PICTURE }
          : null;
      if (url.origin !== ORIGIN) return missing ? route.fulfill(missing) : route.abort();
      const path = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      requested.add(path);
      const body = Object.hasOwn(files, path) ? files[path] : undefined;
      if (body === undefined) return route.fulfill(missing ?? { status: 404, body: '' });
      return route.fulfill({
        contentType: TYPES[path.split('.').pop() ?? ''] ?? 'application/octet-stream',
        body: typeof body === 'string' ? body : Buffer.from(body),
      });
    });
    const p = await context.newPage();
    await p.clock.setFixedTime(FROZEN_TIME);
    const prepared = await prepare(p);
    await p.goto(`${ORIGIN}/${page}`, { waitUntil: 'load' });
    return await use(p, prepared, requested);
  } finally {
    await context.close();
  }
}

/**
 * Renders one page of the checkout and runs every axe rule. `inspect` may then read the page, once its
 * screenshot is taken.
 */
export function render<T = undefined>(
  browser: Browser,
  files: SiteFiles,
  page: string,
  inspect?: (p: Page) => Promise<T>,
) {
  const nothing = () => Promise.resolve();
  return withCheckoutPage(browser, files, page, nothing, async (p, _none, requested) => {
    await p.evaluate(axe.source);
    await p.evaluate(seeThroughHaze);
    const results = await p.evaluate(() =>
      (window as unknown as { axe: typeof axe }).axe.run(document, { resultTypes: ['violations'] }),
    );
    const violations: Violation[] = results.violations.flatMap((v) =>
      v.nodes.map((n) => ({ rule: v.id, target: String(n.target[0]) })),
    );
    const png = await p.screenshot({ fullPage: true, animations: 'disabled' });
    return { violations, png, requested, inspected: await inspect?.(p) };
  });
}

/** Noise = pixels that differ between two unpatched renders; their tiles are masked from the diff. */
export async function diff(browser: Browser, before: Buffer, again: Buffer, after: Buffer) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const { noiseRatio, ratio } = await page.evaluate(
      async ({ shots, tile }) => {
        const imgs = await Promise.all(
          shots.map(
            (b64) =>
              new Promise<HTMLImageElement>((done, fail) => {
                const img = new Image();
                img.onload = () => {
                  done(img);
                };
                img.onerror = fail;
                img.src = `data:image/png;base64,${b64}`;
              }),
          ),
        );
        const w = Math.max(...imgs.map((i) => i.width));
        const h = Math.max(...imgs.map((i) => i.height));
        const [a, b, c] = imgs.map((img) => {
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('no 2d context');
          ctx.drawImage(img, 0, 0);
          return new Uint32Array(ctx.getImageData(0, 0, w, h).data.buffer);
        });
        if (!a || !b || !c) throw new Error('missing screenshot');
        const cols = Math.ceil(w / tile);
        const tileOf = (i: number) => Math.floor(i / w / tile) * cols + Math.floor((i % w) / tile);
        const masked = new Set<number>();
        let noise = 0;
        for (let i = 0; i < a.length; i++)
          if (a[i] !== b[i]) {
            noise++;
            masked.add(tileOf(i));
          }
        let open = 0;
        let changed = 0;
        for (let i = 0; i < a.length; i++) {
          if (masked.has(tileOf(i))) continue;
          open++;
          if (a[i] !== c[i]) changed++;
        }
        return { noiseRatio: noise / a.length, ratio: open ? changed / open : 0 };
      },
      { shots: [before, again, after].map((s) => s.toString('base64')), tile: TILE },
    );
    return { noiseRatio, visualDiffRatio: ratio > noiseRatio * NOISE_K ? ratio : 0 };
  } finally {
    await context.close();
  }
}

export const key = (v: Violation) => `${v.rule}\u0000${v.target}`;

export function counts(violations: Violation[]) {
  const m = new Map<string, number>();
  for (const v of violations) m.set(key(v), (m.get(key(v)) ?? 0) + 1);
  return m;
}
