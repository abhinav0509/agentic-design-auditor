// Reads a site's components as a pattern of all that a route could show (FR-46, D-115). The code is
// parsed and never run (D-008). Whatever cannot be known is `any`, which matches everything, so a gap
// in this reading makes Tenji name fewer lines, never a wrong one.
import { posix } from 'node:path';
import ts from 'typescript';

export type Files = Record<string, string | Uint8Array>;
/** `re` is what the attribute can hold, null when unknown; `exact` is set when it can be one thing only. */
export type Attr = { re: RegExp | null; exact: string | null };
export type Host = {
  t: 'host';
  /** Null for a tag that is chosen while the site runs. */
  tag: string | null;
  src: { file: string; at: number } | null;
  /** Where the component was used, back to the page: two uses are two paths. */
  path: string;
  lib: string | null;
  attrs: Map<string, Attr>;
  /** It takes attributes this reading does not know. */
  open: boolean;
  kids: () => Pattern;
};
export type Pattern =
  | Host
  | { t: 'seq'; a: Pattern[] }
  | { t: 'alt'; a: Pattern[] }
  /** Any number of times. */
  | { t: 'star'; p: Pattern }
  /** A page behind an address with a changing part: one line, many pages. */
  | { t: 'many'; p: Pattern }
  /** An outside wrapper: usually just its children, else anything. */
  | { t: 'wrap'; p: Pattern }
  | { t: 'any' };

type Scope = {
  file: string;
  vars: Map<string, Value>;
  up: Scope | null;
  path: string;
  stack: ts.Node[];
};
/** What a name stands for: code to read, something already read, the props of a component, or unknown. */
type Value =
  | { expr: ts.Node; scope: Scope }
  | { nodes: Pattern }
  | { props: Map<string, Value>; open: boolean }
  | null;
type Found = { value: Value } | { lib: string; name: string };
type Fn = ts.FunctionLikeDeclaration;

const NONE: Pattern = { t: 'seq', a: [] };
const ANY: Pattern = { t: 'any' };
const K = ts.SyntaxKind;
/** shortcut: enough for a page of a small site; a bigger page is read in part, raise it if that shows. */
const MAX_COMPONENTS = 20_000;

/** Never on the page as something to see, or moved by the framework. */
export const SKIPPED = new Set([
  'head', 'script', 'style', 'link', 'meta', 'title', 'template', 'noscript', 'next-route-announcer',
]); // prettier-ignore
const NOT_ATTRS = new Set(['key', 'ref', 'children', 'dangerouslySetInnerHTML']);
const RENAMED: Record<string, string> = {
  classname: 'class',
  htmlfor: 'for',
  defaultvalue: 'value',
  defaultchecked: 'checked',
};
/** One spelling for an attribute in React and in HTML: strokeWidth and stroke-width. */
export const attrName = (name: string) => {
  const plain = name.toLowerCase().replace(/[-:]/g, '');
  return RENAMED[plain] ?? plain;
};
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isFn = (n: ts.Node): n is Fn => ts.isFunctionLike(n) && 'body' in n;
const calledName = (e: ts.Expression) => e.getText().split('.').at(-1) ?? '';

function bare(e: ts.Node | undefined): ts.Node | undefined {
  let n = e;
  while (
    n &&
    (ts.isParenthesizedExpression(n) ||
      ts.isAsExpression(n) ||
      ts.isNonNullExpression(n) ||
      ts.isSatisfiesExpression(n))
  )
    n = n.expression;
  return n;
}
const namesIn = (n: ts.BindingName): string[] =>
  ts.isIdentifier(n)
    ? [n.text]
    : n.elements.flatMap((e) => (ts.isOmittedExpression(e) ? [] : namesIn(e.name)));

export class SiteCode {
  readonly files: Files;
  private readonly parsed = new Map<string, ts.SourceFile>();
  private readonly tops = new Map<string, Scope>();
  private readonly aliases: [string, string][] = [];
  private budget = 0;

