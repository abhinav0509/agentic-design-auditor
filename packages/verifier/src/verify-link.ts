// The verifier for a vague link (FR-39, D-108). No rule says "Read more" is wrong, so what is checked is
// the name itself: the words on screen, then more, and no link to somewhere else with the same name.
import type { Browser, Page } from 'playwright';
import { diff, HARD_CAP, render, type SiteFiles } from './render.ts';
import type { Verification, VerifyReason } from './verify.ts';

export const VAGUE_LINK = 'vague-link';

/** Every link as assistive technology gets it, and the one the fix is for. */
const linksOf = (target: string) => async (p: Page) => {
  const link = p.locator(`css=${target}`).first();
  if ((await link.count()) === 0) return null;
  const announced = (await link.ariaSnapshot({ timeout: 5_000 })).trim();
  const tree = await p.locator('body').ariaSnapshot({ timeout: 5_000 });
  const named = (s: string) =>
    [...s.matchAll(/link "((?:[^"\\]|\\.)*)".*\n\s*- \/url: (.*)/g)].map(([, name, url]) => ({
      name: JSON.parse(`"${name ?? ''}"`) as string,
      url: url ?? '',
    }));
  return { announced, own: named(announced)[0], all: named(tree) };
};

export async function verifyLink(
  browser: Browser,
  input: {
    files: SiteFiles;
    page: string;
    finding: { target: string };
    patch: { path: string; after: string };
  },
): Promise<Verification> {
  const { files, page, patch } = input;
  const inspect = linksOf(input.finding.target);
  const before = await render(browser, files, page, inspect);
  const was = before.inspected?.own;
  if (!before.inspected || !was) return { status: 'unmapped', code: 'UNMAPPED_LOCAL_MISMATCH' };
  const again = await render(browser, files, page);
  const after = await render(browser, { ...files, [patch.path]: patch.after }, page, inspect);
  const now = after.inspected?.own;

  const violationResolved =
    now !== undefined &&
    now.name.startsWith(`${was.name} `) &&
    now.url === was.url &&
    !after.inspected?.all.some((l) => l.name === now.name && l.url !== now.url);
  // By rule, not by element: axe names an element by its id, and the fix may have given it one.
  const perRule = (vs: { rule: string }[]) => {
    const n = new Map<string, number>();
    for (const v of vs) n.set(v.rule, (n.get(v.rule) ?? 0) + 1);
    return n;
  };
  const old = perRule(before.violations);
  let newViolations = 0;
  for (const [rule, n] of perRule(after.violations))
    newViolations += Math.max(0, n - (old.get(rule) ?? 0));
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
    evidence: {
      before: before.inspected.announced,
      after: after.inspected?.announced ?? '',
      crop: null,
    },
  };
}
