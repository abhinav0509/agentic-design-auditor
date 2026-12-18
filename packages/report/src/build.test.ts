import { describe, expect, it } from 'vitest';
import { buildReport, type ReportInput } from './build.ts';

const SITE = 'https://acme.test/';
const issue = (o: Partial<ReportInput['issues'][number]>): ReportInput['issues'][number] => ({
  pageUrl: SITE,
  ruleId: 'link-name',
  actionable: false,
  impact: 'serious',
  selector: 'a',
  html: '<a href="/x"></a>',
  help: 'Links must have discernible text',
  tags: ['cat.name-role-value', 'wcag2a', 'wcag244', 'wcag412'],
  crop: null,
  ...o,
});
const input = (o: Partial<ReportInput> = {}): ReportInput => ({
  siteUrl: SITE,
  scannedAt: '2026-11-15T10:00:00.000Z',
  pages: [
    { url: SITE, error: null },
    { url: 'https://acme.test/about', error: null },
  ],
  issues: [],
  ...o,
});

describe('buildReport', () => {
  it('FR-29: groups issues by rule, most severe first, each with its pages, elements and crops', () => {
    const r = buildReport(
      input({
        issues: [
          issue({
            ruleId: 'region',
            impact: 'moderate',
            help: 'All page content should be contained by landmarks',
            tags: ['best-practice'],
            selector: 'h1',
            html: '<h1>Hi</h1>',
          }),
          issue({ crop: 'blob://sha256/' + 'a'.repeat(64) + '.png' }),
          issue({ pageUrl: 'https://acme.test/about', selector: 'footer a' }),
        ],
      }),
    );

    expect(r.groups.map((g) => [g.rule, g.count])).toEqual([
      ['link-name', 2],
      ['region', 1],
    ]);
    expect(r.groups[0]).toMatchObject({
      title: 'Links need words that say where they go',
      impact: 'serious',
      kind: 'wcag',
      refs: ['WCAG 2.4.4', 'WCAG 4.1.2'],
      fixable: false,
    });
    expect(r.groups[0]?.instances[0]).toEqual({
      pageUrl: SITE,
      selector: 'a',
      html: '<a href="/x"></a>',
      crop: 'blob://sha256/' + 'a'.repeat(64) + '.png',
    });
    expect(r.groups[1]).toMatchObject({ kind: 'best-practice', refs: [] });
  });

  it('FR-29: the rules Beacon fixes carry their own title and WCAG references, and say they are fixable', () => {
    const r = buildReport(
      input({
        issues: [
          issue({
            ruleId: 'image-alt',
            actionable: true,
            impact: 'critical',
            help: null,
            tags: [],
            selector: 'img',
            html: '<img src="a.jpg">',
          }),
        ],
      }),
    );

    expect(r.groups[0]).toMatchObject({
      rule: 'image-alt',
      title: 'Images need a text alternative',
      kind: 'wcag',
      refs: ['WCAG 1.1.1'],
      fixable: true,
    });
  });

  it('FR-34: the two name rules are fixable, in plain words, with their WCAG references (D-092)', () => {
    const group = (ruleId: string) =>
      buildReport(
        input({
          issues: [
            issue({
              ruleId,
              actionable: true,
              impact: 'serious',
              help: null,
              tags: [],
              selector: 'a',
              html: '<a href="/" aria-label="Home page">Fern</a>',
            }),
          ],
        }),
      ).groups[0];

    expect(group('label-content-name-mismatch')).toMatchObject({
      title: 'The spoken name leaves out the words on screen',
      refs: ['WCAG 2.5.3'],
      fixable: true,
    });
    expect(group('aria-prohibited-attr')).toMatchObject({
      title: 'A name is given to an item that cannot have one',
      refs: ['WCAG 4.1.2'],
      fixable: true,
    });
  });

  it('FR-17: totals count every element by impact, and pages scanned and not scanned', () => {
    const r = buildReport(
      input({
        pages: [
          { url: SITE, error: null },
          { url: 'https://acme.test/admin', error: 'URL_NOT_ALLOWED' },
          { url: 'https://acme.test/slow', error: 'SCAN_FAILED' },
        ],
        issues: [
          issue({}),
          issue({ selector: 'nav a' }),
          issue({ ruleId: 'image-alt', impact: 'critical', actionable: true }),
        ],
      }),
    );

    expect(r.totals).toEqual({
      issues: 3,
      byImpact: { critical: 1, serious: 2, moderate: 0, minor: 0 },
      pagesScanned: 1,
      pagesNotScanned: 2,
    });
    expect(r.notScanned).toEqual([
      {
        url: 'https://acme.test/admin',
        reason: 'The address is private or not allowed, so it was not opened.',
      },
      { url: 'https://acme.test/slow', reason: 'The page could not be loaded.' },
    ]);
  });

  it('FR-17: says plainly what automated checks did not cover', () => {
    const r = buildReport(input());

    expect(r.coverage.notChecked.join(' ')).toMatch(/keyboard/i);
    expect(r.coverage.notChecked.join(' ')).toMatch(/screen reader/i);
    expect(r.coverage.notChecked.join(' ')).toMatch(/log ?in/i);
    expect(r.coverage.summary).toMatch(/human/i);
  });
});

