/// <reference lib="dom" />
// Opens a page and waits for it to settle (FR-05). Many real pages never go quiet: a chat widget polls,
// a video streams, a tracker hangs. So quiet is waited for, never required.
import type { Page, Response } from 'playwright';

const NAVIGATION_TIMEOUT_MS = 30_000;
const LOAD_MS = 10_000;
const QUIET_MS = 5_000;
const CLOSE_MS = 2_000;

/**
 * Runs in the page, before its own code. A server has no graphics card, so its processor draws 3D
 * graphics, and a page that moves all the time takes all of it (D-124). One whole frame a second is
 * enough for a picture, and the page's own code still runs as it expects.
 */
function calm3d() {
  const CALLS = [
    ...['clear', 'clearBufferfv', 'clearBufferfi', 'drawArrays', 'drawElements'],
    ...['drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'blitFramebuffer'],
  ];
  let drawing = false;
  let last = -Infinity;
  const mayDraw = () => {
    if (!drawing && performance.now() - last >= 1000) {
      drawing = true;
      last = performance.now();
      setTimeout(() => (drawing = false)); // after every step of this frame
    }
    return drawing;
  };
  type Calls = Record<string, ((...a: unknown[]) => unknown) | undefined>;
  for (const kind of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    const proto = (kind as { prototype: unknown } | undefined)?.prototype as Calls | undefined;
    for (const name of CALLS) {
      const real = proto?.[name];
      if (proto && real)
        proto[name] = function (...a) {
          return mayDraw() ? real.apply(this, a) : undefined;
        };
    }
  }
}

/** Returns the HTML the server sent for the page a visitor ends up on. */
export async function openPage(page: Page, url: string): Promise<string> {
  let last: Response | undefined;
  const keep = (r: Response) => {
    // A page may send its visitors on by itself, and its own HTML is then gone.
    if (
      r.request().isNavigationRequest() &&
      r.frame() === page.mainFrame() &&
      !(r.status() >= 300 && r.status() < 400)
    )
      last = r;
  };
  await page.addInitScript(calm3d);
  page.on('response', keep);
  try {
    const first = await page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: NAVIGATION_TIMEOUT_MS,
    });
    await page.waitForLoadState('load', { timeout: LOAD_MS }).catch(() => undefined);
    await page.waitForLoadState('networkidle', { timeout: QUIET_MS }).catch(() => undefined);
    const shown = last ?? first;
    if (!shown) throw new Error(`no response for ${url}`);
    return await shown.text();
  } finally {
    page.off('response', keep);
  }
}

/**
 * Closes a page, but never waits long for it. The browser sometimes does not confirm it for a page that
 * is replacing itself; such a page goes away when its browser window closes.
 */
export async function closePage(page: Page): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const enough = new Promise<void>((done) => {
    timer = setTimeout(done, CLOSE_MS);
  });
  await Promise.race([page.close(), enough]).finally(() => {
    clearTimeout(timer);
  });
}
