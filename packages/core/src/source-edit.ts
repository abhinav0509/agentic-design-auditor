// A fix in a component file (FR-47, D-115): one fixed text, in one attribute, on one element. Security
// critical: the guard reads only the file before and after, and accepts nothing but that one change.
import { parseFragment } from 'parse5';
import ts from 'typescript';
import { DomainError } from './errors.ts';
import {
  contentHash,
  EMPTY_NAME,
  safePath,
  VALUE_OK,
  type GuardInput,
  type GuardReason,
  type GuardResult,
} from './guard.ts';

/** Which attribute each rule may write, per element. */
const RULES: Record<string, Record<string, string>> = {
  'image-alt': { img: 'alt' },
  'html-has-lang': { html: 'lang' },
  label: { input: 'aria-label', select: 'aria-label', textarea: 'aria-label' },
  'link-name': { a: 'aria-label', img: 'alt' },
  'button-name': { button: 'aria-label', img: 'alt' },
};
const NAMELESS = new Set(['link-name', 'button-name']);

/** A file of components, which a page is built from; an .html file is the page itself. */
export const isComponent = (path: string) => /\.[jt]sx?$/.test(path);

/** Component files only: never settings or files that run on their own. */
const COMPONENT = /^(?!.*(?:\.config|\.setup|\.test|\.spec|\.stories|\.d)\.[jt]sx?$).*\.[jt]sx?$/;

const parse = (path: string, source: string) =>
  ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    /\.tsx?$/.test(path) ? ts.ScriptKind.TSX : ts.ScriptKind.JSX,
  );

function tagsOf(file: ts.SourceFile): ts.JsxOpeningLikeElement[] {
  const out: ts.JsxOpeningLikeElement[] = [];
  const walk = (n: ts.Node) => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) out.push(n);
    ts.forEachChild(n, walk);
  };
  walk(file);
  return out;
}
const attributesOf = (tag: ts.JsxOpeningLikeElement) =>
  tag.attributes.properties.filter((a) => ts.isJsxAttribute(a));

const escape = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Writes `name="value"` on the element whose tag starts at `at`; other bytes stay as they are. */
export function applySourceEdit(edit: {
  path: string;
  source: string;
  at: number;
  name: string;
  value: string;
}): string {
  const { source, name } = edit;
  const file = parse(edit.path, source);
  const tag = tagsOf(file).find((t) => t.getStart(file) === edit.at);
  if (!tag) throw new DomainError('EDIT_TARGET_NOT_FOUND');
  const text = `${name}="${escape(edit.value)}"`;
  const old = attributesOf(tag).find((a) => a.name.getText(file) === name);
  if (old) {
    // A value the site works out itself is not ours to replace.
    if (!old.initializer || !ts.isStringLiteral(old.initializer))
      throw new DomainError('EDIT_TARGET_NOT_FOUND');
    return source.slice(0, old.getStart(file)) + text + source.slice(old.getEnd());
  }
  // Last, so attributes passed on with {...rest} cannot undo it; on its own line when the others are.
  const last = tag.attributes.properties.at(-1);
  const end = last?.getEnd() ?? (tag.typeArguments ?? tag.tagName).end;
  const gap = last ? source.slice(last.getFullStart(), last.getStart(file)) : ' ';
  return `${source.slice(0, end)}${/^\s*\n\s*$/.test(gap) ? gap : ' '}${text}${source.slice(end)}`;
}

/** The HTML element a tag becomes, or undefined for a component this cannot see into. */
function elementOf(file: ts.SourceFile, tag: ts.JsxOpeningLikeElement): string | undefined {
  const name = tag.tagName.getText(file);
  if (/^[a-z][a-z0-9]*$/.test(name)) return name;
  const from = file.statements.find(
    (s): s is ts.ImportDeclaration =>
      ts.isImportDeclaration(s) && s.importClause?.name?.text === name,
  )?.moduleSpecifier;
  const lib = from && ts.isStringLiteral(from) ? from.text : undefined;
  return lib === 'next/image' ? 'img' : lib === 'next/link' ? 'a' : undefined;
}

/** The one attribute that differs, when everything outside it is the same, byte for byte. */
function oneChange(before: ts.SourceFile, after: ts.SourceFile) {
  const old = tagsOf(before).flatMap(attributesOf);
  for (const tag of tagsOf(after))
    for (const attr of attributesOf(tag)) {
      const start = attr.getStart(after);
      const head = after.text.slice(0, start);
      const tail = after.text.slice(attr.getEnd());
      if (head.trimEnd() + tail === before.text) return { tag, attr, was: undefined };
      const was = old.find((a) => a.getStart(before) === start);
      if (
        was?.name.getText(before) === attr.name.getText(after) &&
        before.text.slice(0, start) === head &&
        before.text.slice(was.getEnd()) === tail
      )
        return { tag, attr, was };
    }
  return undefined;
}

function compare(path: string, before: string, after: string, ruleId: string): GuardReason[] {
  const a = parse(path, after);
  const b = parse(path, before);
  const change = oneChange(b, a);
  if (!change) return ['STRUCTURE_CHANGED'];
  const { tag, attr, was } = change;
  const name = attr.name.getText(a);
  const element = elementOf(a, tag);
  if (element === undefined || RULES[ruleId]?.[element] !== name) return ['ATTRIBUTE_NOT_ALLOWED'];
  const isText = (x: ts.JsxAttribute) => !!x.initializer && ts.isStringLiteral(x.initializer);
  if (!isText(attr) || (was && !isText(was))) return ['VALUE_UNSAFE'];
  // The value as the page will hold it, with &quot; and the like read back.
  const [read] = parseFragment(`<p ${attr.getText(a)}>`).childNodes;
  const value = read && 'attrs' in read ? (read.attrs[0]?.value ?? '') : '';
  const good = VALUE_OK[name]?.(value) && !(NAMELESS.has(ruleId) && EMPTY_NAME.test(value));
  return good ? [] : ['VALUE_UNSAFE'];
}

export function guardSource(input: GuardInput): GuardResult {
  const reasons = new Set<GuardReason>();
  const known = Object.hasOwn(RULES, input.ruleId);
  if (!known) reasons.add('UNKNOWN_RULE');
  if (input.files.length !== 1) reasons.add('MULTI_FILE');
  if (input.files.some((f) => !safePath(f.path) || !COMPONENT.test(f.path)))
    reasons.add('PATH_INVALID');
  const [file] = input.files;
  if (file) {
    if (contentHash(file.before) !== input.baseHash) reasons.add('BASE_MISMATCH');
    if (file.before === file.after) reasons.add('EMPTY_PATCH');
    else if (known)
      for (const r of compare(file.path, file.before, file.after, input.ruleId)) reasons.add(r);
  }
  const sorted = [...reasons].sort();
  return { ok: sorted.length === 0, reasons: sorted };
}
