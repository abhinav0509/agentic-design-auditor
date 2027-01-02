/// <reference lib="dom" />
// The keyboard check (FR-36, docs/plans/keyboard-check.md): goes through a page with Tab and Shift+Tab,
// as someone who cannot use a mouse does. Report only. It says "problem" only for what it can prove;
// the rest is for a person. No other key is pressed, and once it starts the page can send nothing.
import type { BrowserContext, CDPSession, Page, Route } from 'playwright';
import { installPathOf, type PathOf } from './path-of.ts';
import type { ReportedIssue, UndecidedCheck } from './scanner.ts';
import { checkUrl, guardResolver } from './url-safety.ts';
import { closePage, openPage } from './open-page.ts';

export type KeyboardStop = { target: string; kind: string; name: string };
export type KeyboardResult = {
  /** Where focus stops, in order. */
  stops: KeyboardStop[];
  reported: ReportedIssue[];
  undecided: UndecidedCheck[];
  /** The page with the stops numbered; null when there are none, or it could not be drawn. */
  picture: Uint8Array | null;
  /** False when the walk ended early, so the rest of the page was not checked. */
  complete: boolean;
  /** The page tried to send something or open another page, and was stopped. */
  blocked: boolean;
};

const MAX_STOPS = 100;
// shortcut: a page that waits longer than this before pulling the focus back is not caught
const SETTLE_MS = 60;
/** A date field holds focus for up to eight presses, one for each part of the date. */
const STUCK_AFTER = 15;
const MAX_PICTURE_HEIGHT = 8000;
/** How long a part of the page may take to fade in. */
const APPEAR_MS = 1000;
const STEADY_MS = 100;
/** The controls whose focus mark was seen, for each scan: a menu is the same on every page. */
const SEEN = new WeakMap<BrowserContext, Set<string>>();
/** How far round a control its focus mark is looked for first. */
const NEAR = 24;

const PROBLEMS = {
  'keyboard-trap': { help: 'Focus must be able to leave every control', tags: ['wcag212'] },
  'focus-not-visible': { help: 'Focus must be visible', tags: ['wcag247'] },
  'control-not-reachable': { help: 'Controls must work from the keyboard', tags: ['wcag211'] },
} as const;
const CHECKS = {
  'keyboard-loop': 'Focus can leave this part of the page',
  'focus-hard-to-see': 'Focus is easy to see',
  'control-skipped': 'Everyone can use this control',
  'click-only': 'This works without a mouse',
  'focus-order': 'The order makes sense',
} as const;

type Box = { x: number; y: number; width: number; height: number };
type At = KeyboardStop & {
  id: number;
  html: string;
  box: Box;
  /** Holds stops of its own that cannot be told apart from outside, such as a frame. */
  opaque: boolean;
  textField: boolean;
  editor: boolean;
  ownOrder: boolean;
  pinned: boolean;
};

