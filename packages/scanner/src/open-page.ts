// Opens a page and waits for it to settle (FR-05). Many real pages never go quiet: a chat widget polls,
// a video streams, a tracker hangs. So quiet is waited for, never required.
import type { Page, Response } from 'playwright';

const NAVIGATION_TIMEOUT_MS = 30_000;
const LOAD_MS = 10_000;
const QUIET_MS = 5_000;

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
