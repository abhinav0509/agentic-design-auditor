/// <reference lib="dom" />
// Scanner (v1.0 §9.1 steps 1-2): render a page and run axe-core. The MVP rules become findings;
// every other violation is kept for the URL-only report (FR-29, D-041).
// The caller owns the BrowserContext, so sandbox and egress-proxy settings (D-017) live there; it must
// carry the in-app egress guard (guardContext) too.
import { seeThroughHaze } from '@beacon/core';
import axe from 'axe-core';
import type { BrowserContext, Page } from 'playwright';
import { watchColours, type ColourCause } from './css-cause.ts';
import { fieldHintsOf } from './field-hints.ts';
import { headingsOf, type Heading } from './headings.ts';
import { checkKeyboard, type KeyboardResult } from './keyboard.ts';
import { languageOf } from './language.ts';
import { closePage, openPage } from './open-page.ts';
import { checkUrl, guardResolver } from './url-safety.ts';
import { checkViews } from './views.ts';
import { weakWordsOf } from './weak-words.ts';

/** Change this whenever a check is added, removed or judges differently: two scans are compared by it (FR-48). */
export const CHECKS_VERSION = 'checks-2026-12-30b';

export type RuleId =
  | 'html-has-lang'
  | 'image-alt'
  | 'label'
  | 'label-content-name-mismatch'
  | 'aria-prohibited-attr'
  | 'link-name'
  | 'button-name';

/**
 * axe rule -> Beacon rule. axe checks <select> under its own rule, which our label rule covers.
 * The two name rules (FR-34, D-092): a name that leaves out the visible words, and a name on an
 * element that cannot have one.
 */
const ENGINE_RULES: Record<string, RuleId> = {
  'html-has-lang': 'html-has-lang',
  'image-alt': 'image-alt',
  label: 'label',
  'select-name': 'label',
  'label-content-name-mismatch': 'label-content-name-mismatch',
  'aria-prohibited-attr': 'aria-prohibited-attr',
};

/** Links and buttons with no name (FR-38, D-106): fixed only when `names` asks for it. */
const NAMELESS_RULES: Record<string, RuleId> = {
  'link-name': 'link-name',
  'button-name': 'button-name',
};

export type Finding = {
  page_url: string;
  rule_id: RuleId;
  engine_rule: string;
  impact: string;
  target: string;
  html: string;
};

// shortcut: a rendered copy over 5 MB is not kept, so those pages get no fix previews; raise it if one matters.
const MAX_RENDERED_CHARS = 5_000_000;

/**
 * The page as the browser rendered it (FR-33, D-091), for testing fixes on a client-rendered site,
 * whose served HTML is an empty shell. Made inert: each script keeps its place but is emptied and
 * typed text/plain, event handlers, frame sources and javascript: URLs are dropped. The page's own
 * readable style sheets are inlined, since the copy is served with every other request aborted.
 * Each start tag ends its line, so a one-line app shell still gives short lines to read and diff.
 */