describe('buildReport: agent review', () => {
  const flag = (o: Partial<NonNullable<ReportInput['reviewFlags']>[number]> = {}) => ({
    pageUrl: SITE,
    candidate: 'link' as const,
    kind: 'vague_link' as const,
    selector: 'a',
    text: 'click here',
    reason: 'It does not say where it goes.',
    suggestion: 'See workshop prices',
    crop: null,
    ...o,
  });

  it('FR-29: lists each flag with a plain title, the text as found, the reason and the suggestion', () => {
    const r = buildReport(
      input({
        reviewedPages: [SITE, 'https://acme.test/about'],
        reviewFlags: [
          flag(),
          flag({
            candidate: 'image',
            kind: 'unhelpful_alt',
            selector: 'img',
            text: 'IMG_1.jpg',
            suggestion: 'Potter at the wheel',
            crop: `blob://sha256/${'c'.repeat(64)}.png`,
          }),
        ],
      }),
    );

    expect(r.review).toEqual({
      reviewedPages: 2,
      notReviewed: [],
      flags: [
        {
          pageUrl: SITE,
          title: 'Link text that does not say where it goes',
          label: 'Link text',
          current: 'click here',
          reason: 'It does not say where it goes.',
          suggestion: 'See workshop prices',
          crop: null,
        },
        {
          pageUrl: SITE,
          title: 'Alt text that does not describe the image',
          label: 'Alt text',
          current: 'IMG_1.jpg',
          reason: 'It does not say where it goes.',
          suggestion: 'Potter at the wheel',
          crop: `blob://sha256/${'c'.repeat(64)}.png`,
        },
      ],
    });
  });

  it('FR-29: names scanned pages the review did not finish on, and is absent when no review ran', () => {
    expect(buildReport(input({ reviewedPages: [SITE], reviewFlags: [] })).review).toEqual({
      reviewedPages: 1,
      notReviewed: ['https://acme.test/about'],
      flags: [],
    });
    expect(buildReport(input()).review).toBeNull();
  });
});

describe('buildReport: one cause, one entry (D-085)', () => {
  const broken = (ruleId: string, selector: string, pageUrl = SITE) =>
    issue({ ruleId, selector, pageUrl, impact: 'serious', help: 'axe words', tags: ['wcag131'] });

  it('FR-29: the four rules a badly built menu breaks read as one problem', () => {
    const r = buildReport(
      input({
        issues: [
          broken('list', 'ul'),
          { ...broken('aria-required-parent', 'li'), impact: 'critical' },
          broken('listitem', 'ol > li'),
          broken('aria-required-children', 'nav > ul'),
          issue({}),
        ],
      }),
    );

    expect(r.groups).toHaveLength(2);
    expect(r.groups[0]).toMatchObject({
      title: 'Menus and lists are not put together properly',
      impact: 'critical',
      refs: ['WCAG 1.3.1'],
      count: 4,
    });
  });

  it('FR-29: an element that breaks two rules of one cause is counted once', () => {
    const r = buildReport(
      input({ issues: [broken('listitem', 'li'), broken('aria-required-parent', 'li')] }),
    );

    expect(r.groups[0]?.count).toBe(1);
  });

  it('FR-29: an element that repeats on other pages is listed once, with its pages', () => {
    const about = 'https://acme.test/about';
    const r = buildReport(
      input({
        issues: [
          issue({ selector: 'nav a' }),
          issue({ selector: 'nav a', pageUrl: about }),
          issue({ selector: 'footer a' }),
        ],
      }),
    );

    expect(r.groups[0]?.count).toBe(3);
    expect(r.groups[0]?.elements.map((e) => [e.selector, e.pages])).toEqual([
      ['nav a', [SITE, about]],
      ['footer a', [SITE]],
    ]);
  });

  it('FR-29: weak contrast is counted by pair of colours, most used first', () => {
    const faint = (selector: string, bg: string, ratio: number) =>
      issue({
        ruleId: 'color-contrast',
        selector,
        colors: { text: '#3776ab', background: bg, ratio, needed: 4.5 },
      });
    const r = buildReport(
      input({
        issues: [
          faint('p', '#e6e8ea', 3.93),
          faint('a', '#f2f4f6', 4.38),
          faint('b', '#f2f4f6', 4.38),
          issue({ ruleId: 'color-contrast', selector: 'i' }),
        ],
      }),
    );

    expect(r.groups).toHaveLength(1);
    expect(r.groups[0]?.colors).toEqual([
      { text: '#3776ab', background: '#f2f4f6', ratio: 4.38, needed: 4.5, count: 2 },
      { text: '#3776ab', background: '#e6e8ea', ratio: 3.93, needed: 4.5, count: 1 },
    ]);
  });

  it('FR-17: a problem says what it means for people; a rule we do not know keeps its own words', () => {
    const r = buildReport(
      input({
        issues: [
          issue({
            ruleId: 'tabindex',
            help: 'Elements should not have tabindex greater than zero',
          }),
          issue({ ruleId: 'brand-new-rule', help: 'A rule axe added last week' }),
        ],
      }),
    );

    const by = Object.fromEntries(r.groups.map((g) => [g.rule, g]));
    expect(by['tabindex']?.title).toBe('The Tab key jumps around the page');
    expect(by['tabindex']?.why).toMatch(/keyboard/);
    expect(by['brand-new-rule']).toMatchObject({ title: 'A rule axe added last week', why: null });
  });
});
