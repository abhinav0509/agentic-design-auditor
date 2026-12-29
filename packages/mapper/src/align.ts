// Lines up the elements of a page with the pattern its code can show (FR-46, D-115): for each element,
// every piece of code that could have drawn it, over all the ways the whole list can be read.
import type { Host, Pattern } from './code.ts';

export type Dom = { tag: string; attrs: Map<string, string>; kids: Dom[]; at: number };
export type Maker = Host | 'any';

/** What next/image and next/link add to their element, and what they keep for themselves. */
const ADDED = new Set([
  'loading', 'decoding', 'srcset', 'sizes', 'fetchpriority', 'width', 'height',
]); // prettier-ignore
const KEPT = new Set([
  'priority', 'preload', 'fill', 'quality', 'placeholder', 'loader', 'unoptimized', 'blurdataurl',
  'prefetch', 'replace', 'scroll', 'shallow', 'passhref', 'legacybehavior',
]); // prettier-ignore

/** The address of a picture before next/image wrapped it in its own. */
const pictureOf = (src: string) => {
  const inner = /[?&]url=([^&]+)/.exec(src)?.[1];
  try {
    return inner === undefined ? src : decodeURIComponent(inner);
  } catch {
    return src;
  }
};

export function fits(h: Host, d: Dom): boolean {
  if (h.tag !== null && h.tag !== d.tag) return false;
  for (const [name, { re }] of h.attrs) {
    if (!re || name === 'style' || (h.lib && KEPT.has(name))) continue;
    const got = d.attrs.get(name) ?? '';
    if (!re.test(h.lib === 'next/image' && name === 'src' ? pictureOf(got) : got)) return false;
  }
  if (h.open || h.tag === null) return true;
  // Scripts may add styles and data- attributes after the page is drawn; anything else is a mismatch.
  return [...d.attrs.keys()].every(
    (name) =>
      h.attrs.has(name) ||
      name === 'style' ||
      name.startsWith('data') ||
      (h.lib === 'next/image' && ADDED.has(name)),
  );
}

const seen = new WeakMap<Host, Map<Dom, boolean>>();
/** It fits, and so can everything inside it. */
function fitsWhole(h: Host, d: Dom): boolean {
  if (!fits(h, d)) return false;
  if (h.tag === null) return true;
  let known = seen.get(h);
  if (!known) {
    known = new Map<Dom, boolean>();
    seen.set(h, known);
  }
  let answer = known.get(d);
  if (answer === undefined) {
    answer = align([h.kids()], d.kids, true) !== null;
    known.set(d, answer);
  }
  return answer;
}

/** Whether a wrapper's children explain any of these elements. */
const explains = (p: Pattern, doms: Dom[]): boolean => {
  if (p.t === 'host') return doms.some((d) => fits(p, d));
  if (p.t === 'any') return false;
  if (p.t === 'seq' || p.t === 'alt') return p.a.some((x) => explains(x, doms));
  return explains(p.p, doms);
};

/** Null when there is no way to read the whole list. */
export function align(patterns: Pattern[], doms: Dom[], whole: boolean): Set<Maker>[] | null {
  const free: number[][] = [];
  const steps: { to: number; maker: Maker }[][] = [];
  const state = () => {
    free.push([]);
    steps.push([]);
    return free.length - 1;
  };
  const link = (from: number, to: number) => free[from]?.push(to);
  const build = (p: Pattern, from: number): number => {
    const to = state();
    if (p.t === 'host') steps[from]?.push({ to, maker: p });
    else if (p.t === 'any') {
      link(from, to);
      steps[to]?.push({ to, maker: 'any' });
    } else if (p.t === 'seq')
      link(
        p.a.reduce((at, x) => build(x, at), from),
        to,
      );
    else if (p.t === 'alt') for (const x of p.a) link(build(x, from), to);
    else if (p.t === 'star') {
      const again = state();
      link(from, again);
      link(build(p.p, again), again);
      link(again, to);
    } else if (p.t === 'wrap') link(build(explains(p.p, doms) ? p.p : { t: 'any' }, from), to);
    else link(build(p.p, from), to);
    return to;
  };
  const start = state();
  const ends = patterns.map((p) => build(p, start));

  const spread = (from: Iterable<number>, edges: number[][]) => {
    const all = new Set(from);
    const queue = [...all];
    for (let s = queue.pop(); s !== undefined; s = queue.pop())
      for (const n of edges[s] ?? [])
        if (!all.has(n)) {
          all.add(n);
          queue.push(n);
        }
    return all;
  };
  const works = (m: Maker, d: Dom) => m === 'any' || (whole ? fitsWhole(m, d) : fits(m, d));

  const ahead = [spread([start], free)];
  for (const [i, d] of doms.entries()) {
    const next = new Set<number>();
    for (const s of ahead[i] ?? [])
      for (const { to, maker } of steps[s] ?? [])
        if (!next.has(to) && works(maker, d)) next.add(to);
    if (next.size === 0) return null;
    ahead.push(spread(next, free));
  }
  const last = ahead[doms.length] ?? new Set();
  if (!ends.some((e) => last.has(e))) return null;

  // Back from the end: only steps that are part of a full reading count.
  const back: number[][] = free.map(() => []);
  free.forEach((to, from) => {
    for (const n of to) back[n]?.push(from);
  });
  const makers: Set<Maker>[] = doms.map(() => new Set());
  let live = spread(ends, back);
  for (let i = doms.length - 1; i >= 0; i--) {
    const d = doms[i];
    const before = new Set<number>();
    for (const s of ahead[i] ?? [])
      for (const { to, maker } of steps[s] ?? [])
        if (d && live.has(to) && ahead[i + 1]?.has(to) && works(maker, d)) {
          makers[i]?.add(maker);
          before.add(s);
        }
    live = spread(before, back);
  }
  return makers;
}
