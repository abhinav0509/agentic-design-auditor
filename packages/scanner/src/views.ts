/// <reference lib="dom" />
// The page in the ways the main scan does not see it (FR-37, docs/plans/small-screens.md): on a narrow
// screen, with everything or only the text twice as big, for a finger, and in the dark theme. Report
// only. It says "problem" only for what it can prove; the rest is for a person.
import { seeThroughHaze } from '@beacon/core';
import axe from 'axe-core';
import type { BrowserContext, Page } from 'playwright';
import { installPathOf, type PathOf } from './path-of.ts';
import { whereOf, type ReportedIssue, type UndecidedCheck } from './scanner.ts';
import { checkUrl, guardResolver } from './url-safety.ts';

const NAVIGATION_TIMEOUT_MS = 30_000;
const NARROW = 'At 320 pixels wide';
const ZOOMED = 'Zoomed to 200% on a laptop';
const DARK = 'In the dark theme';

const HELP = {
  'page-scrolls-sideways': { help: 'Content must fit a narrow screen', tags: ['wcag1410'] },
  'words-cut-off': { help: 'Words must not be cut off', tags: ['wcag144', 'wcag1410'] },
  'color-contrast-dark': { help: 'Text must be readable in the dark theme', tags: ['wcag143'] },
} as const;

type Found = { target: string; html: string };
/** Where the words of one element are: all there, partly hidden, or not there at all. */
type Words = Found & {
  state: 'full' | 'part' | 'none';
  /** The box that hides them; its own words can only be lost, not moved out of view. */
  box: (Found & { own: boolean; onPurpose: boolean }) | null;
};

