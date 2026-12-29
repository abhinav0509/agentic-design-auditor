// Colour maths for weak contrast (FR-18, docs/plans/contrast-fix.md step 1): the nearest shade of
// the same colour that people can read. Plain arithmetic, so the same input gives the same colour.
import { describe, expect, it } from 'vitest';
import { contrastRange, contrastRatio, nearestPassing, toOklch } from './contrast.ts';

const CLAY = '#a8643a';
const PAPER = '#f6f1e8';
const pick = (text: string, backgrounds: string[], needed = 4.5, siteColors: string[] = []) =>
  nearestPassing({ text, backgrounds, needed, siteColors });
/** The distance between two hues, in degrees. */
const hueGap = (a: string, b: string) => {
  const d = Math.abs(toOklch(a).h - toOklch(b).h) % 360;
  return Math.min(d, 360 - d);
};

describe('contrastRatio', () => {
  it('FR-18: gives the WCAG ratio, whichever colour comes first', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
    expect(contrastRatio(CLAY, PAPER)).toBeCloseTo(4.1, 2);
  });
});

describe('nearestPassing', () => {
  it('FR-18: darkens the sample shop’s clay just enough, and it stays clay', () => {
    const shade = pick(CLAY, [PAPER]) ?? '';
    expect(shade).toMatch(/^#[0-9a-f]{6}$/);
    const ratio = contrastRatio(shade, PAPER);
    expect(ratio).toBeGreaterThan(4.5);
    expect(ratio).toBeLessThan(4.6);
    expect(hueGap(shade, CLAY)).toBeLessThan(2);
  });

  it('FR-18: lightens text on a dark background', () => {
    const shade = pick('#5a6b8c', ['#101418']) ?? '';
    expect(contrastRatio(shade, '#101418')).toBeGreaterThan(4.5);
    expect(toOklch(shade).l).toBeGreaterThan(toOklch('#5a6b8c').l);
    expect(hueGap(shade, '#5a6b8c')).toBeLessThan(2);
  });

  it('FR-18: large text needs only 3 to 1, so it changes less', () => {
    const text = '#c98a5e';
    const large = pick(text, [PAPER], 3) ?? '';
    const small = pick(text, [PAPER], 4.5) ?? '';
    expect(contrastRatio(large, PAPER)).toBeGreaterThan(3);
    expect(contrastRatio(large, PAPER)).toBeLessThan(3.1);
    expect(toOklch(large).l).toBeGreaterThan(toOklch(small).l);
  });

  it('FR-18: one colour has to pass on every background it is used on', () => {
    const shade = pick(CLAY, [PAPER, '#e4d9c6']) ?? '';
    expect(contrastRatio(shade, PAPER)).toBeGreaterThan(4.5);
    expect(contrastRatio(shade, '#e4d9c6')).toBeGreaterThan(4.5);
  });

  it('FR-18: no shade passes on both black and white, so there is no suggestion', () => {
    expect(pick('#777777', ['#000000', '#ffffff'], 7)).toBeNull();
  });

  it('FR-18: text that already passes keeps its colour', () => {
    expect(pick('#222222', ['#ffffff'])).toBe('#222222');
  });

  it('FR-18: a passing shade of the same colour the site already uses comes first', () => {
    expect(pick(CLAY, [PAPER], 4.5, ['#8f5229'])).toBe('#8f5229');
  });

  it('FR-18: a site colour of another family, near black or too faint is never picked', () => {
    const own = pick(CLAY, [PAPER]);
    expect(pick(CLAY, [PAPER], 4.5, ['#555555', '#2a1a10', '#1d4e89', '#b06a3f'])).toBe(own);
  });

  it('FR-18: a grey stays grey', () => {
    const shade = pick('#999999', ['#ffffff'], 4.5, ['#8f5229']) ?? '';
    expect(toOklch(shade).c).toBeLessThan(0.005);
    expect(contrastRatio(shade, '#ffffff')).toBeGreaterThan(4.5);
  });

  it('NFR-02: anything but a six-digit hex gives no suggestion, since colours come from the page', () => {
    expect(pick('red;}', [PAPER])).toBeNull();
    expect(pick(CLAY, ['url(x)'])).toBeNull();
    expect(pick(CLAY, [])).toBeNull();
    expect(pick(CLAY, [PAPER], 4.5, ['red;}'])).toBe(pick(CLAY, [PAPER]));
  });

  it('FR-18: under a faint layer the shade still passes at the layer’s worst (D-113)', () => {
    const plain = nearestPassing({ text: '#888888', backgrounds: ['#f5f5f5'], needed: 4.5 }) ?? '';
    const hazy =
      nearestPassing({ text: '#888888', backgrounds: ['#f5f5f5'], needed: 4.5, haze: 0.04 }) ?? '';
    expect(contrastRange(plain, '#f5f5f5', 0.04)[0]).toBeLessThan(4.5);
    expect(contrastRange(hazy, '#f5f5f5', 0.04)[0]).toBeGreaterThanOrEqual(4.5);
    expect(contrastRange('#888888', '#f5f5f5', 0)).toEqual(
      Array(2).fill(contrastRatio('#888888', '#f5f5f5')),
    );
  });
});