/** Runs in the page: remembers each element that had focus, and describes it. */
function watcher(margin: number) {
  document.documentElement.style.scrollBehavior = 'auto'; // or the mark is still gliding into view
  const seen: Element[] = [];
  const pathOf = (window as unknown as { tenjiPathOf: PathOf }).tenjiPathOf;
  const snippet = (el: Element) => el.outerHTML.slice(0, 300);
  const kindOf = (el: Element) => {
    const type = el instanceof HTMLInputElement ? el.type : '';
    const role = el.getAttribute('role');
    if (role) return role;
    if (type === 'checkbox') return 'checkbox';
    if (type === 'radio') return 'radio button';
    if (el.matches('button,summary') || ['submit', 'button', 'reset', 'image'].includes(type))
      return 'button';
    if (el.matches('a,area')) return 'link';
    if (el.matches('select')) return 'list';
    if (el.matches('input,textarea') || (el as HTMLElement).isContentEditable) return 'field';
    return el.matches('iframe') ? 'frame' : 'control';
  };
  const nameOf = (el: Element) => {
    const labels = (el as Partial<HTMLInputElement>).labels;
    const words =
      el.getAttribute('aria-label') ??
      labels?.[0]?.innerText ??
      (el.matches('select,textarea') ? '' : (el as HTMLElement).innerText);
    const other = ['title', 'placeholder', 'value', 'alt'].map((a) => el.getAttribute(a));
    const alt = el.querySelector('img[alt]')?.getAttribute('alt');
    return (words || [...other, alt].find(Boolean) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  };
  const active = () => {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el === document.body || el === document.documentElement ? null : el;
  };
  /** How strongly an element is drawn, from 0 to 1, with everything round it that fades it. */
  const strength = (el: Element | null) => {
    let o = 1;
    for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    return o;
  };
  return {
    /** Where a stop is in the view now, and how strongly the part of the page it is in is drawn. */
    place(id: number) {
      const el = seen[id];
      if (!el) return { near: null, part: 1, look: '' };
      const r = el.getBoundingClientRect();
      const x = Math.max(0, r.x - margin);
      const y = Math.max(0, r.y - margin);
      const width = Math.min(innerWidth, r.right + margin) - x;
      const height = Math.min(innerHeight, r.bottom + margin) - y;
      const s = getComputedStyle(el);
      return {
        near: width >= 1 && height >= 1 ? { x, y, width, height } : null,
        part: strength(el.parentElement),
        // All that decides how its mark looks: the same again on the next page needs no new picture.
        look: [
          location.origin,
          el.outerHTML,
          Math.round(r.width),
          Math.round(r.height),
          ...[s.outline, s.outlineOffset, s.boxShadow, s.border, s.background, s.color],
          s.textDecoration,
          strength(el),
        ].join('|'),
      };
    },
    seen,
    pathOf,
    snippet,
    at() {
      const el = active();
      if (!el) return null;
      if (!seen.includes(el)) seen.push(el);
      const r = el.getBoundingClientRect();
      let pinned = false;
      for (let e: Element | null = el; e; e = e.parentElement)
        if (/fixed|sticky/.test(getComputedStyle(e).position)) pinned = true;
      const type = el instanceof HTMLInputElement ? el.type : '';
      const editor = el.matches('textarea') || (el as HTMLElement).isContentEditable;
      return {
        id: seen.indexOf(el),
        target: pathOf(el),
        kind: kindOf(el),
        name: nameOf(el),
        html: snippet(el),
        box: { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height },
        opaque: el.matches('iframe,video,audio,object,embed') || el.tagName.includes('-'),
        editor,
        textField:
          editor ||
          /^(text|search|email|url|tel|password|number)$/.test(type) ||
          el.getAttribute('role') === 'textbox',
        ownOrder: (el as HTMLElement).tabIndex > 0,
        pinned,
      };
    },
    blur() {
      (active() as HTMLElement | null)?.blur();
    },
    focus(id: number) {
      (seen[id] as HTMLElement | undefined)?.focus({ preventScroll: true });
    },
    /** Visible, working controls that neither direction ever stopped on. */
    missed(clickable: Element[]) {
      const NATIVE = 'button,a[href],input:not([type=hidden]),select,textarea,summary';
      const CUSTOM = '[role=button],[role=link],[role=checkbox],[role=switch]';
      const GROUP =
        '[role=tablist],[role=menu],[role=menubar],[role=listbox],[role=grid],[role=treegrid],[role=tree],[role=radiogroup],[role=toolbar]';
      const reached = seen.flatMap((el) => {
        const root = el.getRootNode();
        return root instanceof ShadowRoot ? [el, root.host] : [el];
      });
      const related = (el: Element) => reached.some((r) => r.contains(el) || el.contains(r));
      const usable = (el: Element) => {
        const r = el.getBoundingClientRect();
        return (
          el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
          r.width >= 1 &&
          r.height >= 1 &&
          r.right + scrollX > 0 &&
          r.bottom + scrollY > 0 &&
          !el.matches(':disabled') &&
          !el.closest('[inert],[aria-hidden=true],[aria-disabled=true]')
        );
      };
      const out: {
        rule: 'control-not-reachable' | 'control-skipped' | 'click-only';
        el: Element;
      }[] = [];
      for (const el of document.querySelectorAll(`${NATIVE},${CUSTOM}`)) {
        if (related(el) || !usable(el)) continue;
        const group = el.closest(GROUP);
        if (group && reached.some((r) => group.contains(r))) continue; // arrow keys do the rest
        if (el instanceof HTMLInputElement && el.type === 'radio') {
          const { name, form } = el;
          const same = (r: Element) =>
            r instanceof HTMLInputElement &&
            r.type === 'radio' &&
            r.name === name &&
            r.form === form;
          if (reached.some(same)) continue;
        }
        const never = !group && !el.matches(NATIVE) && !el.hasAttribute('tabindex');
        out.push({ rule: never ? 'control-not-reachable' : 'control-skipped', el });
      }
      for (const el of clickable) {
        if (el.matches(`html,body,label,${NATIVE},${CUSTOM}`) || related(el) || !usable(el))
          continue;
        if (el.closest(`label,${NATIVE},${CUSTOM},${GROUP}`)) continue;
        // A picture that opens on a click, with a button for the same beside it, named after it.
        const alt = el.matches('img') ? (el.getAttribute('alt') ?? '').trim() : '';
        const beside = el.parentElement?.parentElement;
        if (alt.length > 2 && reached.some((r) => beside?.contains(r) && nameOf(r).includes(alt)))
          continue;
        // A wrapper that listens for its controls' clicks is not a control itself.
        if (el.querySelector(`${NATIVE},${CUSTOM}`)) continue;
        out.push({ rule: 'click-only', el });
      }
      return out.map(({ rule, el }) => ({ rule, target: pathOf(el), html: snippet(el) }));
    },
  };
}

/** The elements that listen for clicks themselves, as a list in the page. */
async function clickableOf(page: Page, cdp: CDPSession) {
  const list = await page.evaluateHandle(() => {
    const found: Element[] = [];
    (window as unknown as { __tenjiClicks?: Element[] }).__tenjiClicks = found;
    return found;
  });
  const { result } = await cdp.send('Runtime.evaluate', { expression: 'document' });
  if (result.objectId === undefined) return list;
  const { listeners } = await cdp.send('DOMDebugger.getEventListeners', {
    objectId: result.objectId,
    depth: -1,
  });
  const nodes = listeners.flatMap((l) => (l.type === 'click' ? (l.backendNodeId ?? []) : []));
  for (const backendNodeId of new Set(nodes)) {
    const { object } = await cdp.send('DOM.resolveNode', { backendNodeId });
    if (object.objectId !== undefined)
      await cdp.send('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration:
          'function () { if (this instanceof Element) window.__tenjiClicks.push(this); }',
      });
  }
  return list;
}

