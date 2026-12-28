/// <reference lib="dom" />
// Which style sheet line sets a text's colour (FR-18, docs/plans/contrast-fix.md step 2). Chromium
// says which rules match an element, in cascade order, and where each declaration sits in its file.
// Anything whose line cannot be changed safely gets a reason to stop instead: it is only reported.
import type { CDPSession, Page } from 'playwright';

/** Zero-based positions as the browser counts them: UTF-16 units, a byte order mark left out. */
export type CssRange = {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
};
export type CauseStop =
  | 'conditional'
  | 'important'
  | 'inline_style'
  | 'not_found'
  | 'other_site'
  | 'see_through'
  | 'style_tag';
export type ColourCause =
  | {
      /** The style sheet's address. */
      sheet: string;
      /** The whole declaration, `color: value;`. */
      range: CssRange;
      value: string;
      /** The line styles a parent, so other text may share the colour. */
      inherited: boolean;
    }
  | { stop: CauseStop };

type Matched = Awaited<ReturnType<typeof matchedStyles>>;
type Rules = NonNullable<Matched['matchedCSSRules']>;
type Style = Rules[number]['rule']['style'];
type Declaration = Style['cssProperties'][number];
type Winner = { declaration: Declaration; style: Style; rule?: Rules[number]['rule'] };

const matchedStyles = (cdp: CDPSession, nodeId: number) =>
  cdp.send('CSS.getMatchedStylesForNode', { nodeId });

/** The `color` declaration that wins on one element: the last important one, else the last one. */
function winnerOf(inline: Style | undefined, matches: Rules | undefined): Winner | undefined {
  const colours = (style: Style, rule?: Rules[number]['rule']): Winner[] =>
    style.cssProperties
      .filter((d) => d.name === 'color' && d.range && !d.disabled && d.parsedOk !== false)
      .map((declaration) => ({ declaration, style, ...(rule ? { rule } : {}) }));
  const all = [
    ...(matches ?? []).flatMap((m) => colours(m.rule.style, m.rule)),
    ...(inline ? colours(inline) : []),
  ];
  return all.findLast((w) => w.declaration.important) ?? all.at(-1);
}

const TAKES_PARENTS = /^(?:inherit|unset|currentcolor)$/i;

/** Whether the text is see-through, itself or through a faded parent. */
const seeThrough = (page: Page, target: string) =>
  page
    .locator(`css=${target}`)
    .first()
    .evaluate((el) => {
      for (let e: Element | null = el; e; e = e.parentElement)
        if (Number(getComputedStyle(e).opacity) < 1) return true;
      return /^rgba|\//.test(getComputedStyle(el).color);
    });

/**
 * Watches a page's style sheets. Call it before the page loads: Chromium gives no positions for a
 * sheet it loaded unwatched. Then ask, for each target, for the line that sets its colour, or why
 * there is none to change. The session ends with the page.
 */
export async function watchColours(
  page: Page,
): Promise<(targets: string[]) => Promise<Map<string, ColourCause>>> {
  const cdp = await page.context().newCDPSession(page);
  const sheets = new Map<string, { sourceURL: string; isInline: boolean; origin: string }>();
  cdp.on('CSS.styleSheetAdded', ({ header }) => sheets.set(header.styleSheetId, header));
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');

  return async (targets) => {
    const causes = new Map<string, ColourCause>();
    const origin = new URL(page.url()).origin;
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });

    const find = async (target: string): Promise<ColourCause> => {
      const { nodeId } = await cdp.send('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: target,
      });
      if (nodeId === 0) return { stop: 'not_found' };
      if (await seeThrough(page, target)) return { stop: 'see_through' };
      const m = await matchedStyles(cdp, nodeId);
      const levels = [
        winnerOf(m.inlineStyle, m.matchedCSSRules),
        ...(m.inherited ?? []).map((p) => winnerOf(p.inlineStyle, p.matchedCSSRules)),
      ];
      const depth = levels.findIndex(
        (w) =>
          w && !TAKES_PARENTS.test(w.declaration.value.replace(/\s*!\s*important$/i, '').trim()),
      );
      const won = levels[depth];
      const range = won?.declaration.range;
      if (!won || !range) return { stop: 'not_found' };
      if (!won.rule) return { stop: 'inline_style' };
      const sheet = sheets.get(won.style.styleSheetId ?? '');
      if (sheet?.origin !== 'regular') return { stop: 'not_found' }; // the browser's own styles
      if (sheet.isInline) return { stop: 'style_tag' };
      if (!URL.canParse(sheet.sourceURL)) return { stop: 'not_found' };
      if (new URL(sheet.sourceURL).origin !== origin) return { stop: 'other_site' };
      if (won.declaration.important) return { stop: 'important' };
      const { media, supports, containerQueries } = won.rule;
      if ([media, supports, containerQueries].some((c) => c?.length))
        return { stop: 'conditional' };
      const { startLine, startColumn, endLine, endColumn } = range;
      return {
        sheet: sheet.sourceURL,
        range: { startLine, startColumn, endLine, endColumn },
        value: won.declaration.value,
        inherited: depth > 0,
      };
    };

    for (const target of new Set(targets))
      causes.set(target, await find(target).catch((): ColourCause => ({ stop: 'not_found' })));
    return causes;
  };
}
