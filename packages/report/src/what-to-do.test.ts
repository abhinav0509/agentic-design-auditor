// What to change, for each problem (FR-44), and pages that share a title (FR-45). The first pilot's owner
// had no code connected, so a report that only names problems left all the work to them (D-114).
import { contrastRange, contrastRatio } from '@beacon/core';
import { describe, expect, it } from 'vitest';
import { buildReport, type ReportInput } from './build.ts';
import { renderReport } from './render.ts';

const SITE = 'https://acme.test/';
type Issue = ReportInput['issues'][number];
const issue = (o: Partial<Issue>): Issue => ({
  pageUrl: SITE,
  ruleId: 'region',
  actionable: false,
  impact: 'moderate',
  selector: 'div',
  html: '<div>',
  help: 'help',
  tags: [],
  crop: null,
  ...o,
});
const input = (o: Partial<ReportInput>): ReportInput => ({
  siteUrl: SITE,
  scannedAt: '2026-12-29T10:00:00.000Z',
  pages: [SITE, `${SITE}mug`, `${SITE}jar`].map((url) => ({ url, error: null })),
  issues: [],
  ...o,
});
const html = (i: ReportInput) =>
  renderReport(buildReport(i), {
    siteUrl: SITE,
    scannedAt: i.scannedAt,
    expiresAt: '2027-01-12T10:00:00.000Z',
    cropUrl: (r) => r,
  });
const faint = (text: string, background: string, haze?: number, selector = text + background) =>
  issue({
    ruleId: 'color-contrast',
    impact: 'serious',
    selector,
    colors: { text, background, ratio: 3, needed: 4.5, ...(haze ? { haze } : {}) },
  });

