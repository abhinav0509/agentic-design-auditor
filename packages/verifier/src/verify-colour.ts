/// <reference lib="dom" />
// The verifier for a style sheet colour (FR-18, D-097). One line can colour text on many pages, so the
// change is checked on every scanned page that loads the file, not only where text was faint.
import { seeThroughHaze } from '@beacon/core';
import axe from 'axe-core';
import type { Browser, BrowserContextOptions, Page } from 'playwright';
import { counts, diff, HARD_CAP, key, render, withCheckoutPage, type SiteFiles } from './render.ts';
import type { VerifyReason } from './verify.ts';

const RULE = 'color-contrast';
const PICTURE = { width: 360, height: 180 };
/** The scan sees a wide, light screen. A fixed colour can still turn faint in these (D-102). */
const OTHER_VIEWS = [{ colorScheme: 'dark' as const }, { viewport: { width: 390, height: 800 } }];
/** Signs that a page looks different there; without one, the extra loads would show nothing new. */
const VARIES = /@media|light-dark\(|matchMedia|\bmedia\s*=/i;

export type ColourVerification =
  | { status: 'unmapped'; code: 'UNMAPPED_LOCAL_MISMATCH' }
  | {
      status: 'passed' | 'failed';
      reasons: VerifyReason[];
      /** Every faint text is now measured as readable. Text axe can no longer judge does not count. */
      violationResolved: boolean;
      newViolations: number;
      /** The most any one page changed; 0 when within its noise (A.3 step 5). */
      visualDiffRatio: number;
      /** The scanned pages that load the file, all of them checked. */
      pages: string[];
      /** Other texts the change recoloured; null when a page differs on every load, so it cannot tell. */
      alsoChanged: number | null;
      /** The first faint text of each page, with what is around it. */
      pictures: { page: string; target: string; before: Uint8Array; after: Uint8Array }[];
    };

const inspect = (targets: string[]) => async (p: Page) => {
  const texts = await p.evaluate((flagged) => {
    const known = new Set(flagged.map((t) => document.querySelector(t)));
    return Array.from(document.body.querySelectorAll('*'))
      .filter(
        (el) =>
          el.getClientRects().length > 0 &&
          Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim()),
      )
      .map((el) => ({ colour: getComputedStyle(el).color, known: known.has(el) }));
  }, targets);
  const [first] = targets;
  if (first === undefined) return { texts, readable: new Set<string>(), picture: null };

  const readable = await p.evaluate(
    async (rule) =>
      (
        await (window as unknown as { axe: typeof axe }).axe.run(document, {
          runOnly: [rule],
          resultTypes: ['passes'],
        })
      ).passes.flatMap((r) => r.nodes.map((n) => String(n.target[0]))),
    RULE,
  );
  const clip = await p.evaluate(
    ({ target, width, height }) => {
      const el = document.querySelector(target);
      if (!el) return null;
      // The words, not the element: a paragraph's own box is as wide as its column.
      const words = document.createRange();
      words.selectNodeContents(el);
      const box = words.getBoundingClientRect();
      const { scrollWidth, scrollHeight } = document.documentElement;
      const start = (centre: number, size: number, max: number) =>
        Math.max(0, Math.min(centre - size / 2, max - size));
      return {
        x: start(box.x + scrollX + box.width / 2, width, scrollWidth),
        y: start(box.y + scrollY + box.height / 2, height, scrollHeight),
        width: Math.min(width, scrollWidth),
        height: Math.min(height, scrollHeight),
      };
    },
    { target: first, ...PICTURE },
  );
  const picture =
    clip && new Uint8Array(await p.screenshot({ fullPage: true, clip, animations: 'disabled' }));
  return { texts, readable: new Set(readable), picture };
};

