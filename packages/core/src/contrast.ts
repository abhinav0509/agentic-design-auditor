// Colour maths for weak contrast (FR-18, docs/plans/contrast-fix.md): the WCAG ratio, and the nearest
// shade of the same colour that passes. OKLCH keeps the hue steady while the lightness moves.
type Triple = [number, number, number];
export type Oklch = { l: number; c: number; h: number };

const HEX = /^#[0-9a-f]{6}$/i;
const STEP = 0.002;
/** A little above the limit, so rounding cannot fail it. */
const MARGIN = 0.01;
/** Below this chroma a colour reads as grey, and its hue means nothing. */
const GREY = 0.02;
const SAME_HUE_DEGREES = 10;

/** #rrggbb as linear light, 0 to 1 a channel. */
const linear = (hex: string): Triple => {
  const channel = (at: number) => {
    const v = parseInt(hex.slice(at, at + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
};

const luminance = (hex: string) => {
  const [r, g, b] = linear(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/**
 * The least and the most the contrast can be under a layer that moves each colour by up to `haze`,
 * 0 to 1, towards black or white (D-113). haze.ts does the same sums inside a page.
 */
export function contrastRange(a: string, b: string, haze: number): [number, number] {
  const moved = (hex: string, to: number) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const v = (parseInt(hex.slice(i, i + 2), 16) * (1 - haze) + to * haze) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }) as Triple;
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl + 0.05;
  };
  const [light, dark] = luminance(a) >= luminance(b) ? [a, b] : [b, a];
  return [Math.max(1, moved(light, 0) / moved(dark, 255)), moved(light, 255) / moved(dark, 0)];
}

// The OKLab matrices are Björn Ottosson's: https://bottosson.github.io/posts/oklab/
export function toOklch(hex: string): Oklch {
  const [r, g, b] = linear(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(A, B),
    h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360,
  };
}

/** The colour as #rrggbb, less vivid where a screen cannot show it that vivid at that lightness. */
function toHex({ l, c, h }: Oklch): string {
  const A = c * Math.cos((h * Math.PI) / 180);
  const B = c * Math.sin((h * Math.PI) / 180);
  const x = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const y = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const z = (l - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const rgb = [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ];
  if (c > 0.0001 && rgb.some((v) => v < -0.0005 || v > 1.0005)) return toHex({ l, c: c * 0.97, h });
  const byte = (v: number) => {
    const u = Math.min(1, Math.max(0, v));
    const s = u <= 0.0031308 ? 12.92 * u : 1.055 * u ** (1 / 2.4) - 0.055;
    return Math.round(s * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${rgb.map(byte).join('')}`;
}

/** The same colour to the eye, lighter or darker: near the same hue, and not washed out to grey. */
function sameFamily(a: Oklch, b: Oklch): boolean {
  if (a.c < GREY || b.c < GREY) return a.c < GREY && b.c < GREY;
  const gap = Math.abs(a.h - b.h);
  return Math.min(gap, 360 - gap) <= SAME_HUE_DEGREES && b.c >= a.c / 2;
}

/**
 * The nearest shade of `text` that reaches `needed` on every background, or null when none does.
 * A passing shade of the same colour that the site already uses comes first. Colours come from the
 * scanned page, so anything but #rrggbb is refused (NFR-02).
 */
export function nearestPassing({
  text,
  backgrounds,
  needed,
  siteColors = [],
  haze = 0,
}: {
  text: string;
  backgrounds: string[];
  needed: number;
  siteColors?: string[];
  /** A see-through layer over the text: how far it can move a colour, 0 to 1. */
  haze?: number;
}): string | null {
  if (backgrounds.length === 0 || ![text, ...backgrounds].every((c) => HEX.test(c))) return null;
  const passes = (c: string, limit: number) =>
    backgrounds.every((b) => (haze ? contrastRange(c, b, haze)[0] : contrastRatio(c, b)) >= limit);
  if (passes(text, needed)) return text;

  const from = toOklch(text);
  const away = (c: string) => Math.abs(toOklch(c).l - from.l);
  const [own] = siteColors
    .filter((c) => HEX.test(c) && sameFamily(from, toOklch(c)) && passes(c, needed + MARGIN))
    .sort((a, b) => away(a) - away(b));
  if (own !== undefined) return own;

  for (let d = STEP; d <= 1; d += STEP)
    for (const l of [from.l - d, from.l + d]) {
      if (l < 0 || l > 1) continue;
      const shade = toHex({ ...from, l });
      if (passes(shade, needed + MARGIN)) return shade;
    }
  return null;
}
