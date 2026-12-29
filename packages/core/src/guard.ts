// Patch guard (v1.0 §9.3, addendum A.2). Pure code, security critical: a change passes only if the
// parsed trees differ in nothing but allowed attributes, for the rule being fixed.
import { createHash } from 'node:crypto';
import { parseNodes, type Element, type ParsedNode } from './html.ts';

export const GUARD_REASONS = [
  'ATTRIBUTE_NOT_ALLOWED',
  'BASE_MISMATCH',
  'DANGLING_REFERENCE',
  'DUPLICATE_ID',
  'EMPTY_PATCH',
  'EVENT_HANDLER',
  'FORBIDDEN_ELEMENT',
  'INVALID_HTML',
  'MULTI_FILE',
  'NOT_A_COLOUR',
  'NOT_UTF8',
  'OUTSIDE_POSITION',
  'PATCH_TOO_LARGE',
  'PATH_INVALID',
  'STRUCTURE_CHANGED',
  'TEXT_CHANGED',
  'UNKNOWN_RULE',
  'VALUE_UNSAFE',
] as const;
export type GuardReason = (typeof GUARD_REASONS)[number];

export type GuardInput = {
  ruleId: string;
  baseHash: string;
  files: { path: string; before: string; after: string }[];
};
export type GuardResult = { ok: boolean; reasons: GuardReason[] };

const LABEL_ATTRS = ['aria-label', 'aria-labelledby', 'id'] as const;
const NAME_ATTRS = ['aria-label', 'aria-labelledby'] as const;

/** Which attributes each verified rule may change, per element; '*' is any element (FR-34). */
const RULES: Record<string, Record<string, readonly string[]>> = {
  'image-alt': { img: ['alt'] },
  'html-has-lang': { html: ['lang'] },
  label: { input: LABEL_ATTRS, select: LABEL_ATTRS, textarea: LABEL_ATTRS, label: ['for'] },
  'label-content-name-mismatch': { '*': NAME_ATTRS },
  'aria-prohibited-attr': { '*': [...NAME_ATTRS, 'aria-hidden', 'role'] },
  'link-name': { a: ['aria-label'], img: ['alt'] },
  'button-name': { button: ['aria-label'], img: ['alt'] },
  // Tenji's own check (FR-39): a vague link takes its name from itself and one heading.
  'vague-link': {
    a: ['id', 'aria-labelledby'],
    ...Object.fromEntries(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((h) => [h, ['id']])),
  },
};
/** The element that has no name, for the two rules about that (FR-38). */
const NAMELESS: Record<string, string> = { 'link-name': 'a', 'button-name': 'button' };
const allowed = (policy: Record<string, readonly string[]> | undefined, tag: string) =>
  policy?.[tag] ?? policy?.['*'] ?? [];

/** A fix may only remove aria-hidden (it never hides content) and only add a role (never change one). */
const REMOVE_ONLY = new Set(['aria-hidden']);
const ADD_ONLY = new Set(['role']);

const MAX_CHANGED_LINES = 30; // v1.0 §9.2

const FORBIDDEN = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed',
  'link', 'meta', 'base', 'form', 'template', 'noscript',
]); // prettier-ignore

// Parse errors about raw characters are left to the value checks (VALUE_UNSAFE / TEXT_CHANGED).
const CHARACTER_ERRORS = new Set([
  'control-character-in-input-stream',
  'noncharacter-in-input-stream',
  'surrogate-in-input-stream',
]);

const UNSAFE_TEXT =
  /[<>\p{Cc}\p{Cs}\p{Noncharacter_Code_Point}‪-‮⁦-⁩]|[a-z][a-z0-9+.-]*:\/\/|(?:javascript|vbscript):|\bdata:\S/iu;
const ID = /^[A-Za-z][\w:.-]{0,63}$/;
const ids = (v: string) => v.trim().split(/\s+/);

export const VALUE_OK: Record<string, (v: string) => boolean> = {
  alt: (v) => v.length <= 250 && !UNSAFE_TEXT.test(v),
  'aria-label': (v) => v.trim().length > 0 && v.length <= 120 && !UNSAFE_TEXT.test(v),
  'aria-labelledby': (v) => v.trim().length > 0 && ids(v).every((id) => ID.test(id)),
  id: (v) => ID.test(v),
  for: (v) => ID.test(v),
  lang: (v) => /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(v),
  role: (v) => v === 'img', // an icon that carries meaning may be named (FR-34)
};

