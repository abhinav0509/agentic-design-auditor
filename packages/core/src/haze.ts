/// <reference lib="dom" />
// Text under a faint see-through layer, such as a paper texture drawn with ::after (FR-18, D-113). axe
// gives up on all of it. A layer this faint moves a colour by a known, small amount, so the contrast has
// a best and a worst case: text that fails at its best is a problem, and text that passes at its worst
// is fine. Only what lies between, or under any other kind of layer, stays undecided.

/** The part of the page's axe this wraps. core does not depend on axe. */
type AxeNode = {
  element?: Element;
  any: { data: unknown; message: string }[];
};
type Rule = { id: string; nodes: AxeNode[] };
type Results = { violations: Rule[]; passes: Rule[]; incomplete: Rule[] };
type Axe = { run: (context: unknown, options?: object) => Promise<Results> };

/**
 * Runs in the page, right after axe is loaded: axe.run then judges text through faint layers. Each such
 * text carries `haze` in its data: how far the layer can move a colour, 0 to 1.
 */
export function seeThroughHaze(): void {
  const FAINT = 0.05;
  const { axe } = window as unknown as { axe: Axe };
  const run = axe.run.bind(axe);

  /** The most a layer covers, 0 to 1; null when that cannot be told. */
  const strengthOf = (s: CSSStyleDeclaration): number | null => {
    const image = s.backgroundImage;
    if (
      s.mixBlendMode !== 'normal' ||
      s.filter !== 'none' ||
      s.backdropFilter !== 'none' ||
      s.boxShadow !== 'none' ||
      (image !== 'none' && !/^[a-z-]+-gradient\(/.test(image))
    )
      return null;
    let clear = 1;
    for (const part of [
      s.backgroundColor,
      ...(image === 'none' ? [] : image.split(/, (?=[a-z-]+-gradient\()/)),
    ]) {
      if (/url\(|color\(|color-mix|lab\(|lch\(|image/i.test(part)) return null;
      const alphas = Array.from(part.matchAll(/rgba?\(([^)]*)\)/g), ([, c = '']) =>
        Number(c.split(',')[3] ?? 1),
      );
      if (!alphas.length || alphas.some(Number.isNaN)) return null;
      clear *= 1 - Math.max(...alphas);
    }
    return (1 - clear) * Number(s.opacity);
  };

  const pathOf = (el: Element) => {
    const parts: string[] = [];
    for (let e = el; e.parentElement; e = e.parentElement)
      parts.unshift(`:nth-child(${String(Array.from(e.parentElement.children).indexOf(e) + 1)})`);
    return [':root', ...parts].join('>');
  };

  // The same sums as contrast.ts, which cannot be reached from inside the page.
  const luminance = (rgb: number[]) => {
    const [r = 0, g = 0, b = 0] = rgb.map((v) =>
      v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const range = (a: string, b: string, haze: number) => {
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const moved = (c: number[], to: number) => luminance(c.map((v) => v * (1 - haze) + to * haze));
    const [light, dark] = [rgb(a), rgb(b)].sort((x, y) => luminance(y) - luminance(x));
    if (!light || !dark) return [1, 21] as const;
    const ratio = (x: number, y: number) => (x + 0.05) / (y + 0.05);
    return [
      Math.max(1, ratio(moved(light, 0), moved(dark, 255))),
      ratio(moved(light, 255), moved(dark, 0)),
    ] as const;
  };

  axe.run = async (context, options = {}) => {
    const layers = new Map<Element, number>();
    const css: string[] = [];
    for (const el of document.querySelectorAll('body, body *'))
      for (const pseudo of ['::before', '::after']) {
        const s = getComputedStyle(el, pseudo);
        if (s.content !== '""' || s.position !== 'absolute') continue;
        const strength = strengthOf(s);
        if (strength === null || strength === 0 || strength > FAINT) continue;
        layers.set(el, 1 - (1 - (layers.get(el) ?? 0)) * (1 - strength));
        css.push(
          `${pathOf(el)}${pseudo}{background:none!important;transition:none!important;animation:none!important}`,
        );
      }
    if (!layers.size) return run(context, options);

    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css.join('\n'));
    document.adoptedStyleSheets.push(sheet);
    let results: Results;
    try {
      results = await run(context, {
        ...options,
        elementRef: true,
        resultTypes: ['violations', 'passes', 'incomplete'],
      });
    } finally {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== sheet);
    }

    const hazeOver = (el: Element | undefined) => {
      let clear = 1;
      for (let e = el ?? null; e; e = e.parentElement) clear *= 1 - (layers.get(e) ?? 0);
      return 1 - clear;
    };
    for (const list of [results.violations, results.passes]) {
      const passes = list === results.passes;
      for (const rule of list.filter((r) => r.id === 'color-contrast')) {
        const unsure = rule.nodes.filter((n) => {
          const haze = hazeOver(n.element);
          const [first] = n.any;
          const data = (first?.data ?? {}) as Record<string, unknown>;
          const { fgColor: text, bgColor: background, shadowColor } = data;
          if (!first || haze === 0 || (passes && data['messageKey'] === 'hidden')) return false;
          if (typeof text === 'string' && typeof background === 'string' && !shadowColor) {
            const [worst, best] = range(text, background, haze);
            const needed = parseFloat(String(data['expectedContrastRatio']));
            data['haze'] = haze;
            if (passes ? worst >= needed : best < needed) return false;
          }
          first.message = 'A see-through layer covers it, and could make the difference';
          return true;
        });
        if (!unsure.length) continue;
        rule.nodes = rule.nodes.filter((n) => !unsure.includes(n));
        const open = results.incomplete.find((r) => r.id === rule.id);
        if (open) open.nodes.push(...unsure);
        else results.incomplete.push({ ...rule, nodes: unsure });
      }
    }
    for (const list of [results.violations, results.passes, results.incomplete]) {
      for (const n of list.flatMap((r) => r.nodes)) delete n.element; // it cannot leave the page
      for (let i = list.length - 1; i >= 0; i--) if (!list[i]?.nodes.length) list.splice(i, 1);
    }
    return results;
  };
}
