// What changed since the last scan (FR-48, D-116). A scan proves only what it finds: a problem can be
// "no longer found", never "fixed", and only on pages that both scans opened.
import { describe, expect, it } from 'vitest';
import { buildReport, type ReportInput } from './build.ts';
import { renderReport } from './render.ts';

const SITE = 'https://acme.test/';
const issue = (ruleId: string, n = 1, page = ''): ReportInput['issues'] =>
  Array.from({ length: n }, (_, i) => ({
    pageUrl: SITE + page,
    ruleId,
    actionable: false,
    impact: 'serious',
    selector: `#${ruleId}-${String(i)}`,
    html: `<i id="${String(i)}">`,
    help: 'help',
    tags: [],
    crop: null,
  }));
const page = (path: string, error: string | null = null) => ({ url: SITE + path, error });
const input = (o: Partial<ReportInput>): ReportInput => ({
  siteUrl: SITE,
  scannedAt: '2026-12-30T10:00:00.000Z',
  pages: [page(''), page('mug')],
  issues: [],
  ...o,
});
const last = (issues: ReportInput['issues'], o = {}) => ({
  scannedAt: '2026-12-01T10:00:00.000Z',
  pages: [page(''), page('mug')],
  issues,
  sameChecks: true,
  ...o,
});
const changes = (i: ReportInput) =>
  buildReport(i).changes?.problems.map((c) => [c.kind, c.rule, c.before, c.now]);
const html = (i: ReportInput) =>
  renderReport(buildReport(i), {
    siteUrl: SITE,
    scannedAt: i.scannedAt,
    expiresAt: '2027-01-12T10:00:00.000Z',
    cropUrl: (r) => r,
  });

describe('what changed since the last scan', () => {
  it('FR-48: sorts each problem into gone, fewer, same, more and new', () => {
    const i = input({
      previous: last([
        ...issue('image-alt', 4),
        ...issue('label', 3),
        ...issue('region', 2),
        ...issue('link-name', 1),
      ]),
      issues: [
        ...issue('label', 1),
        ...issue('region', 2),
        ...issue('link-name', 2),
        ...issue('target-size', 1),
      ],
    });
    expect(changes(i)).toEqual([
      ['gone', 'image-alt', 4, 0],
      ['fewer', 'label', 3, 1],
      ['new', 'target-size', 0, 1],
      ['more', 'link-name', 1, 2],
      ['same', 'region', 2, 2],
    ]);
  });

  it('FR-48: a page that did not open this time cannot make a problem look gone', () => {
    const i = input({
      previous: last([...issue('image-alt', 2, 'mug'), ...issue('label', 1)]),
      pages: [page(''), page('mug', 'timeout')],
      issues: issue('label', 1),
    });
    expect(changes(i)).toEqual([['same', 'label', 1, 1]]);
    expect(html(i)).toContain('1 page was opened both times');
  });

  it('FR-48: a page that is new this time does not make a problem look new', () => {
    const i = input({
      previous: last([], { pages: [page('')] }),
      issues: issue('label', 2, 'mug'),
    });
    expect(changes(i)).toEqual([]);
  });

  it('FR-48: says nothing without an earlier scan, or without a page in common', () => {
    expect(buildReport(input({})).changes).toBeNull();
    expect(buildReport(input({ previous: last([], { pages: [page('old')] }) })).changes).toBeNull();
    expect(html(input({}))).not.toContain('Since the last scan');
  });

  it('FR-48: reads in words, and never claims a fix', () => {
    const i = input({
      previous: last([...issue('image-alt', 4), ...issue('label', 3)]),
      issues: issue('label', 1),
    });
    const out = html(i);
    expect(out).toContain('Since the last scan on 1 December 2026');
    expect(out).toContain('No longer found');
    expect(out).toContain('3 before, 1 now');
    const section = /<section aria-labelledby="changes"[^]*?<\/section>/.exec(out)?.[0] ?? '';
    expect(section).not.toMatch(/fixed|solved|compliant/i);
  });

  it('FR-48: when Tenji has changed since, a new problem may be new only to Tenji', () => {
    const note = 'Tenji has changed since the last scan';
    const i = (sameChecks: boolean) =>
      input({ previous: last([], { sameChecks }), issues: issue('label') });
    expect(html(i(false))).toContain(note);
    expect(html(i(true))).not.toContain(note);
  });
});