/** Runs in the page: what each element's words lose to a box, or to a page that hides its overflow. */
function readWords(): [string, Words][] {
  const pathOf = (window as unknown as { tenjiPathOf: PathOf }).tenjiPathOf;
  const about = (el: Element) => ({ target: pathOf(el), html: el.outerHTML.slice(0, 300) });
  const hides = (v: string) => v === 'hidden' || v === 'clip';
  const { documentElement: html, body } = document;
  const pageHides = [html, body].some((e) => hides(getComputedStyle(e).overflowX));
  const out: [string, Words][] = [];
  for (const el of body.querySelectorAll('*')) {
    if (el.matches('script,style,noscript,template,option,textarea')) continue;
    const texts = Array.from(el.childNodes).filter(
      (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
    );
    if (!texts.length || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      continue;
    const lines = texts.flatMap((t) => {
      const range = document.createRange();
      range.selectNodeContents(t);
      return Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
    });
    if (!lines.length) continue;

    /** How the lines sit in a box: `loss` leaves room for the tails of letters. */
    const within = (b: { l: number; t: number; r: number; b: number }) => {
      const each = lines.map((r) => {
        const wide = Math.max(0, b.l - r.left) + Math.max(0, r.right - b.r);
        const high = Math.max(0, b.t - r.top) + Math.max(0, r.bottom - b.b);
        if (wide >= r.width || high >= r.height) return 'none';
        return wide > 8 || high > r.height * 0.3 ? 'part' : 'full';
      });
      if (each.every((s) => s === 'none')) return 'none';
      return each.every((s) => s === 'full') ? 'full' : 'part';
    };

    let state: Words['state'] = 'full';
    let box: Words['box'] = null;
    let inline = true;
    let skip = false;
    let scrolls = false;
    for (let a: Element | null = el; a && a !== body; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (/auto|scroll/.test(`${s.overflowX} ${s.overflowY}`)) {
        scrolls = true; // everything in it can be scrolled into view
        break;
      }
      const [x, y] = [hides(s.overflowX), hides(s.overflowY)];
      if (x || y) {
        const r = a.getBoundingClientRect();
        if (r.width <= 2 || r.height <= 2) skip = true; // words for screen readers only
        const got = within({
          l: x ? r.left : -Infinity,
          r: x ? r.right : Infinity,
          t: y ? r.top : -Infinity,
          b: y ? r.bottom : Infinity,
        });
        if (got !== 'full') {
          const onPurpose =
            s.textOverflow === 'ellipsis' ||
            s.webkitLineClamp !== 'none' ||
            a.parentElement?.querySelector('[aria-expanded]') != null;
          state = got;
          box = { ...about(a), own: inline, onPurpose };
          break;
        }
      }
      if (!s.display.startsWith('inline')) inline = false;
      if (a === el) inline = true;
    }
    if (skip) continue;
    if (state === 'full' && pageHides && !scrolls) {
      state = within({ l: 0, r: innerWidth, t: -Infinity, b: Infinity });
      if (state === 'none') continue; // a closed menu waiting outside the screen
      if (state === 'part') box = { ...about(el), own: true, onPurpose: false };
    }
    const me = about(el);
    out.push([me.target, { ...me, state, box }]);
  }
  return out;
}

/** Runs in the page: what makes the whole page wider than the screen. */
function readTooWide(): (Found & { mayNeedWidth: boolean })[] {
  const pathOf = (window as unknown as { tenjiPathOf: PathOf }).tenjiPathOf;
  const { documentElement: html, body } = document;
  if (html.scrollWidth <= innerWidth + 1) return [];
  // The browser takes the page's own overflow from <html>, or from <body> when <html> sets none.
  const own = getComputedStyle(html).overflowX;
  if (/hidden|clip/.test(own === 'visible' ? getComputedStyle(body).overflowX : own)) return [];
  const WIDE = 'table,pre,img,svg,canvas,video,iframe,object,embed,[role=img]';
  const beyond = (r: DOMRect) => r.width > 0 && r.right + scrollX > innerWidth + 1;
  const contained = (el: Element) => {
    if (getComputedStyle(el).position === 'fixed') return true;
    for (let a = el.parentElement; a && a !== body && a !== html; a = a.parentElement)
      if (getComputedStyle(a).overflowX !== 'visible') return true;
    return false;
  };
  const all = Array.from(body.querySelectorAll('*')).filter(
    (el) => el.checkVisibility({ visibilityProperty: true }) && !contained(el),
  );
  const tooWide = new Set(all.filter((el) => beyond(el.getBoundingClientRect())));
  // One wide element stretches its column, and everything in it that fills the column. Those would fit
  // on their own, so only the one that would not is the cause.
  const fits = (el: Element) => {
    if (!(el instanceof HTMLElement)) return false;
    if (getComputedStyle(el).maxWidth.endsWith('%')) return true;
    const style = el.getAttribute('style');
    el.style.setProperty('width', 'min-content', 'important');
    const ok = !beyond(el.getBoundingClientRect());
    if (style === null) el.removeAttribute('style');
    else el.setAttribute('style', style);
    return ok;
  };
  /** The innermost elements that are too wide on their own. */
  const inside = (el: Element): Element[] => {
    if (el.matches(WIDE)) return [el];
    const deeper = Array.from(el.children).filter((x) => tooWide.has(x) && !fits(x));
    if (deeper.length) return deeper.flatMap(inside);
    // A picture or table can stretch the box around it: then it is the cause, not the box.
    const { width } = el.getBoundingClientRect();
    const filler = Array.from(el.querySelectorAll(WIDE)).find(
      (x) =>
        tooWide.has(x) &&
        !getComputedStyle(x).maxWidth.endsWith('%') &&
        x.getBoundingClientRect().width > width - 40,
    );
    return [filler ?? el];
  };
  const causes = new Set<Element>();
  for (const el of all) {
    if (tooWide.has(el)) {
      if (el.parentElement && tooWide.has(el.parentElement)) continue; // it is only inside one
      for (const x of inside(el)) causes.add(x);
      continue;
    }
    const spills = Array.from(el.childNodes).some((n) => {
      if (n.nodeType !== Node.TEXT_NODE || !n.textContent?.trim()) return false;
      const range = document.createRange();
      range.selectNodeContents(n);
      return Array.from(range.getClientRects()).some(beyond);
    });
    if (spills) causes.add(el);
  }
  const right = (el: Element) => el.getBoundingClientRect().right;
  const stretched = Array.from(causes).filter(
    (el) =>
      fits(el) &&
      Array.from(causes).some(
        (x) =>
          x !== el &&
          x.parentElement === el.parentElement &&
          Math.abs(right(x) - right(el)) <= 1 &&
          !fits(x),
      ),
  );
  for (const el of stretched) causes.delete(el);
  const found = Array.from(causes, (el) => {
    const special = el.closest(WIDE);
    const plain = !el.textContent.trim() && !el.matches('input,select,textarea,button');
    const shown = special ?? el;
    return {
      target: pathOf(shown),
      html: shown.outerHTML.slice(0, 300),
      mayNeedWidth:
        special !== null || (plain && !el.querySelector('input,select,textarea,button')),
    };
  });
  const unique = found.filter((f, i) => found.findIndex((x) => x.target === f.target) === i);
  return unique.length ? unique : [{ target: 'html', html: '<html>', mayNeedWidth: true }];
}

/**
 * Runs in the page: boxes that make people slide across to read each line (D-113). Tables, code and
 * pictures may need the width, and a row of cards starts its next card further along.
 */
function readSliders(): Found[] {
  const pathOf = (window as unknown as { tenjiPathOf: PathOf }).tenjiPathOf;
  const SCROLLS = /auto|scroll/;
  const found = new Set<Element>();
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('table,pre,textarea,select,svg,[role=table],[role=grid]')) continue;
    const texts = Array.from(el.childNodes).filter(
      (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
    );
    if (!texts.length || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      continue;
    let box: Element | null = el;
    let edge = Infinity; // where a box further in already hides the words
    while (box && box !== document.body && !SCROLLS.test(getComputedStyle(box).overflowX)) {
      if (getComputedStyle(box).overflowX !== 'visible')
        edge = Math.min(edge, box.getBoundingClientRect().right);
      box = box.parentElement;
    }
    if (!box || box === document.body || found.has(box)) continue;
    if (box.clientWidth < innerWidth * 0.6 || box.scrollWidth <= box.clientWidth + 8) continue;
    const left = box.getBoundingClientRect().left + box.clientLeft;
    const right = left + box.clientWidth;
    const across = texts.some((t) => {
      const range = document.createRange();
      range.selectNodeContents(t);
      const lines = Array.from(range.getClientRects()).filter((r) => r.width > 0);
      return (
        lines.length > 1 &&
        lines.some(
          (r) => r.left < left + box.clientWidth / 4 && Math.min(r.right, edge) > right + 8,
        )
      );
    });
    if (across) found.add(box);
  }
  return Array.from(found, (el) => ({ target: pathOf(el), html: el.outerHTML.slice(0, 300) }));
}

type AxeNode = Found & { impact: string; help: string; tags: string[]; reason: string };
const axeOn = async (page: Page, rule: string) => {
  await page.evaluate(axe.source);
  await page.evaluate(seeThroughHaze);
  return page.evaluate(async (id) => {
    const { violations, incomplete } = await (window as unknown as { axe: typeof axe }).axe.run(
      document,
      { runOnly: { type: 'rule', values: [id] }, resultTypes: ['violations', 'incomplete'] },
    );
    const nodes = (rs: typeof violations): AxeNode[] =>
      rs.flatMap((r) =>
        r.nodes.map((n) => ({
          target: String(n.target[0]),
          html: n.html,
          impact: r.impact ?? 'serious',
          help: r.help,
          tags: r.tags,
          reason: [...n.any, ...n.all, ...n.none][0]?.message ?? '',
        })),
      );
    return { violations: nodes(violations), incomplete: nodes(incomplete) };
  }, rule);
};

export async function checkViews(
  context: BrowserContext,
  rawUrl: string,
): Promise<{ reported: ReportedIssue[]; undecided: UndecidedCheck[] }> {
  const { url } = await checkUrl(rawUrl, guardResolver(context));
  const reported: ReportedIssue[] = [];
  const undecided: UndecidedCheck[] = [];
  const said = new Set<string>();
  /** One cause is one entry, whichever view shows it first. */
  const first = (kind: string, target: string) => {
    const key = `${kind} ${target}`;
    return !said.has(key) && Boolean(said.add(key));
  };
  const problem = (rule: keyof typeof HELP, { target, html }: Found, view: string) => {
    const { help, tags } = HELP[rule];
    const about = { page_url: url, engine_rule: rule, impact: 'serious', target, html };
    reported.push({ ...about, help, tags: [...tags], view });
  };
  const ask = (rule: string, { target, html }: Found, help: string, reason: string) => {
    undecided.push({ engine_rule: rule, target, html, help, reason });
  };

  const open = async (o: { width?: number; dark?: boolean }) => {
    const page = await context.newPage();
    try {
      await page.setViewportSize({ width: o.width ?? 1280, height: 800 });
      await page.emulateMedia({ colorScheme: o.dark ? 'dark' : 'light' });
      await page.goto(url, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
      await page.evaluate(installPathOf);
      return page;
    } catch (e) {
      await page.close();
      throw e;
    }
  };
  /** Runs `look` in one view, then takes a picture there of each problem it added. */
  const view = async (o: { width?: number; dark?: boolean }, look: (p: Page) => Promise<void>) => {
    const page = await open(o);
    try {
      const from = reported.length;
      await look(page);
      const added = reported.slice(from);
      const shots = await whereOf(page, [...new Set(added.map((r) => r.target))]);
      for (const r of added) {
        const png = shots.find((s) => s.target === r.target)?.png;
        if (png) r.png = png;
      }
    } finally {
      await page.close();
    }
  };

  const wide = await open({});
  let onWide: Map<string, Words>;
  let light: Awaited<ReturnType<typeof axeOn>>;
  let bigText: [string, Words][];
  try {
    onWide = new Map(await wide.evaluate(readWords));
    light = await axeOn(wide, 'color-contrast');
    // Only the text, as some browsers can: every size is read first, so no size is doubled twice.
    await wide.evaluate(() => {
      const all = Array.from(document.body.querySelectorAll<HTMLElement>('*'));
      const sizes = all.map((el) => getComputedStyle(el)).map((s) => [s.fontSize, s.lineHeight]);
      all.forEach((el, i) => {
        const [size = '', line = ''] = sizes[i] ?? [];
        el.style.setProperty('font-size', `${String(parseFloat(size) * 2)}px`, 'important');
        if (line !== 'normal')
          el.style.setProperty('line-height', `${String(parseFloat(line) * 2)}px`, 'important');
      });
    });
    bigText = await wide.evaluate(readWords);
  } finally {
    await wide.close();
  }

  const lost = (words: [string, Words][], where: string, provable: boolean) => {
    for (const [target, w] of words) {
      const before = onWide.get(target);
      if (!w.box || before?.state === 'none') continue;
      if (!first('words', w.box.target)) continue;
      if (provable && before && w.box.own && w.state === 'part' && !w.box.onPurpose)
        problem('words-cut-off', w.box, where);
      else ask('words-shortened', w.box, 'All words can be read', `${where}.`);
    }
  };
  for (const w of onWide.values())
    if (w.box && w.state === 'part' && first('words', w.box.target))
      ask('words-shortened', w.box, 'All words can be read', 'On every screen, wide ones too.');

  // One after another: the views share a browser that may have one processor.
  await view({ width: 320 }, async (page) => {
    for (const w of await page.evaluate(readTooWide))
      if (w.mayNeedWidth)
        ask(
          'wide-content',
          w,
          'Content fits a narrow screen',
          `${NARROW}, the page scrolls sideways.`,
        );
      else problem('page-scrolls-sideways', w, NARROW);
    for (const s of await page.evaluate(readSliders)) problem('page-scrolls-sideways', s, NARROW);
    lost(await page.evaluate(readWords), NARROW, true);
    const targets = await axeOn(page, 'target-size');
    for (const { target, html, impact, help, tags } of targets.violations) {
      const about = { page_url: url, engine_rule: 'target-size', impact, target, html };
      reported.push({ ...about, help, tags, view: NARROW });
    }
    for (const n of targets.incomplete) ask('target-size', n, n.help, n.reason);
  });
  // A laptop at 200% has half the width to lay the page out in.
  await view({ width: 640 }, async (page) => {
    lost(await page.evaluate(readWords), ZOOMED, true);
  });
  lost(bigText, 'When only the text is twice as big', false);

  await view({ dark: true }, async (page) => {
    const dark = await axeOn(page, 'color-contrast');
    const known = new Set([...light.violations, ...light.incomplete].map((n) => n.target));
    for (const n of dark.violations)
      if (!known.has(n.target)) problem('color-contrast-dark', n, DARK);
    for (const n of dark.incomplete)
      if (!known.has(n.target)) ask('color-contrast-dark', n, n.help, n.reason);
  });
  return { reported, undecided };
}
