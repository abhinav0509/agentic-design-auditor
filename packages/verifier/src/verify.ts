/// <reference lib="dom" />
// The verifier (v1.0 §9.4, addendum A.3, D-031). Serves the checkout from memory (static files only,
// never a build or a repo script, D-008), reproduces the finding, applies the patch, re-runs every
// axe rule and diffs screenshots against the noise floor of two unpatched renders.
import type { Browser, Page } from 'playwright';
import { counts, diff, HARD_CAP, key, render, type SiteFiles } from './render.ts';
import { VAGUE_LINK, verifyLink } from './verify-link.ts';

export type { SiteFiles };
export type VerifyReason = 'violation_not_resolved' | 'new_violations' | 'visual_diff_over_cap';
export type Verification =
  | { status: 'unmapped'; code: 'UNMAPPED_LOCAL_MISMATCH' }
  | {
      status: 'passed' | 'failed';
      reasons: VerifyReason[];
      violationResolved: boolean;
      newViolations: number;
      /** Share of changed pixels outside the noise mask; 0 when within noise × k (A.3 step 5). */
      visualDiffRatio: number;
      noiseRatio: number;
      /** Asked for with { evidence: true }: what the fix changes for the person using the page. */
      evidence?: VerifyEvidence;
    };

export type VerifyEvidence = { before: string; after: string; crop: Uint8Array | null };

/**
 * What assistive technology gets from the element: its accessibility-tree entry (role and name), or
 * for the document itself the language it declares. A crop shows which element it is.
 */
async function evidenceOf(p: Page, target: string) {
  if (target === 'html') {
    const lang = await p.evaluate(() => document.documentElement.lang);
    return { announced: `Page language: ${lang || 'not set'}`, crop: null };
  }
  const el = p.locator(`css=${target}`).first();
  // A finding that does not reproduce has no element here; verify() reports it as unmapped.
  if ((await el.count()) === 0) return undefined;
  const announced = (await el.ariaSnapshot({ timeout: 5_000 })).trim();
  const box = await el.boundingBox();
  const small =
    box !== null && box.width >= 1 && box.height >= 1 && box.width <= 1280 && box.height <= 800;
  const crop = small
    ? new Uint8Array(await el.screenshot({ animations: 'disabled', timeout: 5_000 }))
    : null;
  return { announced, crop };
}

export async function verify(
  browser: Browser,
  input: {
    files: SiteFiles;
    /** The page to render, relative to the site root. */
    page: string;
    /** The finding as the live scan reported it (axe rule and target selector). */
    finding: { engine_rule: string; target: string };
    patch: { path: string; after: string };
  },
  options: { evidence?: boolean } = {},
): Promise<Verification> {
  if (input.finding.engine_rule === VAGUE_LINK) return verifyLink(browser, input);
  const target = key({ rule: input.finding.engine_rule, target: input.finding.target });
  const shows = options.evidence ? (p: Page) => evidenceOf(p, input.finding.target) : undefined;
  const before = await render(browser, input.files, input.page, shows);
  if (!before.violations.some((v) => key(v) === target))
    return { status: 'unmapped', code: 'UNMAPPED_LOCAL_MISMATCH' };
  const again = await render(browser, input.files, input.page);
  const after = await render(
    browser,
    { ...input.files, [input.patch.path]: input.patch.after },
    input.page,
    shows,
  );

  const violationResolved = !after.violations.some((v) => key(v) === target);
  const was = counts(before.violations);
  let newViolations = 0;
  for (const [k, n] of counts(after.violations))
    if (k !== target) newViolations += Math.max(0, n - (was.get(k) ?? 0));
  const { noiseRatio, visualDiffRatio } = await diff(browser, before.png, again.png, after.png);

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
    noiseRatio,
    ...(before.inspected && after.inspected
      ? {
          evidence: {
            before: before.inspected.announced,
            after: after.inspected.announced,
            crop: after.inspected.crop,
          },
        }
      : {}),
  };
}
