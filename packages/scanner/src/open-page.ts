// Opens a page and waits for it to settle (FR-05). Many real pages never go quiet: a chat widget polls,
// a video streams, a tracker hangs. So quiet is waited for, never required.
import type { Page, Response } from 'playwright';

const NAVIGATION_TIMEOUT_MS = 30_000;
const LOAD_MS = 10_000;
const QUIET_MS = 5_000;

export async function openPage(page: Page, url: string): Promise<Response | null> {
  const response = await page.goto(url, {
    waitUntil: 'domcontentloaded',
    timeout: NAVIGATION_TIMEOUT_MS,
  });
  await page.waitForLoadState('load', { timeout: LOAD_MS }).catch(() => undefined);
  await page.waitForLoadState('networkidle', { timeout: QUIET_MS }).catch(() => undefined);
  return response;
}