/** A name that says nothing, or is an address or a file name (FR-38). */
export const EMPTY_NAME =
  /^\s*(?:(?:link|button|icon|image|img|picture|photo|graphic|svg)?\s*|(?:www\.|[./#]).*|\S+\.[a-z]{2,5}(?:\/\S*)?)$/i;

const attrOf = (el: Element, name: string) => el.attrs.find((a) => a.name === name)?.value ?? '';

/** Whether an element has words, a title or a label that already name it, outside aria-hidden. */
function hasName(el: Element): boolean {
  if (attrOf(el, 'aria-label').trim() || attrOf(el, 'aria-labelledby').trim()) return true;
  if (attrOf(el, 'title').trim() || (el.tagName === 'img' && attrOf(el, 'alt').trim())) return true;
  return el.childNodes.some((c) => {
    if (c.nodeName === '#text' && 'value' in c) return c.value.trim() !== '';
    return 'tagName' in c && attrOf(c, 'aria-hidden') !== 'true' && hasName(c);
  });
}

/** The link or button around an element, or the element itself. */
function closest(el: Element, tag: string): Element | undefined {
  for (let e: Element['parentNode'] | Element = el; e; e = 'parentNode' in e ? e.parentNode : null)
    if ('tagName' in e && e.tagName === tag) return e;
  return undefined;
}

/**
 * A vague link's fix (FR-39): one link with no name of its own is now named by itself, then by one
 * heading, and nothing but those two elements changed.
 */
function joinsHeading(before: Element[], after: Element[]): boolean {
  const changed = after.flatMap((el, i) => {
    const was = attrsOf(before[i] ?? el);
    return el.attrs.some((a) => was.get(a.name) !== a.value) ? [{ el, was }] : [];
  });
  const [link, ...others] = changed.filter(({ el }) => el.tagName === 'a');
  if (!link || others.length > 0) return false;
  if (['aria-label', 'aria-labelledby', 'title'].some((n) => link.was.has(n))) return false;
  const [own, ref, ...more] = ids(attrOf(link.el, 'aria-labelledby'));
  if (!own || !ref || own === ref || more.length > 0 || own !== attrOf(link.el, 'id')) return false;
  const heading = after.find((e) => attrOf(e, 'id') === ref);
  // A reference to nothing has its own reason, DANGLING_REFERENCE.
  if (heading && !/^h[1-6]$/.test(heading.tagName)) return false;
  return changed.every(({ el }) => el === link.el || el === heading);
}

export const contentHash = (s: string) => `sha256:${createHash('sha256').update(s).digest('hex')}`;

export function safePath(path: string): boolean {
  if (path === '' || path.startsWith('/') || path.includes('\\') || /^[A-Za-z]:/.test(path)) {
    return false;
  }
  return path.split('/').every((s) => s !== '' && s !== '.' && s !== '..' && !s.includes('\0'));
}

const elementsOf = (nodes: ParsedNode[]): Element[] =>
  nodes.flatMap((n) => (n.kind === 'element' ? [n.element] : []));
const attrsOf = (el: Element) => new Map(el.attrs.map((a) => [a.name, a.value]));

/** Counts of each key; used to spot anything that appears more often after than before. */
function grew(before: string[], after: string[]): boolean {
  const count = new Map<string, number>();
  for (const k of before) count.set(k, (count.get(k) ?? 0) + 1);
  for (const k of after) {
    const left = (count.get(k) ?? 0) - 1;
    if (left < 0) return true;
    count.set(k, left);
  }
  return false;
}

export function changedLines(before: string, after: string): number {
  const a = before.split('\n');
  const b = after.split('\n');
  let changed = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) changed++;
  return changed;
}

function compare(before: string, after: string, ruleId: string, reasons: Set<GuardReason>) {
  const policy = RULES[ruleId];
  const nameless = NAMELESS[ruleId];
  let changed = 0;
  const b = parseNodes(before);
  const a = parseNodes(after);
  const realErrors = (errs: { code: string }[]) =>
    errs.filter((e) => !CHARACTER_ERRORS.has(e.code));
  if (realErrors(a.errors).length > realErrors(b.errors).length) reasons.add('INVALID_HTML');
  if (changedLines(before, after) > MAX_CHANGED_LINES) reasons.add('PATCH_TOO_LARGE');

  const elB = elementsOf(b.nodes);
  const elA = elementsOf(a.nodes);
  const tags = (els: Element[]) => els.map((e) => e.tagName);
  const forbidden = (els: Element[]) => tags(els).filter((t) => FORBIDDEN.has(t));
  const handlers = (els: Element[]) =>
    els.flatMap((e) =>
      e.attrs.filter((x) => /^on/i.test(x.name)).map((x) => `${e.tagName} ${x.name}=${x.value}`),
    );
  const idList = (els: Element[]) =>
    els.flatMap((e) => e.attrs.filter((x) => x.name === 'id').map((x) => x.value));

  if (grew(forbidden(elB), forbidden(elA))) reasons.add('FORBIDDEN_ELEMENT');
  if (grew(handlers(elB), handlers(elA))) reasons.add('EVENT_HANDLER');
  if (grew(idList(elB), idList(elA)) && new Set(idList(elA)).size < idList(elA).length) {
    reasons.add('DUPLICATE_ID');
  }

  const texts = (nodes: ParsedNode[]) =>
    nodes.flatMap((n) => (n.kind === 'element' ? [] : [`${n.kind}:${n.value}`]));
  if (texts(b.nodes).join('\u0000') !== texts(a.nodes).join('\u0000')) reasons.add('TEXT_CHANGED');

  if (tags(elB).join(' ') !== tags(elA).join(' ')) {
    reasons.add('STRUCTURE_CHANGED');
    return; // attributes can only be compared element by element when the structure matches
  }
  // Same tags but the same elements in a different order (ignoring rule-editable attributes).
  const identity = (e: Element) =>
    [
      e.tagName,
      ...e.attrs
        .filter((x) => !allowed(policy, e.tagName).includes(x.name))
        .map((x) => `${x.name}=${x.value}`)
        .sort(),
    ].join('\u0000');
  const idB = elB.map(identity);
  const idA = elA.map(identity);
  if (idB.join('\u0001') !== idA.join('\u0001') && !grew(idB, idA) && !grew(idA, idB)) {
    reasons.add('STRUCTURE_CHANGED');
    return;
  }

  if (ruleId === 'vague-link' && !joinsHeading(elB, elA)) reasons.add('OUTSIDE_POSITION');
  const existingIds = new Set(idList(elA));
  elA.forEach((after, i) => {
    const before = elB[i];
    if (!before) return;
    const was = attrsOf(before);
    const now = attrsOf(after);
    if (nameless && after.attrs.some((x) => was.get(x.name) !== x.value)) {
      const around = closest(before, nameless);
      if (++changed > 1 || !around || hasName(around)) reasons.add('OUTSIDE_POSITION');
    }
    for (const name of new Set([...was.keys(), ...now.keys()])) {
      const value = now.get(name);
      if (was.get(name) === value) continue;
      if (/^on/i.test(name)) reasons.add('EVENT_HANDLER');
      if (
        !allowed(policy, after.tagName).includes(name) ||
        (value !== undefined && REMOVE_ONLY.has(name)) ||
        ((ADD_ONLY.has(name) || (name === 'id' && ruleId === 'vague-link')) &&
          (value === undefined || was.has(name)))
      ) {
        reasons.add('ATTRIBUTE_NOT_ALLOWED');
        continue;
      }
      if (value === undefined) continue; // removing an allowed attribute
      if (!(VALUE_OK[name]?.(value) ?? false) || (nameless && EMPTY_NAME.test(value))) {
        reasons.add('VALUE_UNSAFE');
        continue;
      }
      if (
        (name === 'for' || name === 'aria-labelledby') &&
        !ids(value).every((id) => existingIds.has(id))
      ) {
        reasons.add('DANGLING_REFERENCE');
      }
    }
  });
}

export function guard(input: GuardInput): GuardResult {
  const reasons = new Set<GuardReason>();
  const policy = RULES[input.ruleId];
  if (!policy) reasons.add('UNKNOWN_RULE');
  if (input.files.length !== 1) reasons.add('MULTI_FILE');
  if (input.files.some((f) => !safePath(f.path))) reasons.add('PATH_INVALID');

  const file = input.files[0];
  if (file) {
    if (contentHash(file.before) !== input.baseHash) reasons.add('BASE_MISMATCH');
    if (file.before === file.after) reasons.add('EMPTY_PATCH');
    else compare(file.before, file.after, input.ruleId, reasons);
  }
  const sorted = [...reasons].sort();
  return { ok: sorted.length === 0, reasons: sorted };
}
