// What to change for each problem (FR-44, D-114): worked out from what the scan stored, with no model and
// no access to the site's code. It is advice. Only a fix Tenji made and tested says it was tested.
import { contrastRange, nearestPassing, toOklch } from '@beacon/core';
import type { Report, ReportInput } from './build.ts';

export type ToDo = {
  action: string;
  /** The same change, place by place. */
  steps: string[];
  code: string | null;
};
type Group = Report['groups'][number];

const MAX_STEPS = 8;
const GENERAL: Record<string, string> = {
  'color-contrast':
    'Change the text to the shade next to each pair below. Change only this text, not the brand colour itself.',
  'color-contrast-dark': 'Give this text a lighter colour in the dark theme.',
  'words-cut-off':
    'Let the text wrap and its box grow. Look for a fixed width or height, text that may not wrap, and hidden overflow on the box or the page.',
  'page-scrolls-sideways':
    'Let the content shrink to the screen. Look for a fixed or smallest width on the box, or on something inside it, and let grid and flex items shrink with min-width: 0.',
  'target-size': 'Make each one at least 24 by 24 pixels, or leave more room around it.',
  'page-has-heading-one': 'Make the title at the top of the page a level 1 heading (h1).',
  'heading-order': 'Use the next level down, and set the size with styles instead.',
  'image-alt':
    'Add alt text that says what the picture shows. If it is only decoration, use alt="".',
  label: 'Give each field a label that stays on screen, joined to it with for and id.',
  'hint-as-label': 'Put a label above each field. The hint can stay.',
  'link-name': 'Add words to the link, or alt text to the picture in it, that say where it goes.',
  'button-name': 'Add words to the button, or an aria-label, that say what it does.',
  'html-has-lang': 'Add the language to the html tag, such as lang="en".',
  'focus-not-visible':
    'Show a clear outline when it has focus. Look for outline: none in the styles.',
  'control-not-reachable':
    'Use a real button or link instead. It then works with a keyboard by itself.',
  'keyboard-trap': 'Let the Tab key move on, and let Escape close it if it is a pop-up.',
  'landmark-one-main': 'Put the main part of each page in one main element.',
  region: 'Put this content in the part of the page it belongs to: header, nav, main or footer.',
  'page-title-repeated': 'Give each page its own title that says what the page is about.',
};

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** An attribute of the element's own tag, still escaped as in the page. */
const attr = (html: string, name: string) =>
  new RegExp(`^<[^>]*?\\s${name}="([^"]*)"`).exec(html)?.[1] ?? '';

function labels(g: Group): string {
  return g.elements
    .slice(0, MAX_STEPS)
    .map(({ html }, i) => {
      const id = attr(html, 'id') || attr(html, 'name') || `field-${String(i + 1)}`;
      const tag = /^<(\w+)/.exec(html)?.[1] ?? 'input';
      return `<label for="${id}">${attr(html, 'placeholder')}</label>\n<${tag} id="${id}" …>`;
    })
    .join('\n\n');
}

function headingSteps(headings: Report['headings'], pathOf: (url: string) => string): string[] {
  const jumps = headings.flatMap((p) =>
    p.headings.flatMap(({ skipped, text, level }) =>
      skipped
        ? [
            `${pathOf(p.pageUrl)}: Make “${text}” a level ${String(skipped[0])} heading, not level ${String(level)}. Do the same for the headings beside it.`,
          ]
        : [],
    ),
  );
  const rest = jumps.length - MAX_STEPS;
  return rest > 0
    ? [...jumps.slice(0, MAX_STEPS), `And ${String(rest)} more. The outline below marks each one.`]
    : jumps;
}

/** A title for one of the pages, from its own main heading, that no other page would get too. */
function titleFor(g: Group, headings: Report['headings']): string | null {
  const mains = headings
    .filter((p) => g.instances.some((i) => i.pageUrl === p.pageUrl))
    .flatMap((p) => p.headings.find((h) => h.level === 1)?.text ?? []);
  const own = mains.slice(1).find((t) => t && mains.filter((x) => x === t).length === 1);
  const now = /^<title>(.*)<\/title>$/s.exec(g.instances[0]?.html ?? '')?.[1] ?? '';
  const [site = ''] = now.split(/\s+[|–—·-]\s+/);
  return own ? `<title>${escapeHtml(own)} | ${site}</title>` : null;
}

export function whatToDo(
  g: Group,
  {
    headings,
    outside,
    siteUrl,
  }: { headings: Report['headings']; outside: number; siteUrl: string },
): ToDo | null {
  const action = Object.hasOwn(GENERAL, g.rule) ? GENERAL[g.rule] : undefined;
  if (action === undefined) return null;
  const pathOf = (url: string) => {
    const path = new URL(url).pathname.replace(/^\//, '');
    return url === siteUrl || path === '' ? 'Home page' : path;
  };
  const todo: ToDo = { action, steps: [], code: null };
  if (g.rule === 'hint-as-label') todo.code = labels(g);
  if (g.rule === 'heading-order') todo.steps = headingSteps(headings, pathOf);
  if (g.rule === 'page-title-repeated') todo.code = titleFor(g, headings);
  if (g.rule === 'landmark-one-main') {
    todo.code = '<main>\n  … everything except the site’s menu and footer …\n</main>';
    if (outside > 0)
      todo.action += ` This should also clear ${outside === 1 ? '1 part' : `${String(outside)} parts`} of these pages that ${outside === 1 ? 'was' : 'were'} flagged for sitting outside it.`;
  }
  return todo;
}

/** The shade to use for each pair: a tested one first, then one that works on all its backgrounds. */
export function shadesFor(
  colors: Group['colors'],
  previews: ReportInput['previews'] = [],
): Group['shades'] {
  return colors.map(({ text, background, needed, haze = 0 }) => {
    const pairs = colors.filter((c) => c.text === text);
    const all = {
      text,
      backgrounds: pairs.map((p) => p.background),
      needed: Math.max(...pairs.map((p) => p.needed)),
      haze: Math.max(...pairs.map((p) => p.haze ?? 0)),
    };
    const tested = previews
      .filter((p) => p.verified && p.colour?.before.text === text)
      .flatMap((p) => p.colour?.after ?? [])
      .find((c) => all.backgrounds.every((b) => contrastRange(c, b, all.haze)[0] >= all.needed));
    const shade = tested ?? nearestPassing(all);
    const use = shade ?? nearestPassing({ text, backgrounds: [background], needed, haze });
    // White on red would turn black: a different design. A darker red keeps it.
    const lighter = (c: string) => toOklch(c).l > toOklch(background).l;
    if (use === null || lighter(use) !== lighter(text)) {
      const other = nearestPassing({ text: background, backgrounds: [text], needed, haze });
      if (other !== null && lighter(text) === toOklch(text).l > toOklch(other).l)
        return { use: null, shared: false, background: other };
    }
    return { use, shared: shade !== null };
  });
}