/** How many pixels clearly differ between two pictures of the same size: in all, and in one part. */
const clearlyDifferent = (blank: Page, a: Buffer, b: Buffer, part: Box | null) =>
  blank.evaluate(
    async ({ shots, part }) => {
      let width = 1;
      const [x, y] = await Promise.all(
        shots.map(async (b64) => {
          const img = new Image();
          img.src = `data:image/png;base64,${b64}`;
          await img.decode();
          width = img.width;
          const canvas = new OffscreenCanvas(img.width, img.height);
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0);
          return ctx?.getImageData(0, 0, img.width, img.height).data;
        }),
      );
      const n = { all: 0, near: 0 };
      for (let i = 0; x && y && i < x.length; i += 4) {
        if (![0, 1, 2].some((c) => Math.abs((x[i + c] ?? 0) - (y[i + c] ?? 0)) >= 48)) continue;
        n.all++;
        const px = (i / 4) % width;
        const py = Math.floor(i / 4 / width);
        if (
          part &&
          px >= part.x &&
          px < part.x + part.width &&
          py >= part.y &&
          py < part.y + part.height
        )
          n.near++;
      }
      return n;
    },
    { shots: [a.toString('base64'), b.toString('base64')], part },
  );

/** Draws the path on the page: a numbered dot for each stop, joined in order. */
async function pictureOf(page: Page, stops: At[]): Promise<Uint8Array | null> {
  if (stops.length === 0) return null;
  const size = await page.evaluate(
    (dots) => {
      window.scrollTo(0, 0);
      const { scrollWidth: width, scrollHeight: height } = document.documentElement;
      const make = (tag: string, attrs: Record<string, string | number>, parent: Element) => {
        const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
        parent.append(el);
        return el;
      };
      const svg = make('svg', { width, height }, document.documentElement) as SVGSVGElement;
      svg.style.cssText =
        'position:absolute;left:0;top:0;z-index:2147483647;pointer-events:none;overflow:visible';
      const at = dots.map((d) => ({
        x: Math.min(width - 14, Math.max(14, d.x)),
        y: Math.min(height - 14, Math.max(14, d.y)),
      }));
      const points = at.map((d) => `${String(d.x)},${String(d.y)}`).join(' ');
      make('polyline', { points, fill: 'none', stroke: '#1c1f1d', 'stroke-width': 4 }, svg);
      make('polyline', { points, fill: 'none', stroke: '#f2b630', 'stroke-width': 2 }, svg);
      at.forEach(({ x, y }, i) => {
        make(
          'circle',
          { cx: x, cy: y, r: 12, fill: '#f2b630', stroke: '#1c1f1d', 'stroke-width': 2 },
          svg,
        );
        const text = make('text', { x, y: y + 4, 'text-anchor': 'middle', fill: '#1c1f1d' }, svg);
        (text as SVGTextElement).style.cssText = 'font:bold 12px sans-serif';
        text.textContent = String(i + 1);
      });
      return { width, height };
    },
    // At its top corner, so neither the number nor the line covers its words.
    stops.map(({ box }) => ({ x: box.x - 8, y: box.y })),
  );
  const clip = { x: 0, y: 0, width: size.width, height: Math.min(size.height, MAX_PICTURE_HEIGHT) };
  return new Uint8Array(await page.screenshot({ fullPage: true, clip, animations: 'disabled' }));
}

