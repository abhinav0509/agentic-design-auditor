// The source line on a site built from components (FR-46, D-115). A line is named only when every
// reading of the code that fits the page gives that line. Anything else is report only, never a guess.
import { parse, type DefaultTreeAdapterMap } from 'parse5';
import { align, type Dom } from './align.ts';
import { attrName, SKIPPED, SiteCode, type Files, type Host, type Pattern } from './code.ts';
import { repoPathOf } from './map.ts';

export type BuiltReason = 'no_file' | 'no_match' | 'ambiguous';
export type BuiltResult =
  | {
      mapped: true;
      file: string;
      at: number;
      line: number;
      /** One text fits everything this line draws. */
      fixed: boolean;
    }
  | { mapped: false; reason: BuiltReason };

type Node = DefaultTreeAdapterMap['node'];

function domOf(node: Node): Dom[] {
  if (!('childNodes' in node)) return [];
  return node.childNodes.flatMap((n) => {
    if (!('tagName' in n) || SKIPPED.has(n.tagName)) return [];
    const attrs = new Map(n.attrs.map((a) => [attrName(a.name), a.value]));
    // Next.js puts an empty hidden box of its own at the top of the body.
    if (node.nodeName === 'body' && n.tagName === 'div' && attrs.size === 1 && attrs.has('hidden'))
      return [];
    const at = n.sourceCodeLocation?.startOffset ?? -1;
    return [{ tag: n.tagName.toLowerCase(), attrs, at, kids: domOf(n) }];
  });
}

/** The makers of the element at `at`, going down the page from the top. */
function makersOf(patterns: Pattern[], doms: Dom[], at: number): Set<Host | 'any'> | null {
  const i = doms.findIndex((d, n) => d.at <= at && (doms[n + 1]?.at ?? Infinity) > at);
  const dom = doms[i];
  // A part that does not add up is still read from the outside in, by each element's own tag.
  const makers = (align(patterns, doms, true) ?? align(patterns, doms, false))?.[i];
  if (!dom || !makers) return null;
  if (dom.at === at) return makers;
  const hosts = [...makers].flatMap((m) => (m === 'any' || m.tag === null ? [] : [m]));
  return hosts.length < makers.size
    ? null
    : makersOf(
        hosts.map((h) => h.kids()),
        dom.kids,
        at,
      );
}

/**
 * Whether one text fits all that a line draws. A picture needs its address written in the code; any
 * other element must be drawn in one place, once, on one page.
 */
function oneText(code: SiteCode, host: Host): boolean {
  const uses: { route: number; path: string; many: boolean; src: string | null }[] = [];
  const walk = (p: Pattern, route: number, many: boolean, depth: number): void => {
    if (p.t === 'any' || depth > 200) return;
    if (p.t !== 'host') {
      const inner = 'a' in p ? p.a : [p.p];
      for (const x of inner) walk(x, route, many || p.t === 'star' || p.t === 'many', depth + 1);
      return;
    }
    if (p.src?.file === host.src?.file && p.src?.at === host.src?.at)
      uses.push({ route, path: p.path, many, src: p.attrs.get('src')?.exact ?? null });
    walk(p.kids(), route, many, depth + 1);
  };
  code.routes().forEach((p, route) => {
    walk(p, route, false, 0);
  });
  if (host.tag === 'img') {
    const [first] = uses;
    return !!first?.src && uses.every((u) => u.src === first.src);
  }
  return (
    uses.length > 0 &&
    uses.every((u) => !u.many && u.path === uses[0]?.path) &&
    new Set(uses.map((u) => u.route)).size === uses.length
  );
}

const read = new WeakMap<Files, SiteCode>();

export function mapBuilt(input: {
  files: Files;
  pageUrl: string;
  /** The site's base URL, when it is served under a path. */
  siteUrl?: string;
  /** The page as it was scanned. */
  html: string;
  /** Where the element's start tag begins in `html`. */
  at: number;
}): BuiltResult {
  let code = read.get(input.files);
  if (!code) read.set(input.files, (code = new SiteCode(input.files)));
  const path = repoPathOf(new URL(input.pageUrl), input.siteUrl);
  const pattern = path === undefined ? null : code.route(path);
  if (!pattern) return { mapped: false, reason: 'no_file' };

  const page = domOf(parse(input.html, { sourceCodeLocationInfo: true }));
  const makers = [...(makersOf([pattern], page, input.at) ?? [])];
  const [host] = makers;
  if (host === undefined || host === 'any') return { mapped: false, reason: 'no_match' };
  const same = (m: Host | 'any') =>
    m !== 'any' && m.src?.file === host.src?.file && m.src?.at === host.src?.at;
  if (!host.src) return { mapped: false, reason: 'no_match' };
  if (!makers.every(same)) return { mapped: false, reason: 'ambiguous' };
  const { file, at } = host.src;
  const line = code.source(file).getLineAndCharacterOfPosition(at).line + 1;
  return { mapped: true, file, at, line, fixed: oneText(code, host) };
}