async function renderedOf(page: Page): Promise<string | null> {
  const html = await page.evaluate(() => {
    const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link',
      'meta', 'source', 'track', 'wbr']); // prettier-ignore
    const RAW = new Set(['style', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript']);
    const text = (s: string) =>
      s
        .replace(/&/g, '&amp;')
        .replace(/\u00a0/g, '&nbsp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    const attr = (s: string) => text(s).replace(/"/g, '&quot;');
    const inlined = new Set<Node>();
    const css = Array.from(document.styleSheets)
      .flatMap((sheet) => {
        if (!(sheet.ownerNode instanceof HTMLLinkElement)) return []; // <style> stays in place
        try {
          const rules = Array.from(sheet.cssRules, (r) => r.cssText).join('\n');
          inlined.add(sheet.ownerNode);
          return [rules];
        } catch {
          return []; // another origin's sheet cannot be read
        }
      })
      .join('\n')
      .replace(/<\/style/gi, '<\\/style');
    const out: string[] = [];
    const walk = (n: Node, raw: boolean) => {
      if (n.nodeType === Node.TEXT_NODE) {
        out.push(raw ? (n.textContent ?? '') : text(n.textContent ?? ''));
        return;
      }
      if (n.nodeType === Node.COMMENT_NODE) {
        out.push(`<!--${(n as Comment).data.replace(/--/g, '- -')}-->`);
        return;
      }
      if (!(n instanceof Element)) return;
      const tag = n.localName;
      const drop = (name: string) =>
        /^on/i.test(name) ||
        (tag === 'script' && (name === 'src' || name === 'type')) ||
        ((tag === 'iframe' || tag === 'frame') && (name === 'src' || name === 'srcdoc')) ||
        (tag === 'link' && name === 'href' && inlined.has(n)) ||
        (tag === 'meta' && name === 'http-equiv');
      const attrs = Array.from(n.attributes)
        .filter((a) => !drop(a.name))
        .map((a) => ` ${a.name}="${attr(/^\s*javascript:/i.test(a.value) ? '' : a.value)}"`)
        .join('');
      out.push(`<${tag}${tag === 'script' ? ' type="text/plain"' : ''}${attrs}\n>`);
      if (VOID.has(tag)) return;
      if (tag !== 'script') {
        const kids = n instanceof HTMLTemplateElement ? n.content.childNodes : n.childNodes;
        for (const k of Array.from(kids)) walk(k, RAW.has(tag));
      }
      if (tag === 'head' && css !== '') out.push(`<style>\n${css}\n</style>`);
      out.push(`</${tag}>`);
    };
    walk(document.documentElement, false);
    return `${document.doctype ? '<!DOCTYPE html>\n' : ''}${out.join('')}`;
  });
  return html.length > MAX_RENDERED_CHARS ? null : html;
}
// shortcut: at most 50 crops a page (contrast alone can flag hundreds of nodes); raise it if reports need more.
const MAX_CROPS = 50;

/**
 * A PNG of each target that is visible and fits in the viewport. Bigger ones (the whole page for a
 * missing lang, a landmark wrapping everything) say nothing as a crop and are skipped.
 */
async function cropsOf(page: Page, targets: string[]): Promise<PageContent['crops']> {
  const viewport = page.viewportSize();
  const crops: PageContent['crops'] = [];
  for (const target of targets) {
    if (crops.length >= MAX_CROPS) break;
    const el = page.locator(`css=${target}`).first();
    const box = await el.boundingBox().catch(() => null);
    if (!box || box.width < 1 || box.height < 1) continue;
    if (viewport && (box.width > viewport.width || box.height > viewport.height)) continue;
    const png = await el.screenshot({ animations: 'disabled', timeout: 5_000 }).catch(() => null);
    if (png) crops.push({ target, png: new Uint8Array(png) });
  }
  return crops;
}

// Room around a flagged element in its screenshot, so a reader sees where on the page it is.
const SURROUNDINGS_PX = 120;

/**
 * Where each target is on the page (FR-29, D-074): a screenshot of the element with the page
 * around it, outlined in yellow. A page-wide target (html, body) is the page's first screen, and
 * an element bigger than the screen is shown from its top-left corner, one screen in size.
 */
export async function whereOf(page: Page, targets: string[]): Promise<PageContent['crops']> {
  const screen = page.viewportSize() ?? { width: 1280, height: 720 };
  const shots: PageContent['crops'] = [];
  for (const target of targets) {
    if (shots.length >= MAX_CROPS) break;
    if (target === 'html' || target === 'body') {
      await page.evaluate(() => {
        window.scrollTo(0, 0);
      });
      const png = await page
        .screenshot({ animations: 'disabled', timeout: 5_000 })
        .catch(() => null);
      if (png) shots.push({ target, png: new Uint8Array(png) });
      continue;
    }
    const el = page.locator(`css=${target}`).first();
    // Draws the outline in the page itself and returns the element's box in page coordinates.
    const box = await el
      .evaluate((node) => {
        const r = node.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return null;
        const mark = document.createElement('div');
        mark.setAttribute('data-tenji-mark', '');
        mark.style.cssText = `position:absolute;left:${String(r.left + scrollX - 6)}px;top:${String(r.top + scrollY - 6)}px;width:${String(r.width + 12)}px;height:${String(r.height + 12)}px;border:3px solid #f2b630;box-shadow:0 0 0 2px #1c1f1d;border-radius:4px;pointer-events:none;z-index:2147483647;box-sizing:border-box`;
        document.body.append(mark);
        const doc = document.documentElement;
        return {
          x: r.left + scrollX,
          y: r.top + scrollY,
          width: r.width,
          height: r.height,
          pageWidth: doc.scrollWidth,
          pageHeight: doc.scrollHeight,
        };
      })
      .catch(() => null);
    if (!box) continue;
    const width = Math.min(box.width + 2 * SURROUNDINGS_PX, screen.width, box.pageWidth);
    const height = Math.min(box.height + 2 * SURROUNDINGS_PX, screen.height, box.pageHeight);
    const x = Math.max(0, Math.min(box.x - SURROUNDINGS_PX, box.pageWidth - width));
    const y = Math.max(0, Math.min(box.y - SURROUNDINGS_PX, box.pageHeight - height));
    const png = await page
      .screenshot({
        fullPage: true,
        clip: { x, y, width, height },
        animations: 'disabled',
        timeout: 5_000,
      })
      .catch(() => null);
    await page.evaluate(() => {
      document.querySelectorAll('[data-tenji-mark]').forEach((m) => {
        m.remove();
      });
    });
    if (png) shots.push({ target, png: new Uint8Array(png) });
  }
  return shots;
}

export async function scanPage(context: BrowserContext, rawUrl: string): Promise<Finding[]> {
  return (await scanPageContent(context, rawUrl)).findings;
}

/** An axe violation outside the rules Beacon fixes: reported only, never a proposal (FR-29). */
export type ReportedIssue = {
  page_url: string;
  engine_rule: string;
  impact: string;
  target: string;
  html: string;
  help: string;
  tags: string[];
  /** Weak contrast only (D-085): the two colours, their ratio and the ratio the text needs. */
  colors?: {
    text: string;
    background: string;
    ratio: number;
    needed: number;
    /** Under a faint see-through layer: how far it can move a colour, 0 to 1 (D-113). */
    haze?: number;
  };
  /** Weak contrast only, when asked for: the line that sets the colour, or why there is none (FR-18). */
  cause?: ColourCause;
  /** The view it shows up in, when that is not the wide, light one (FR-37), and a picture from there. */
  view?: string;
  png?: Uint8Array;
};

/** What axe could not decide (addendum A.5): for a person to check, never a problem or a fix. */
export type UndecidedCheck = {
  engine_rule: string;
  target: string;
  html: string;
  help: string;
  /** Why it could not decide, in axe's words. */
  reason: string;
};

/** What axe measured for weak contrast, when it could tell. Page data, so each part is checked. */
function colorsOf(data: unknown): Pick<ReportedIssue, 'colors'> {
  const d = (data ?? {}) as Record<string, unknown>;
  const needed = parseFloat(String(d['expectedContrastRatio'])); // axe writes "4.5:1"
  return typeof d['fgColor'] === 'string' &&
    typeof d['bgColor'] === 'string' &&
    typeof d['contrastRatio'] === 'number' &&
    Number.isFinite(needed)
    ? {
        colors: {
          text: d['fgColor'],
          background: d['bgColor'],
          ratio: d['contrastRatio'],
          needed,
          ...(typeof d['haze'] === 'number' ? { haze: d['haze'] } : {}),
        },
      }
    : {};
}

/** A scanned page: the HTML as served (for the mapper), its rendered visible text and its findings. */
export type PageContent = {
  served: string;
  /** The page as rendered, inert (FR-33, D-091); null when it is too big to keep. */
  rendered: string | null;
  text: string;
  findings: Finding[];
  reported: ReportedIssue[];
  undecided: UndecidedCheck[];
  /** The path the Tab key takes (FR-36); null when not asked for, or when it could not be walked. */
  keyboard: Omit<KeyboardResult, 'reported' | 'undecided'> | null;
  /** Whether the small, large, touch and dark views were checked too (FR-37). */
  views: boolean;
  /** The headings a screen reader gets, in order (FR-40); null when they could not be read. */
  headings: Heading[] | null;
  /** PNG crops of flagged elements by target, when asked for (FR-29). */
  crops: { target: string; png: Uint8Array }[];
  /** What the review agent may judge, when asked for (FR-29, D-046). */
  review: { candidates: ReviewCandidate[]; images: { id: string; png: Uint8Array }[] };
};

export type ReviewCandidate =
  | { id: string; kind: 'image'; selector: string; alt: string; context: string }
  | { id: string; kind: 'link'; selector: string; text: string; href: string; context: string };

// shortcut: first 20 images and 30 links in document order; raise them if pilots' pages need more.
const MAX_REVIEW_IMAGES = 20;
const MAX_REVIEW_LINKS = 30;
const MAX_LINK_WORDS = 4; // vague link text is short; longer text says where it goes

/**
 * Images with alt text and links with short text: what rules cannot judge and the review agent may
 * (D-046). Code picks them, so the model only ever judges elements it was given.
 */
async function reviewOf(page: Page): Promise<PageContent['review']> {
  const raw = await page.evaluate(
    ({ maxImages, maxLinks, maxWords }) => {
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width >= 1 && r.height >= 1 && s.visibility !== 'hidden';
      };
      const path = (el: Element): string => {
        const parts: string[] = [];
        for (let e: Element | null = el; e && e !== document.documentElement; e = e.parentElement) {
          const tag = e.tagName;
          const same = e.parentElement
            ? Array.from(e.parentElement.children).filter((x) => x.tagName === tag)
            : [e];
          parts.unshift(`${tag.toLowerCase()}:nth-of-type(${String(same.indexOf(e) + 1)})`);
        }
        return `html > ${parts.join(' > ')}`;
      };
      const tidy = (t: string, max: number) => t.replace(/\s+/g, ' ').trim().slice(0, max);
      const near = (el: Element) => {
        const block = el.closest('p, li, figure, td, th, dd, blockquote, h1, h2, h3, h4, h5, h6');
        return block instanceof HTMLElement ? tidy(block.innerText, 200) : '';
      };
      const images = Array.from(document.querySelectorAll('img[alt]'))
        .filter((img) => (img.getAttribute('alt') ?? '').trim() !== '' && visible(img))
        .slice(0, maxImages)
        .map((img) => ({
          kind: 'image' as const,
          selector: path(img),
          alt: tidy(img.getAttribute('alt') ?? '', 300),
          context: near(img),
        }));
      const links = Array.from(document.querySelectorAll('a[href]'))
        .filter((a): a is HTMLAnchorElement => a instanceof HTMLAnchorElement && visible(a))
        .map((a) => ({ a, text: tidy(a.getAttribute('aria-label') ?? a.innerText, 200) }))
        .filter(({ text }) => text !== '' && text.split(' ').length <= maxWords)
        .slice(0, maxLinks)
        .map(({ a, text }) => ({
          kind: 'link' as const,
          selector: path(a),
          text,
          href: a.href,
          context: near(a),
        }));
      return [...images, ...links];
    },
    { maxImages: MAX_REVIEW_IMAGES, maxLinks: MAX_REVIEW_LINKS, maxWords: MAX_LINK_WORDS },
  );
  const candidates = raw.map((c, i) => ({ ...c, id: `c${String(i + 1)}` }));
  const imageIds = new Map(
    candidates.filter((c) => c.kind === 'image').map((c) => [c.selector, c.id]),
  );
  const images = (await cropsOf(page, [...imageIds.keys()])).flatMap((c) => {
    const id = imageIds.get(c.target);
    return id === undefined ? [] : [{ id, png: c.png }];
  });
  return { candidates, images };
}

