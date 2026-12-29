// What changed since the last scan (FR-48, D-116). Only pages that opened both times are compared, and
// a problem that is not there now is "no longer found": a scan cannot say why it went.
import type { Report, ReportInput } from './build.ts';

export type ChangeKind = 'gone' | 'fewer' | 'new' | 'more' | 'same';
export type Changes = {
  since: string;
  /** Pages opened both times. */
  pages: number;
  /** Whether both scans ran the same checks. */
  sameChecks: boolean;
  problems: { kind: ChangeKind; rule: string; title: string; before: number; now: number }[];
};
const ORDER: ChangeKind[] = ['gone', 'fewer', 'new', 'more', 'same'];

const kindOf = (before: number, now: number): ChangeKind => {
  if (now === 0) return 'gone';
  if (before === 0) return 'new';
  return now < before ? 'fewer' : now > before ? 'more' : 'same';
};

export function changesOf(
  input: ReportInput,
  groupsOf: (i: ReportInput) => Report['groups'],
): Changes | null {
  const { previous } = input;
  if (!previous) return null;
  const opened = (pages: ReportInput['pages']) =>
    pages.flatMap((p) => (p.error === null ? [p.url] : []));
  const earlier = new Set(opened(previous.pages));
  const both = new Set(opened(input.pages).filter((url) => earlier.has(url)));
  if (both.size === 0) return null;

  const on = (i: Pick<ReportInput, 'issues' | 'titles' | 'headings'>) =>
    groupsOf({
      siteUrl: input.siteUrl,
      scannedAt: input.scannedAt,
      pages: [],
      issues: i.issues.filter((x) => both.has(x.pageUrl)),
      titles: (i.titles ?? []).filter((x) => both.has(x.pageUrl)),
      headings: (i.headings ?? []).filter((x) => both.has(x.pageUrl)),
    });
  const [was, is] = [on(previous), on(input)];
  const count = (groups: Report['groups'], rule: string) =>
    groups.find((g) => g.rule === rule)?.count ?? 0;
  const titles = new Map([...was, ...is].map((g) => [g.rule, g.title]));
  const problems = [...titles].map(([rule, title]) => {
    const [before, now] = [count(was, rule), count(is, rule)];
    return { kind: kindOf(before, now), rule, title, before, now };
  });
  problems.sort(
    (a, b) =>
      ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) ||
      Math.max(b.before, b.now) - Math.max(a.before, a.now),
  );
  const { scannedAt, sameChecks } = previous;
  return { since: scannedAt, pages: both.size, sameChecks, problems };
}