export async function checkKeyboard(
  context: BrowserContext,
  rawUrl: string,
): Promise<KeyboardResult> {
  const { url } = await checkUrl(rawUrl, guardResolver(context));
  const result: KeyboardResult = {
    stops: [],
    reported: [],
    undecided: [],
    picture: null,
    complete: false,
    blocked: false,
  };
  type Element_ = { target: string; html: string };
  const problem = (rule: keyof typeof PROBLEMS, { target, html }: Element_) => {
    const { help, tags } = PROBLEMS[rule];
    const about = { page_url: url, engine_rule: rule, impact: 'serious', target, html };
    result.reported.push({ ...about, help, tags: [...tags] });
  };
  const ask = (rule: keyof typeof CHECKS, { target, html }: Element_, reason: string) => {
    result.undecided.push({ engine_rule: rule, target, html, help: CHECKS[rule], reason });
  };

  const page = await context.newPage();
  const blank = await context.newPage();
  // From here on, whatever the page's own code does when focus moves, nothing leaves the browser.
  const stop = async (route: Route) => {
    result.blocked = true;
    await route.abort('aborted'); // "aborted" keeps the page; other errors replace it
  };
  const closeNew = (p: Page) => {
    result.blocked = true;
    void p.close().catch(() => undefined);
  };
  let started = false;
  try {
    await page.routeWebSocket('**', (ws) => ws.close());
    await openPage(page, url);
    await context.route('**', stop);
    context.on('page', closeNew);
    started = true;

    const cdp = await context.newCDPSession(page);
    const clickable = await clickableOf(page, cdp);
    await page.evaluate(installPathOf);
    const keys = await page.evaluateHandle(watcher, NEAR);
    const shot = () => page.screenshot({ animations: 'disabled' });

    const known = SEEN.get(context) ?? new Set<string>();
    SEEN.set(context, known);
    /** Whether focus shows on the current stop: the same view with it and without it. */
    const look = async (at: At) => {
      const pair = async () => {
        const on = await shot();
        await keys.evaluate((k) => {
          k.blur();
        });
        const off = await shot();
        await keys.evaluate((k, id) => {
          k.focus(id);
        }, at.id);
        return { on, off };
      };
      const enough = Math.min(at.box.width, 100);
      const place = () => keys.evaluate((k, id) => k.place(id), at.id);
      let here = await place();
      if (known.has(here.look)) return;
      // Many sites fade a part in as it comes into view: judged too early, nothing in it has a mark.
      for (let waited = 0; here.part < 1 && waited < APPEAR_MS; waited += STEADY_MS) {
        await page.waitForTimeout(STEADY_MS);
        const was = here.part;
        here = await place();
        if (here.part > 0 && here.part === was) break;
      }
      if (here.part === 0) {
        problem('focus-not-visible', at); // no one can see this part, so no picture is needed
        return;
      }
      let { on, off } = await pair();
      if (on.equals(off)) {
        await page.waitForTimeout(300); // a mark drawn by the page's own code can come late
        ({ on, off } = await pair());
      }
      if (on.equals(off)) {
        if (at.textField) ask('focus-hard-to-see', at, 'Only the blinking cursor shows it.');
        else problem('focus-not-visible', at);
        return;
      }
      const changed = await clearlyDifferent(blank, on, off, here.near);
      if (changed.all < enough) ask('focus-hard-to-see', at, 'The page changes only slightly.');
      // Elsewhere something else may have moved, so only a mark at the control itself is remembered.
      else if (changed.near >= enough) known.add(here.look);
    };

    const walk = async (key: 'Tab' | 'Shift+Tab') => {
      const forward = key === 'Tab';
      const path: At[] = [];
      const visits = new Map<number, number>();
      let last: At | null = null;
      let held = 0;
      for (;;) {
        await page.keyboard.press(key);
        let at: At | null = await keys.evaluate((k) => k.at());
        if (!at || visits.has(at.id)) {
          // A trap's own code may pull the focus back a moment after it left.
          await page.waitForTimeout(SETTLE_MS);
          at = await keys.evaluate((k) => k.at());
        }
        if (!at) return { path, ended: true };
        held = at.id === last?.id ? held + 1 : 1;
        if (held > 1) {
          if (held < (at.opaque ? MAX_STOPS : STUCK_AFTER)) continue;
          if (at.editor) ask('keyboard-loop', at, 'Tab stays in this editor.');
          else if (!at.opaque) problem('keyboard-trap', at);
          return { path, ended: false };
        }
        last = at;
        const times = (visits.get(at.id) ?? 0) + 1;
        visits.set(at.id, times);
        if (times === 3) {
          ask('keyboard-loop', at, 'Tab keeps coming back here.');
          return { path, ended: false };
        }
        if (times > 1) continue;
        if (path.length === MAX_STOPS) return { path, ended: false };
        path.push(at);
        if (!forward) continue;
        result.stops.push({ target: at.target, kind: at.kind, name: at.name });
        if (!at.opaque) await look(at);
      }
    };

    const there = await walk('Tab');
    // Coming back only after a full way there: otherwise it would find the same trap again.
    result.complete = there.ended && (await walk('Shift+Tab')).ended;

    if (result.complete) {
      const missed = await keys.evaluate((k, els) => k.missed(els), clickable);
      for (const m of missed)
        if (m.rule === 'control-not-reachable') problem(m.rule, m);
        else
          ask(
            m.rule,
            m,
            m.rule === 'click-only'
              ? 'It reacts to a click, but it is not marked as a control.'
              : 'It is a control, but Tab does not stop on it.',
          );
    }

    const own = there.path.find((s) => s.ownOrder);
    const jump = there.path.find((s, i) => {
      const was = there.path[i - 1];
      if (!was || s.pinned || was.pinned) return false;
      // Up and to the right is the top of the next column.
      return s.box.y + s.box.height <= was.box.y && s.box.x < was.box.x + was.box.width;
    });
    if (own) ask('focus-order', own, 'The page sets its own order here.');
    else if (jump) ask('focus-order', jump, 'Focus moves back up the page to get here.');

    await keys.evaluate((k) => {
      k.blur();
    });
    result.picture = await pictureOf(page, there.path);
  } catch (e) {
    // The page closed or replaced itself under the walk. What was found so far still stands.
    if (!started) throw e;
    result.complete = false;
  } finally {
    context.off('page', closeNew);
    await context.unroute('**', stop);
    await Promise.all([closePage(page), closePage(blank)]);
  }
  return result;
}