describe('what to do about a problem', () => {
  it('FR-44: faint text gets a shade that passes, for each pair of colours', () => {
    const [g] = buildReport(input({ issues: [faint('#888888', '#f5f5f5')] })).groups;
    const use = g?.shades[0]?.use ?? '';
    expect(contrastRatio(use, '#f5f5f5')).toBeGreaterThanOrEqual(4.5);
    expect(html(input({ issues: [faint('#888888', '#f5f5f5')] }))).toContain(
      `Use <code>${use}</code>`,
    );
  });

  it('FR-44: one shade for all the backgrounds of a colour, and strong enough under a faint layer', () => {
    const issues = [faint('#888888', '#f5f5f5', 0.04), faint('#888888', '#ffffff')];
    const uses = buildReport(input({ issues })).groups[0]?.shades.map((c) => c.use) ?? [];
    expect(new Set(uses).size).toBe(1);
    expect(contrastRange(uses[0] ?? '', '#f5f5f5', 0.04)[0]).toBeGreaterThanOrEqual(4.5);
  });

  it('FR-44: a shade Tenji tested comes before one it only worked out', () => {
    const before = { text: '#888888', background: '#f5f5f5', ratio: 3.2, needed: 4.5 };
    const preview = {
      pageUrl: SITE,
      ruleId: 'color-contrast',
      title: 't',
      rationale: 'r',
      before: 'a',
      after: 'b',
      announcedBefore: null,
      announcedAfter: null,
      verified: true,
      crop: null,
      colour: { before, after: '#555555', beforeCrop: null },
    };
    const r = buildReport(input({ issues: [faint('#888888', '#f5f5f5')], previews: [preview] }));
    expect(r.groups[0]?.shades[0]?.use).toBe('#555555');
  });

  it('FR-44: says so when no shade of a colour passes on all its backgrounds', () => {
    const issues = [faint('#888888', '#777777'), faint('#888888', '#787878')];
    const page = html(
      input({ issues: [...issues, faint('#888888', '#ffffff'), faint('#888888', '#000000')] }),
    );
    expect(page).toContain('No one shade works on every background it sits on');
  });

  it('FR-44: light text that would have to turn dark keeps its colour, and the background moves', () => {
    const issues = [faint('#ffffff', '#d74949')];
    const [shade] = buildReport(input({ issues })).groups[0]?.shades ?? [];
    expect(shade?.use).toBeNull();
    expect(contrastRatio('#ffffff', shade?.background ?? '')).toBeGreaterThanOrEqual(4.5);
    expect(html(input({ issues }))).toContain(
      `Keep the text, and make the background <code>${shade?.background ?? ''}</code>`,
    );
  });

  it.each([
    [3, false],
    [4, true],
  ])('FR-44: %i elements left for a person, folded away: %s', (n, folded) => {
    const left = Array.from({ length: n }, (_, i) => ({
      pageUrl: SITE,
      ruleId: 'color-contrast',
      selector: `#t${String(i)}`,
      html: '<p>',
      reason: 'colour_line' as const,
      note: 'inline_style',
    }));
    const page = html(input({ issues: [faint('#888888', '#f5f5f5')], left }));
    expect(page.includes(`Show the ${String(n)} elements and why`)).toBe(folded);
    expect(page.match(/<li>On [^]*?#t\d/g)).toHaveLength(n);
  });

  it('FR-44: a field with only a hint gets its label written out', () => {
    const field = (attrs: string) =>
      issue({
        ruleId: 'hint-as-label',
        impact: 'serious',
        selector: attrs,
        html: `<input ${attrs}>`,
      });
    const page = html(
      input({
        issues: [
          field('placeholder="Your name" type="text" name="who"'),
          field('id="mail" placeholder="Tom &amp; Ana’s email"'),
          field('placeholder="&lt;b&gt;"'),
        ],
      }),
    );
    expect(page).toContain('&lt;label for=&quot;who&quot;&gt;Your name&lt;/label&gt;');
    expect(page).toContain(
      '&lt;label for=&quot;mail&quot;&gt;Tom &amp;amp; Ana’s email&lt;/label&gt;',
    );
    expect(page).toContain('&lt;label for=&quot;field-3&quot;&gt;&amp;lt;b&amp;gt;&lt;/label&gt;');
  });

  it('FR-44: a skipped level says which heading to change, and to what', () => {
    const headings = [
      {
        pageUrl: `${SITE}mug`,
        headings: [
          { level: 1, text: 'Mug' },
          { level: 4, text: 'Glaze <b>' },
        ],
      },
    ];
    const page = html(input({ headings, issues: [issue({ ruleId: 'heading-order' })] }));
    expect(page).toContain('Make “Glaze &lt;b&gt;” a level 2 heading, not level 4');
  });

  it('FR-44: content outside a main part that is missing is one problem, not many', () => {
    const issues = [
      issue({ ruleId: 'landmark-one-main', selector: 'html' }),
      ...['#a', '#b'].map((selector) => issue({ selector })),
      issue({ selector: '#c', pageUrl: `${SITE}mug` }), // this page has a main part
    ];
    const r = buildReport(input({ issues }));
    expect(r.groups.map((g) => [g.rule, g.count])).toEqual([
      ['landmark-one-main', 1],
      ['region', 1],
    ]);
    expect(r.totals.issues).toBe(2);
    const page = html(input({ issues }));
    expect(page).toContain('&lt;main&gt;');
    expect(page).toContain('2 parts of these pages');
  });

  it.each([
    'words-cut-off',
    'page-scrolls-sideways',
    'target-size',
    'page-has-heading-one',
    'image-alt',
    'label',
    'link-name',
    'button-name',
    'html-has-lang',
    'focus-not-visible',
    'control-not-reachable',
    'keyboard-trap',
    'color-contrast-dark',
  ])('FR-44: %s has something to do', (ruleId) => {
    expect(html(input({ issues: [issue({ ruleId })] }))).toContain('What to do:');
  });
});

describe('page titles', () => {
  const titled = (titles: string[], firsts: string[]) =>
    input({
      titles: titles.map((title, i) => ({
        pageUrl: [SITE, `${SITE}mug`, `${SITE}jar`][i] ?? '',
        title,
      })),
      headings: firsts.map((text, i) => ({
        pageUrl: [SITE, `${SITE}mug`, `${SITE}jar`][i] ?? '',
        headings: [{ level: 1, text }],
      })),
    });

  it('FR-45: different pages with one title are a problem, with a title for each', () => {
    const i = titled(Array(3).fill('Fern &amp; Clay | Shop') as string[], [
      'Welcome',
      'Blue mug',
      'Jar',
    ]);
    const [g] = buildReport(i).groups;
    expect([g?.rule, g?.count, g?.refs]).toEqual(['page-title-repeated', 3, ['WCAG 2.4.2']]);
    expect(html(i)).toContain('Blue mug | Fern &amp;amp; Clay');
  });

  it.each([
    ['each page has its own', ['Home', 'Mug', 'Jar'], ['a', 'b', 'c']],
    ['the pages show the same thing', ['Shop', 'Shop', 'Jar'], ['Soon', 'Soon', 'Jar']],
    ['there is no title, which is another problem', ['', '', ''], ['a', 'b', 'c']],
  ])('FR-45: says nothing when %s', (_why, titles, firsts) => {
    expect(buildReport(titled(titles, firsts)).groups).toEqual([]);
  });

  it('FR-45: gives no example title that two pages would share again', () => {
    const page = html(titled(['Shop', 'Shop', 'Shop'], ['Welcome', 'Soon', 'Soon']));
    expect(page).not.toContain('Soon | Shop');
    expect(page).toContain('What to do:');
  });
});