export async function scanPageContent(
  context: BrowserContext,
  rawUrl: string,
  options: {
    crops?: boolean;
    review?: boolean;
    /** Find the style sheet line behind weak contrast (FR-18). Off until contrast fixes are ready. */
    causes?: boolean;
    /** Walk the page with the Tab key too, in a tab of its own (FR-36). */
    keyboard?: boolean;
    /** Look at the page on a small screen, with large text and in the dark theme too (FR-37). */
    views?: boolean;
    /** Links and buttons with no name are findings to fix, not only reported (FR-38). */
    names?: boolean;
  } = {},
): Promise<PageContent> {
  const { url } = await checkUrl(rawUrl, guardResolver(context));
  const page = await context.newPage();
  try {
    const causesOf = options.causes ? await watchColours(page) : undefined; // before it loads
    const served = await openPage(page, url);
    // Before axe and the crops, which outline elements in the page itself.
    const rendered = await renderedOf(page);
    // evaluate() goes through the devtools protocol, so a page CSP cannot block the injection.
    // A page whose headings cannot be read still has its other results (FR-40).
    const headings = await headingsOf(page).catch((e: unknown) => {
      console.error(e);
      return null;
    });
    await page.evaluate(axe.source);
    await page.evaluate(seeThroughHaze);
    const results = await page.evaluate(() =>
      (window as unknown as { axe: typeof axe }).axe.run(document, {
        resultTypes: ['violations', 'incomplete'],
        rules: { 'css-orientation-lock': { enabled: true } }, // off by default in axe (FR-50)
      }),
    );
    // shortcut: iframe and shadow-DOM targets are nested arrays; MVP pages are static HTML.
    const nodesOf = (v: (typeof results.violations)[number]) =>
      v.nodes.map((n) => ({
        page_url: url,
        engine_rule: v.id,
        impact: v.impact ?? 'unknown',
        target: String(n.target[0]),
        html: n.html,
      }));
    const findings: Finding[] = [];
    const reported: ReportedIssue[] = [];
    // A picture with no alt inside a link is one cause: the fix for the picture names the link too.
    const pictures = results.violations
      .filter((v) => v.id === 'image-alt')
      .flatMap((v) => v.nodes.map((n) => String(n.target[0])));
    const holdsPicture = (target: string) =>
      page.evaluate(
        ([around, images]) => {
          const el = document.querySelector(around);
          return images.some((i) => el?.contains(document.querySelector(i)));
        },
        [target, pictures] as const,
      );
    for (const v of results.violations) {
      const rule = ENGINE_RULES[v.id];
      const nameless = options.names ? NAMELESS_RULES[v.id] : undefined;
      const rest = [];
      for (const n of nodesOf(v))
        if (rule) findings.push({ ...n, rule_id: rule });
        else if (nameless && !(await holdsPicture(n.target)))
          findings.push({ ...n, rule_id: nameless });
        else rest.push(n);
      if (rest.length)
        reported.push(
          ...rest.map((n, i) => ({
            ...n,
            help: v.help,
            tags: v.tags,
            ...(v.id === 'color-contrast' ? colorsOf(v.nodes[i]?.any[0]?.data) : {}),
          })),
        );
    }
    if (causesOf) {
      const faint = reported.filter((r) => r.engine_rule === 'color-contrast');
      const causes = await causesOf(faint.map((r) => r.target));
      for (const r of faint) {
        const cause = causes.get(r.target);
        if (cause) r.cause = cause;
      }
    }
    // "Could not tell" here only means a style sheet was out of reach, on nearly every page.
    const unsure = results.incomplete.filter((v) => v.id !== 'css-orientation-lock');
    const undecided = unsure.flatMap((v) =>
      v.nodes.map((n) => ({
        engine_rule: v.id,
        target: String(n.target[0]),
        html: n.html,
        help: v.help,
        reason: [...n.any, ...n.all, ...n.none][0]?.message ?? '',
      })),
    );
    for (const { wordsBefore, ...f } of await fieldHintsOf(page))
      if (wordsBefore)
        undecided.push({
          ...f,
          engine_rule: 'label-not-joined',
          help: 'Fields are joined to their label',
          reason: 'There are words just before it, but they are not joined to it.',
        });
      else
        reported.push({
          ...f,
          page_url: url,
          engine_rule: 'hint-as-label',
          impact: 'serious',
          help: 'Fields need a label that stays',
          tags: ['best-practice'],
        });
    undecided.push(...(await weakWordsOf(page)), ...(await languageOf(page)));
    // A page that cannot be walked still has its other results; the report says it was not checked.
    const walked = options.keyboard
      ? await checkKeyboard(context, url).catch((e: unknown) => {
          console.error(e);
          return null;
        })
      : null;
    if (walked) {
      reported.push(...walked.reported);
      // axe already reports a page that sets its own order.
      const known = reported.some((r) => r.engine_rule === 'tabindex');
      undecided.push(
        ...walked.undecided.filter((u) => !(known && u.engine_rule === 'focus-order')),
      );
    }
    const keyboard = walked && {
      stops: walked.stops,
      picture: walked.picture,
      complete: walked.complete,
      blocked: walked.blocked,
    };
    const views = options.views
      ? await checkViews(context, url).catch((e: unknown) => {
          console.error(e);
          return null;
        })
      : null;
    if (views) {
      reported.push(...views.reported);
      undecided.push(...views.undecided);
    }
    const text = await page.evaluate(() => document.body.innerText);
    // A problem in another view brings its own picture.
    const here = [...findings, ...reported.filter((r) => r.view === undefined)];
    const targets = [...new Set(here.map((f) => f.target))];
    const crops = options.crops ? await whereOf(page, targets) : [];
    const review = options.review ? await reviewOf(page) : { candidates: [], images: [] };
    return {
      served,
      rendered,
      text,
      findings,
      reported,
      undecided,
      keyboard,
      views: views !== null,
      headings,
      crops,
      review,
    };
  } finally {
    await closePage(page);
  }
}