/** What a colour change could break, in another view: cheaper than every rule and a screenshot. */
const colourProblems = (
  browser: Browser,
  files: SiteFiles,
  page: string,
  view: BrowserContextOptions,
) =>
  withCheckoutPage(
    browser,
    files,
    page,
    () => Promise.resolve(),
    async (p) => {
      await p.evaluate(axe.source);
      await p.evaluate(seeThroughHaze);
      const targets = await p.evaluate(
        async (rules) =>
          (
            await (window as unknown as { axe: typeof axe }).axe.run(document, {
              runOnly: rules,
              resultTypes: ['violations'],
            })
          ).violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${String(n.target[0])}`)),
        [RULE, 'link-in-text-block'],
      );
      return new Set(targets);
    },
    view,
  );

type Texts = { colour: string; known: boolean }[];

/** How many texts that were not flagged changed colour, or null when two plain loads already differ. */
function recoloured(before: Texts, again: Texts, after: Texts): number | null {
  const same = (a: Texts, b: Texts) =>
    a.length === b.length && a.every((t, i) => t.colour === b[i]?.colour);
  if (!same(before, again) || before.length !== after.length) return null;
  return before.filter((t, i) => !t.known && t.colour !== after[i]?.colour).length;
}

export async function verifyColour(
  browser: Browser,
  input: {
    files: SiteFiles;
    /** Every scanned page, relative to the site root. */
    pages: string[];
    /** Every faint text the line colours, as the live scan reported it. */
    texts: { page: string; target: string }[];
    patch: { path: string; after: string };
  },
): Promise<ColourVerification> {
  const unmapped = { status: 'unmapped', code: 'UNMAPPED_LOCAL_MISMATCH' } as const;
  if (input.texts.length === 0) return unmapped;
  const patched = { ...input.files, [input.patch.path]: input.patch.after };
  const pages: string[] = [];
  const pictures: Extract<ColourVerification, { pages: string[] }>['pictures'] = [];
  let violationResolved = true;
  let newViolations = 0;
  let visualDiffRatio = 0;
  let alsoChanged: number | null = 0;

  // shortcut: one page at a time, three loads each, or seven when it varies; run pages side by side if big sites get slow.
  for (const page of [...new Set([...input.pages, ...input.texts.map((t) => t.page)])].sort()) {
    const targets = input.texts.filter((t) => t.page === page).map((t) => t.target);
    const look = inspect(targets);
    const before = await render(browser, input.files, page, look);
    const faint = new Set(before.violations.filter((v) => v.rule === RULE).map((v) => v.target));
    const usesFile = before.requested.has(input.patch.path);
    if (targets.length > 0 && (!usesFile || !targets.every((t) => faint.has(t)))) return unmapped;
    if (!usesFile) continue;
    pages.push(page);

    const again = await render(browser, input.files, page, look);
    const after = await render(browser, patched, page, look);
    if (!before.inspected || !again.inspected || !after.inspected) return unmapped;

    const readable = after.inspected.readable;
    if (!targets.every((t) => readable.has(t))) violationResolved = false;
    const flagged = new Set(targets.map((target) => key({ rule: RULE, target })));
    const was = counts(before.violations);
    for (const [k, n] of counts(after.violations))
      if (!flagged.has(k)) newViolations += Math.max(0, n - (was.get(k) ?? 0));
    const varies = [...before.requested].some((f) => VARIES.test(String(input.files[f] ?? '')));
    for (const view of varies ? OTHER_VIEWS : []) {
      const [old, now] = await Promise.all(
        [input.files, patched].map((files) => colourProblems(browser, files, page, view)),
      );
      for (const target of now ?? []) if (!old?.has(target)) newViolations++;
    }
    const seen = await diff(browser, before.png, again.png, after.png);
    visualDiffRatio = Math.max(visualDiffRatio, seen.visualDiffRatio);
    const others = recoloured(before.inspected.texts, again.inspected.texts, after.inspected.texts);
    alsoChanged = alsoChanged === null || others === null ? null : alsoChanged + others;
    const [target] = targets;
    if (target !== undefined && before.inspected.picture && after.inspected.picture)
      pictures.push({
        page,
        target,
        before: before.inspected.picture,
        after: after.inspected.picture,
      });
  }

  const reasons: VerifyReason[] = [];
  if (!violationResolved) reasons.push('violation_not_resolved');
  if (newViolations > 0) reasons.push('new_violations');
  if (visualDiffRatio > HARD_CAP) reasons.push('visual_diff_over_cap');
  return {
    status: reasons.length ? 'failed' : 'passed',
    reasons,
    violationResolved,
    newViolations,
    visualDiffRatio,
    pages,
    alsoChanged,
    pictures,
  };
}
