// The fair test (D-119): Tenji's answers on the W3C's ACT test pages against the agreed right answers.
export type ActCase = {
  testcaseId: string;
  ruleId: string;
  ruleName: string;
  expected: 'passed' | 'failed' | 'inapplicable';
  url: string;
  ruleAccessibilityRequirements?: Record<string, unknown> | null;
};
export type ActScore = 'found' | 'asked' | 'missed' | 'quiet' | 'flagged' | 'lost';

/** Level AAA in WCAG 2.2: Tenji does not claim to check these. */
const AAA = new Set(
  '1.2.6 1.2.7 1.2.8 1.2.9 1.3.6 1.4.6 1.4.7 1.4.8 1.4.9 2.1.3 2.2.3 2.2.4 2.2.5 2.2.6 2.3.2 2.3.3 2.4.8 2.4.9 2.4.10 2.4.12 2.4.13 2.5.5 2.5.6 3.1.3 3.1.4 3.1.5 3.1.6 3.2.5 3.3.5 3.3.6 3.3.9'.split(
    ' ',
  ),
);

/** The A and AA success criteria a rule is about, such as 1.1.1. */
export const criteriaOf = (c: ActCase): string[] =>
  Object.keys(c.ruleAccessibilityRequirements ?? {}).flatMap((key) => {
    const criterion = /^wcag2\d:(\d+\.\d+\.\d+)$/.exec(key)?.[1];
    return criterion && !AAA.has(criterion) ? [criterion] : [];
  });

/** `said` is the criteria of what the report says, or null for a page that could not be scanned. */
export function scoreAct(
  c: ActCase,
  said: { problems: string[]; asked: string[] } | null,
): ActScore | null {
  const about = criteriaOf(c);
  if (!about.length) return null;
  if (!said) return 'lost';
  const names = (list: string[]) => list.some((x) => about.includes(x));
  if (c.expected !== 'failed') return names(said.problems) ? 'flagged' : 'quiet';
  return names(said.problems) ? 'found' : names(said.asked) ? 'asked' : 'missed';
}
