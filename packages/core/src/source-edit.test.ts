// A fix in a component file (FR-47, D-115): one fixed text on one element. The guard sees only the file
// before and after, so it holds whatever wrote the change.
import { describe, expect, it } from 'vitest';
import { contentHash } from './guard.ts';
import { applySourceEdit, guardSource } from './source-edit.ts';

const FILE = 'app/page.tsx';
const SOURCE = `import Image from 'next/image';
import Link from 'next/link';
import { Icon } from './icon';
export default function Page({ user, ...rest }: { user: string }) {
  const n = 1 < 2 ? 'a' : 'b';
  return (
    <main>
      <Image src="/a.png" width={3} />
      <img
        src="/b.png"
        className={n}
      />
      <Link href="/x" className="icon"><svg /></Link>
      <button onClick={() => go()}>
        <svg />
      </button>
      <input name="q" {...rest} />
      <img src="/c.png" alt={user} />
      <img src="/d.png" alt="" />
      <Icon name="x" />
      <p>Hello {user}</p>
    </main>
  );
}
`;
const at = (text: string) => SOURCE.indexOf(text);
const edit = (text: string, name: string, value: string) =>
  applySourceEdit({ path: FILE, source: SOURCE, at: at(text), name, value });
const check = (ruleId: string, after: string, before = SOURCE, path = FILE) =>
  guardSource({ ruleId, baseHash: contentHash(before), files: [{ path, before, after }] });

describe('writing one attribute into a component', () => {
  it.each([
    [
      'image-alt',
      '<Image src',
      'alt',
      'A blue mug',
      '<Image src="/a.png" width={3} alt="A blue mug" />',
    ],
    [
      'link-name',
      '<Link',
      'aria-label',
      'Our shop',
      'className="icon" aria-label="Our shop"><svg />',
    ],
    ['button-name', '<button', 'aria-label', 'Go', '<button onClick={() => go()} aria-label="Go">'],
    ['label', '<input', 'aria-label', 'Search', '<input name="q" {...rest} aria-label="Search" />'],
    ['image-alt', '<img src="/d', 'alt', 'A bowl', '<img src="/d.png" alt="A bowl" />'],
  ])('FR-47: %s on %s', (rule, tag, name, value, expected) => {
    const after = edit(tag, name, value);
    expect(after).toContain(expected);
    expect(check(rule, after)).toEqual({ ok: true, reasons: [] });
  });

  it('FR-47: an element written over several lines keeps its layout', () => {
    const after = edit('<img\n', 'alt', 'A bowl');
    expect(after).toContain('        className={n}\n        alt="A bowl"\n      />');
    expect(check('image-alt', after).ok).toBe(true);
  });

  it('FR-47: words cannot break out of the attribute', () => {
    const after = edit('<Image src', 'alt', 'Mug "blue" & {user}');
    expect(after).toContain('alt="Mug &quot;blue&quot; &amp; {user}"');
    expect(check('image-alt', after).ok).toBe(true);
  });

  it('FR-47: never replaces a value the site works out itself, or a place with no element', () => {
    expect(() => edit('<img src="/c', 'alt', 'x')).toThrow('EDIT_TARGET_NOT_FOUND');
    expect(() => edit('Hello', 'alt', 'x')).toThrow('EDIT_TARGET_NOT_FOUND');
  });
});

describe('the guard for component files refuses', () => {
  const good = () => edit('<Image src', 'alt', 'A blue mug');
  it.each<[string, string, () => string, string]>([
    ['nothing changed', 'image-alt', () => SOURCE, 'EMPTY_PATCH'],
    [
      'a second attribute',
      'image-alt',
      () => good().replace('name="q"', 'name="z"'),
      'STRUCTURE_CHANGED',
    ],
    [
      'two good attributes',
      'image-alt',
      () => good().replace('alt=""', 'alt="A bowl"'),
      'STRUCTURE_CHANGED',
    ],
    ['changed text', 'image-alt', () => good().replace('Hello', 'Bye'), 'STRUCTURE_CHANGED'],
    ['changed code', 'image-alt', () => good().replace('1 < 2', '1 > 2'), 'STRUCTURE_CHANGED'],
    ['a new import', 'image-alt', () => `import 'x';\n${good()}`, 'STRUCTURE_CHANGED'],
    [
      'a value that is code',
      'image-alt',
      () => good().replace('alt="A blue mug"', 'alt={steal()}'),
      'VALUE_UNSAFE',
    ],
    [
      'an address as a value',
      'image-alt',
      () => good().replace('A blue mug', 'https://x.test'),
      'VALUE_UNSAFE',
    ],
    ['an empty name', 'link-name', () => edit('<Link', 'aria-label', ' '), 'VALUE_UNSAFE'],
    [
      'a name that says nothing',
      'link-name',
      () => edit('<Link', 'aria-label', 'Link'),
      'VALUE_UNSAFE',
    ],
    [
      'an attribute for another rule',
      'image-alt',
      () => edit('<button', 'aria-label', 'Go'),
      'ATTRIBUTE_NOT_ALLOWED',
    ],
    [
      'an event handler',
      'button-name',
      () => edit('<button', 'onclick', 'x'),
      'ATTRIBUTE_NOT_ALLOWED',
    ],
    [
      'a component it cannot see into',
      'image-alt',
      () => edit('<Icon', 'alt', 'x'),
      'ATTRIBUTE_NOT_ALLOWED',
    ],
    [
      'raw HTML',
      'image-alt',
      () => edit('<Image src', 'dangerouslySetInnerHTML', 'x'),
      'ATTRIBUTE_NOT_ALLOWED',
    ],
    [
      'a file that no longer reads',
      'image-alt',
      () => good().replace('</main>', ''),
      'STRUCTURE_CHANGED',
    ],
    ['a rule with no fix here', 'region', good, 'UNKNOWN_RULE'],
  ])('FR-47: %s', (_name, rule, after, reason) => {
    const r = check(rule, after());
    expect(r.ok).toBe(false);
    expect(r.reasons).toContain(reason);
  });

  it('FR-47: a value taken away, a wrong file, a wrong base and two files', () => {
    const removed = SOURCE.replace(' alt=""', '');
    expect(check('image-alt', removed).ok).toBe(false);
    expect(check('image-alt', good(), SOURCE, 'next.config.js').reasons).toEqual(['PATH_INVALID']);
    expect(check('image-alt', good(), SOURCE, '../app/page.tsx').reasons).toEqual(['PATH_INVALID']);
    const f = { path: FILE, before: SOURCE, after: good() };
    expect(
      guardSource({ ruleId: 'image-alt', baseHash: contentHash('x'), files: [f] }).reasons,
    ).toEqual(['BASE_MISMATCH']);
    expect(
      guardSource({ ruleId: 'image-alt', baseHash: contentHash(SOURCE), files: [f, f] }).reasons,
    ).toEqual(['MULTI_FILE']);
  });

  it('FR-47: something that only looks like next/image is not a picture', () => {
    const mine = SOURCE.replace("'next/image'", "'./my-image'");
    const after = applySourceEdit({
      path: FILE,
      source: mine,
      at: mine.indexOf('<Image src'),
      name: 'alt',
      value: 'A mug',
    });
    expect(check('image-alt', after, mine).reasons).toEqual(['ATTRIBUTE_NOT_ALLOWED']);
  });
});