  constructor(files: Files) {
    this.files = files;
    const config = files['tsconfig.json'] ?? files['jsconfig.json'];
    if (typeof config !== 'string') return;
    const { compilerOptions } = (ts.parseConfigFileTextToJson('tsconfig.json', config).config ??
      {}) as { compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } };
    for (const [from, [to]] of Object.entries(compilerOptions?.paths ?? {}))
      if (to)
        this.aliases.push([
          from.replace(/\*$/, ''),
          posix.join(compilerOptions?.baseUrl ?? '.', to.replace(/\*$/, '')),
        ]);
  }

  source(file: string): ts.SourceFile {
    let s = this.parsed.get(file);
    if (!s) {
      const text = this.files[file];
      const kind = /\.tsx?$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.JSX;
      s = ts.createSourceFile(
        file,
        typeof text === 'string' ? text : '',
        ts.ScriptTarget.Latest,
        true,
        kind,
      );
      this.parsed.set(file, s);
    }
    return s;
  }

  /** The route's layouts around its page, or null when no page answers the address. */
  route(path: string): Pattern | null {
    const want = path.split('/').filter(Boolean);
    const hits = this.routeFiles().filter(({ parts, kind }) => {
      const rest = parts.findIndex((p) => /^\[\[?\.\.\./.test(p));
      if (kind === 'page' && rest < 0 && parts.length !== want.length) return false;
      return parts.every(
        (p, i) =>
          (rest >= 0 && i >= rest) ||
          (want[i] !== undefined && (p === want[i] || p.startsWith('['))),
      );
    });
    const changing = (h: { parts: string[] }) => h.parts.filter((p) => p.startsWith('[')).length;
    const page = hits.filter((h) => h.kind === 'page').sort((a, b) => changing(a) - changing(b))[0];
    return page ? this.around(page) : null;
  }

  /** Every route, to see how often a line is used. */
  routes(): Pattern[] {
    return this.routeFiles().flatMap((r) => (r.kind === 'page' ? [this.around(r)] : []));
  }

  private routeFiles() {
    return Object.keys(this.files).flatMap((file) => {
      const m = /^(?:src\/)?app\/((?:.*\/)?)(page|layout)\.[jt]sx?$/.exec(file);
      if (!m) return [];
      // A folder in brackets only groups files; it is not part of the address.
      const parts = (m[1] ?? '').split('/').filter((p) => p && !/^\(.*\)$/.test(p));
      return [{ file, kind: m[2] ?? '', parts }];
    });
  }

  private around(page: { file: string; parts: string[] }): Pattern {
    this.budget = MAX_COMPONENTS;
    const dirOf = (f: string) => `${posix.dirname(f)}/`;
    const wrap = (p: Pattern, parts: string[]): Pattern =>
      parts.some((x) => x.startsWith('[')) ? { t: 'many', p } : p;
    const layouts = this.routeFiles()
      .filter((r) => r.kind === 'layout' && dirOf(page.file).startsWith(dirOf(r.file)))
      .sort((a, b) => dirOf(b.file).length - dirOf(a.file).length);
    return layouts.reduce(
      (inner, l) => wrap(this.screen(l.file, inner), l.parts),
      wrap(this.screen(page.file, null), page.parts),
    );
  }

  private screen(file: string, children: Pattern | null): Pattern {
    const found = this.exported(file, 'default');
    const fn = found && 'value' in found ? this.component(found.value) : null;
    if (!fn) return ANY;
    const props = new Map<string, Value>(children ? [['children', { nodes: children }]] : []);
    return this.body(fn.fn, fn.scope, { props, open: true }, { path: file, stack: [] });
  }

  /** The function behind a value, through memo(), forwardRef() and other names for it. */
  private component(value: Value): { fn: Fn; scope: Scope } | null {
    let v = value;
    for (let hops = 0; hops < 6 && v && 'expr' in v; hops++) {
      const e = bare(v.expr);
      if (!e) return null;
      if (isFn(e)) return { fn: e, scope: v.scope };
      if (ts.isCallExpression(e) && /^(memo|forwardRef)$/.test(calledName(e.expression))) {
        const [inner] = e.arguments;
        if (!inner) return null;
        v = { expr: inner, scope: v.scope };
      } else if (ts.isIdentifier(e)) {
        const next = this.lookup(e.text, v.scope);
        if ('lib' in next) return null;
        v = next.value;
      } else return null;
    }
    return null;
  }

  private find(base: string): string | null {
    const ends = [
      '',
      '.tsx',
      '.jsx',
      '.ts',
      '.js',
      '/index.tsx',
      '/index.jsx',
      '/index.ts',
      '/index.js',
    ];
    return (
      ends.map((e) => base + e).find((f) => /\.[jt]sx?$/.test(f) && Object.hasOwn(this.files, f)) ??
      null
    );
  }

  private resolve(from: string, name: string): string | null {
    if (name.startsWith('.')) return this.find(posix.join(posix.dirname(from), name));
    for (const [alias, to] of this.aliases)
      if (name.startsWith(alias)) {
        const file = this.find(posix.normalize(to + name.slice(alias.length)));
        if (file) return file;
      }
    return null;
  }

  private top(file: string): Scope {
    let s = this.tops.get(file);
    if (!s) {
      s = { file, vars: new Map(), up: null, path: file, stack: [] };
      this.tops.set(file, s);
      this.addNames(this.source(file).statements, s);
    }
    return s;
  }

  private addNames(statements: readonly ts.Statement[], scope: Scope) {
    for (const n of statements) {
      if (ts.isFunctionDeclaration(n) && n.name) scope.vars.set(n.name.text, { expr: n, scope });
      else if (ts.isClassDeclaration(n) && n.name) scope.vars.set(n.name.text, null);
      else if (ts.isVariableStatement(n))
        for (const d of n.declarationList.declarations) {
          const fixed = (n.declarationList.flags & ts.NodeFlags.Const) !== 0 && d.initializer;
          if (ts.isIdentifier(d.name))
            scope.vars.set(d.name.text, fixed ? { expr: fixed, scope } : null);
          else for (const name of namesIn(d.name)) scope.vars.set(name, null);
        }
    }
  }

  private exported(file: string, name: string, seen = new Set<string>()): Found | null {
    const key = `${file}#${name}`;
    if (seen.has(key)) return null;
    seen.add(key);
    const top = this.top(file);
    const own = (n: string): Found => this.imported(file, n) ?? { value: top.vars.get(n) ?? null };
    for (const n of this.source(file).statements) {
      const mods = ts.canHaveModifiers(n) ? (ts.getModifiers(n) ?? []).map((m) => m.kind) : [];
      if (mods.includes(K.ExportKeyword)) {
        if (ts.isFunctionDeclaration(n)) {
          const isDefault = mods.includes(K.DefaultKeyword);
          if (isDefault ? name === 'default' : n.name?.text === name)
            return { value: { expr: n, scope: top } };
        } else if (
          ts.isVariableStatement(n) &&
          n.declarationList.declarations.some(
            (d) => ts.isIdentifier(d.name) && d.name.text === name,
          )
        )
          return own(name);
      }
      if (ts.isExportAssignment(n) && name === 'default')
        return { value: { expr: n.expression, scope: top } };
      if (!ts.isExportDeclaration(n)) continue;
      const from =
        n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier) ? n.moduleSpecifier.text : null;
      if (n.exportClause && ts.isNamedExports(n.exportClause)) {
        const e = n.exportClause.elements.find((x) => x.name.text === name);
        if (!e) continue;
        const inner = (e.propertyName ?? e.name).text;
        if (from === null) return own(inner);
        const file2 = this.resolve(file, from);
        return file2 ? this.exported(file2, inner, seen) : { lib: from, name: inner };
      }
      const all = from !== null && !n.exportClause ? this.resolve(file, from) : null;
      const found = all ? this.exported(all, name, seen) : null;
      if (found) return found;
    }
    return null;
  }

  private imported(file: string, name: string): Found | null {
    for (const n of this.source(file).statements) {
      if (!ts.isImportDeclaration(n) || !n.importClause || !ts.isStringLiteral(n.moduleSpecifier))
        continue;
      const { name: whole, namedBindings } = n.importClause;
      let outer: string | undefined;
      if (whole?.text === name) outer = 'default';
      else if (namedBindings && ts.isNamedImports(namedBindings)) {
        const e = namedBindings.elements.find((x) => x.name.text === name);
        outer = e && (e.propertyName ?? e.name).text;
      } else if (
        namedBindings &&
        ts.isNamespaceImport(namedBindings) &&
        namedBindings.name.text === name
      )
        outer = '*';
      if (outer === undefined) continue;
      const target = this.resolve(file, n.moduleSpecifier.text);
      if (!target) return { lib: n.moduleSpecifier.text, name: outer };
      return this.exported(target, outer) ?? { value: null };
    }
    return null;
  }

  private lookup(name: string, scope: Scope): Found {
    for (let s: Scope | null = scope; s; s = s.up) {
      const value = s.vars.get(name);
      if (value !== undefined) return { value };
    }
    return this.imported(scope.file, name) ?? { value: null };
  }

  /** What `props.x` stands for. */
  private prop(e: ts.PropertyAccessExpression, scope: Scope): Value {
    const of = bare(e.expression);
    if (!of || !ts.isIdentifier(of)) return null;
    const found = this.lookup(of.text, scope);
    if (!('value' in found) || !found.value || !('props' in found.value)) return null;
    const { props, open } = found.value;
    return props.get(e.name.text) ?? (open || props.has(e.name.text) ? null : { nodes: NONE });
  }

  /** The words an expression can give, as a pattern with .* for each gap; null when nothing is known. */
  private words(node: ts.Node | undefined, scope: Scope, depth = 0): string | null {
    const e = bare(node);
    if (!e || depth > 12) return null;
    const words = (x: ts.Node) => this.words(x, scope, depth + 1);
    const join = (a: string | null, b: string | null) =>
      a === null && b === null ? null : `${a ?? '.*'}${b ?? '.*'}`;
    if (ts.isStringLiteralLike(e) || ts.isNumericLiteral(e)) return escapeRe(e.text);
    if (e.kind === K.TrueKeyword) return '(?:true)?';
    if (e.kind === K.FalseKeyword) return '(?:false)?';
    if (e.kind === K.NullKeyword) return '';
    if (ts.isTemplateExpression(e))
      return e.templateSpans.reduce(
        (all, s) => `${all}${words(s.expression) ?? '.*'}${escapeRe(s.literal.text)}`,
        escapeRe(e.head.text),
      );
    if (ts.isBinaryExpression(e) && e.operatorToken.kind === K.PlusToken)
      return join(words(e.left), words(e.right));
    if (ts.isConditionalExpression(e)) {
      const [a, b] = [words(e.whenTrue), words(e.whenFalse)];
      return a === null || b === null ? null : `(?:${a}|${b})`;
    }
    if (ts.isIdentifier(e)) {
      if (e.text === 'undefined') return '';
      const found = this.lookup(e.text, scope);
      return 'value' in found ? this.wordsOf(found.value, depth) : null;
    }
    return ts.isPropertyAccessExpression(e) ? this.wordsOf(this.prop(e, scope), depth) : null;
  }

  private wordsOf(v: Value, depth: number): string | null {
    if (v && 'nodes' in v) return v.nodes === NONE ? '' : null;
    return v && 'expr' in v && !isFn(v.expr) ? this.words(v.expr, v.scope, depth + 1) : null;
  }

  /** What an expression can put on the page. */
  private render(node: ts.Node | undefined, scope: Scope): Pattern {
    const e = bare(node);
    if (!e) return NONE;
    const render = (x: ts.Node) => this.render(x, scope);
    if (ts.isJsxElement(e) || ts.isJsxSelfClosingElement(e)) return this.jsx(e, scope);
    if (ts.isJsxFragment(e)) return this.children(e.children, scope);
    if (
      ts.isStringLiteralLike(e) ||
      ts.isNumericLiteral(e) ||
      ts.isTemplateExpression(e) ||
      [K.NullKeyword, K.TrueKeyword, K.FalseKeyword].includes(e.kind)
    )
      return NONE;
    if (ts.isConditionalExpression(e))
      return { t: 'alt', a: [render(e.whenTrue), render(e.whenFalse)] };
    if (ts.isBinaryExpression(e)) {
      const op = e.operatorToken.kind;
      if (op === K.AmpersandAmpersandToken) return { t: 'alt', a: [NONE, render(e.right)] };
      if (op === K.BarBarToken || op === K.QuestionQuestionToken)
        return { t: 'alt', a: [render(e.left), render(e.right)] };
      return op === K.PlusToken ? NONE : ANY;
    }
    if (ts.isArrayLiteralExpression(e)) return { t: 'seq', a: e.elements.map(render) };
    if (ts.isIdentifier(e)) {
      if (e.text === 'undefined') return NONE;
      const found = this.lookup(e.text, scope);
      return 'value' in found ? this.renderValue(found.value) : ANY;
    }
    if (ts.isPropertyAccessExpression(e)) return this.renderValue(this.prop(e, scope));
    return ts.isCallExpression(e) ? this.call(e, scope) : ANY;
  }

  private call(e: ts.CallExpression, scope: Scope): Pattern {
    const [first] = e.arguments;
    const to = e.expression;
    if (ts.isPropertyAccessExpression(to))
      return ['map', 'flatMap'].includes(to.name.text) && first && isFn(first)
        ? { t: 'star', p: this.body(first, scope, null, scope) }
        : ANY;
    if (!ts.isIdentifier(to)) return ANY;
    const found = this.lookup(to.text, scope);
    if ('lib' in found)
      // These end the page: this way through the code never shows anything.
      return found.lib === 'next/navigation' &&
        /^(notFound|redirect|permanentRedirect|forbidden|unauthorized)$/.test(found.name)
        ? { t: 'alt', a: [] }
        : ANY;
    const fn = this.component(found.value);
    return fn ? this.body(fn.fn, fn.scope, null, this.used(scope, e)) : ANY;
  }

  private renderValue(v: Value): Pattern {
    if (!v || 'props' in v) return ANY;
    if ('nodes' in v) return v.nodes;
    return isFn(v.expr) ? NONE : this.render(v.expr, v.scope);
  }

  private used(scope: Scope, at: ts.Node) {
    return { path: `${scope.path}>${scope.file}:${String(at.getStart())}`, stack: scope.stack };
  }

  /** What a function can return, given what it was called with. */
  private body(fn: Fn, up: Scope, given: Value, from: { path: string; stack: ts.Node[] }): Pattern {
    if (from.stack.includes(fn) || this.budget-- <= 0 || !fn.body) return ANY;
    const scope: Scope = {
      file: up.file,
      vars: new Map(),
      up,
      path: from.path,
      stack: [...from.stack, fn],
    };
    for (const p of fn.parameters) for (const n of namesIn(p.name)) scope.vars.set(n, null);
    const [props] = fn.parameters;
    if (props && given && 'props' in given) this.bind(props.name, given, scope, up);
    if (!ts.isBlock(fn.body)) return this.render(fn.body, scope);

    const visit = (n: ts.Node, on: (n: ts.Node) => void) => {
      ts.forEachChild(n, (c) => {
        if (ts.isFunctionLike(c) || ts.isClassLike(c)) return;
        on(c);
        visit(c, on);
      });
    };
    // shortcut: names from inner blocks share the function's scope; two of one name keep the last.
    this.addNames(fn.body.statements, scope);
    const returned: (ts.Expression | undefined)[] = [];
    visit(fn.body, (n) => {
      if (ts.isBlock(n)) this.addNames(n.statements, scope);
      if (ts.isReturnStatement(n)) returned.push(n.expression);
    });
    const all = returned.map((e) => this.render(e, scope));
    return all.length === 0 ? NONE : { t: 'alt', a: all };
  }

  private bind(
    name: ts.BindingName,
    given: { props: Map<string, Value>; open: boolean },
    scope: Scope,
    up: Scope,
  ) {
    if (ts.isIdentifier(name)) scope.vars.set(name.text, given);
    if (!ts.isObjectBindingPattern(name)) return;
    const left = new Map(given.props);
    for (const b of name.elements) {
      if (!ts.isIdentifier(b.name)) continue;
      if (b.dotDotDotToken) {
        scope.vars.set(b.name.text, { props: left, open: given.open });
        continue;
      }
      const key =
        b.propertyName && ts.isIdentifier(b.propertyName) ? b.propertyName.text : b.name.text;
      const value = left.get(key);
      left.delete(key);
      if (value !== undefined) scope.vars.set(b.name.text, value);
      else if (!given.open)
        scope.vars.set(
          b.name.text,
          b.initializer ? { expr: b.initializer, scope: up } : { nodes: NONE },
        );
    }
  }

  private children(nodes: readonly ts.JsxChild[], scope: Scope): Pattern {
    const a = nodes.flatMap((c) => {
      if (ts.isJsxText(c)) return [];
      if (!ts.isJsxExpression(c)) return [this.render(c, scope)];
      return c.expression ? [c.dotDotDotToken ? ANY : this.render(c.expression, scope)] : [];
    });
    return { t: 'seq', a };
  }

  private jsx(e: ts.JsxElement | ts.JsxSelfClosingElement, scope: Scope): Pattern {
    const tag = ts.isJsxElement(e) ? e.openingElement : e;
    const name = tag.tagName.getText();
    const inside =
      ts.isJsxElement(e) && e.children.some((c) => !ts.isJsxText(c) || c.text.trim() !== '')
        ? this.children(e.children, scope)
        : null;
    const { props, open } = this.propsOf(tag, scope);
    if (inside) props.set('children', { nodes: inside });
    const wrapped: Pattern = inside ? { t: 'wrap', p: inside } : ANY;
    const host = (el: string | null, lib: string | null) =>
      this.host(tag, scope, { tag: el, lib, props, open });

    if (/^[a-z][\w-]*$/.test(name))
      return SKIPPED.has(name) ? NONE : host(name.toLowerCase(), null);
    if (/(^|\.)(Fragment|Suspense|StrictMode|Provider)$/.test(name)) return inside ?? NONE;
    if (name.includes('.')) return wrapped;
    const found = this.lookup(name, scope);
    if ('lib' in found) {
      if (found.lib === 'next/image') return host('img', found.lib);
      if (found.lib === 'next/link') return host('a', found.lib);
      return found.lib === 'next/script' ? NONE : wrapped;
    }
    const fn = this.component(found.value);
    if (fn) return this.body(fn.fn, fn.scope, { props, open }, this.used(scope, tag));
    // A name inside this function, such as `as: Tag`: one element, of a kind only known while it runs.
    for (let s: Scope | null = scope; s; s = s.up)
      if (s.up && s.vars.has(name)) return host(null, null);
    return wrapped;
  }

  private propsOf(tag: ts.JsxOpeningLikeElement, scope: Scope) {
    const props = new Map<string, Value>();
    let open = false;
    for (const a of tag.attributes.properties) {
      if (ts.isJsxAttribute(a)) {
        const init = a.initializer;
        const expr = init && ts.isJsxExpression(init) ? init.expression : init;
        props.set(a.name.getText(), { expr: expr ?? ts.factory.createTrue(), scope });
        continue;
      }
      const e = bare(a.expression);
      const found = e && ts.isIdentifier(e) ? this.lookup(e.text, scope) : { value: null };
      if ('value' in found && found.value && 'props' in found.value) {
        for (const [k, v] of found.value.props) props.set(k, v);
        if (!found.value.open) continue;
      }
      // Unknown attributes can replace any written before them.
      open = true;
      for (const k of props.keys()) props.set(k, null);
    }
    return { props, open };
  }

  private host(
    at: ts.JsxOpeningLikeElement,
    scope: Scope,
    el: { tag: string | null; lib: string | null; props: Map<string, Value>; open: boolean },
  ): Host {
    const attrs = new Map<string, Attr>();
    for (const [name, value] of el.props) {
      if (/^on[A-Z]/.test(name) || /^suppress/.test(name) || NOT_ATTRS.has(name)) continue;
      const words = this.wordsOf(value, 0);
      const plain = words !== null && !/(?<!\\)[.*(|?]/.test(words);
      attrs.set(attrName(name), {
        re: words === null ? null : new RegExp(`^(?:${words})$`, 's'),
        exact: plain ? words.replace(/\\(.)/g, '$1') : null,
      });
    }
    let kids: Pattern | undefined;
    const read = (): Pattern => {
      if (el.props.has('dangerouslySetInnerHTML')) return ANY;
      const children = el.props.get('children');
      return children === undefined ? (el.open ? ANY : NONE) : this.renderValue(children);
    };
    return {
      t: 'host',
      tag: el.tag,
      src: el.tag === null ? null : { file: scope.file, at: at.getStart() },
      path: this.used(scope, at).path,
      lib: el.lib,
      attrs,
      open: el.open,
      kids: () => (kids ??= read()),
    };
  }
}
