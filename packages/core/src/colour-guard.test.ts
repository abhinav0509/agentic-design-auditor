// The guard for style sheets (FR-18, docs/plans/contrast-fix.md step 4): one colour value may change,
// at the position the scan found, and every other character must stay as it was.
import { createHash } from 'node:crypto';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyColour, guardColour, type ColourPosition } from './colour-guard.ts';
import { guard, type GuardReason } from './guard.ts';

const hash = (s: string) => `sha256:${createHash('sha256').update(s).digest('hex')}`;
const NEW = '#a05d33';
const SHOP = `:root{--clay:#a8643a}
.btn{background:var(--clay);color:#fff}
.price{color:var(--clay);margin:0}
`;

/** Where `declaration` sits, counted as Chromium counts: only \n ends a line, a byte order mark left out. */
function at(css: string, declaration: string, value: string): ColourPosition {
  const text = css.replace(/^\uFEFF/, '');
  const index = text.indexOf(declaration);
  if (index < 0) throw new Error(`fixture lacks ${declaration}`);
  const point = (offset: number) => {
    const lines = text.slice(0, offset).split('\n');
    return { line: lines.length - 1, column: lines.at(-1)?.length ?? 0 };
  };
  const [start, end] = [point(index), point(index + declaration.length)];
  return {
    range: {
      startLine: start.line,
      startColumn: start.column,
      endLine: end.line,
      endColumn: end.column,
    },
    value,
  };
}
const PRICE = at(SHOP, 'color:var(--clay);', 'var(--clay)');

const check = (after: string, before = SHOP, position = PRICE, path = 'style.css') =>
  guardColour({ baseHash: hash(before), files: [{ path, before, after }], position });
const rejects = (result: ReturnType<typeof guardColour>, reason: GuardReason) => {
  expect(result.ok).toBe(false);
  expect(result.reasons).toContain(reason);
};

describe('changes one colour value and nothing else', () => {
  it.each<[string, string, string, string, string]>([
    [
      'the shop',
      SHOP,
      'color:var(--clay);',
      'var(--clay)',
      SHOP.replace('color:var(--clay);', `color:${NEW};`),
    ],
    ['no semicolon at the end', '.a{color:#777}', 'color:#777', '#777', `.a{color:${NEW}}`],
    [
      'spaces and capitals',
      '.a { COLOR : Gray ; }',
      'COLOR : Gray ;',
      'Gray',
      `.a { COLOR : ${NEW} ; }`,
    ],
    ['a byte order mark', '\uFEFF.a{color:#777}', 'color:#777', '#777', `\uFEFF.a{color:${NEW}}`],
    [
      'CRLF lines and emoji',
      '/* 🫖 */\r\n/* 🫖 */ .a{color:#777;}\r\n',
      'color:#777;',
      '#777',
      `/* 🫖 */\r\n/* 🫖 */ .a{color:${NEW};}\r\n`,
    ],
    [
      'a comment beside the value',
      '.a{color:/* old */#777}',
      'color:/* old */#777',
      '#777',
      `.a{color:/* old */${NEW}}`,
    ],
    [
      'a comment before the declaration',
      '.a{/* { */ color:#777}',
      'color:#777',
      '#777',
      `.a{/* { */ color:${NEW}}`,
    ],
    [
      'a brace inside a string',
      '.a{content:"}/*";color:#777}',
      'color:#777',
      '#777',
      `.a{content:"}/*";color:${NEW}}`,
    ],
    [
      'an address that looks like a comment',
      '.a{background:url(//x.test/*.png);color:#777}',
      'color:#777',
      '#777',
      `.a{background:url(//x.test/*.png);color:${NEW}}`,
    ],
    [
      'after a nested rule',
      '.a{& b{margin:0}color:#777}',
      'color:#777',
      '#777',
      `.a{& b{margin:0}color:${NEW}}`,
    ],
  ])('FR-18: %s', (_name, before, declaration, value, after) => {
    const position = at(before, declaration, value);
    expect(applyColour(before, position, NEW)).toBe(after);
    expect(check(after, before, position)).toEqual({ ok: true, reasons: [] });
  });

  it('FR-18: the HTML guard still refuses this rule', () => {
    const file = {
      path: 'style.css',
      before: SHOP,
      after: SHOP.replace('var(--clay);m', `${NEW};m`),
    };
    expect(
      guard({ ruleId: 'color-contrast', baseHash: hash(SHOP), files: [file] }).reasons,
    ).toContain('UNKNOWN_RULE');
  });
});

describe('refuses everything else', () => {
  const good = SHOP.replace('color:var(--clay);', `color:${NEW};`);

  it.each<[string, string]>([
    ['the brand colour variable', SHOP.replace('#a8643a', NEW)],
    ['the variable as well as the text', good.replace('#a8643a', NEW)],
    ['another rule as well', good.replace('#fff', '#000')],
    ['a space added at the end', `${good} `],
    ['a line ending', good.replace('\n', '\r\n')],
    ['a rule added at the end', `${good}.x{display:none}`],
    ['the property name', SHOP.replace('color:var(--clay);m', `fill:${NEW};m`)],
    ['a byte order mark added', `\uFEFF${good}`],
  ])('FR-18: OUTSIDE_POSITION: %s', (_name, after) => {
    rejects(check(after), 'OUTSIDE_POSITION');
  });

  it.each([
    'red', '#abc', '#a05d33ff', '#a05d3g', 'var(--x)', '', ' #a05d33', '#a05d33!important',
    '#a05d33;display:none', '#a05d33}body{display:none', 'url(https://x.test/a)',
    '#a05d33/**/', 'expression(alert(1))',
  ])('FR-18, NFR-02: VALUE_UNSAFE: %j', (value) => {
    rejects(check(SHOP.replace('color:var(--clay);', `color:${value};`)), 'VALUE_UNSAFE');
    expect(applyColour(SHOP, PRICE, value)).toBeNull();
  }); // prettier-ignore

  it.each<[string, string, string, string]>([
    ['a variable definition', '.a{--color:#777}', 'color:#777', '#777'],
    ['a background', '.a{background-color:#777}', 'color:#777', '#777'],
    ['a different property', '.a{fill:#777}', 'fill:#777', '#777'],
    ['a copy inside a comment', '.a{/*;color:#777;*/}', 'color:#777;', '#777'],
    ['a copy inside a string', '.a{content:";color:#777;"}', 'color:#777;', '#777'],
    ['a value that is not the one the scan saw', '.a{color:#777}', 'color:#777', '#888'],
    ['only part of the declaration', '.a{color:#777777}', 'color:#777', '#777'],
    ['two declarations', '.a{color:#777;margin:0}', 'color:#777;margin:0', '#777;margin:0'],
    ['important', '.a{color:#777!important}', 'color:#777!important', '#777!important'],
    ['text that is not a declaration', '.a:hover{margin:0}', 'hover{', ''],
  ])('FR-18: NOT_A_COLOUR: the position holds %s', (_name, before, text, value) => {
    const position = at(before, text, value);
    rejects(check(before.replace('#777', NEW), before, position), 'NOT_A_COLOUR');
    expect(applyColour(before, position, NEW)).toBeNull();
  });

  it.each<[string, Partial<ColourPosition['range']>]>([
    ['a line past the end', { startLine: 99, endLine: 99 }],
    ['a column past the end of its line', { startColumn: 400, endColumn: 418 }],
    ['an end before its start', { endLine: 0, endColumn: 0 }],
    ['a negative line', { startLine: -1 }],
    ['a fraction', { startColumn: 7.5 }],
    ['one column early', { startColumn: PRICE.range.startColumn - 1 }],
    ['one column late', { startColumn: PRICE.range.startColumn + 1 }],
  ])('FR-18: NOT_A_COLOUR: %s', (_name, wrong) => {
    const position = { ...PRICE, range: { ...PRICE.range, ...wrong } };
    rejects(check(good, SHOP, position), 'NOT_A_COLOUR');
    expect(applyColour(SHOP, position, NEW)).toBeNull();
  });

  it('FR-18: BASE_MISMATCH: the file changed since the scan', () => {
    const files = [{ path: 'style.css', before: SHOP, after: good }];
    rejects(guardColour({ baseHash: hash('old'), files, position: PRICE }), 'BASE_MISMATCH');
  });

  it('FR-18: EMPTY_PATCH: nothing changed', () => {
    rejects(check(SHOP), 'EMPTY_PATCH');
  });

  it('FR-18: MULTI_FILE: two files, or none', () => {
    const file = { path: 'style.css', before: SHOP, after: good };
    for (const files of [[file, { ...file, path: 'b.css' }], []])
      rejects(guardColour({ baseHash: hash(SHOP), files, position: PRICE }), 'MULTI_FILE');
  });

  it.each(['../style.css', '/style.css', 'a\\b.css', '', 'index.html', 'style.css.js', '.css/x'])(
    'FR-18: PATH_INVALID: %j',
    (path) => {
      rejects(check(good, SHOP, PRICE, path), 'PATH_INVALID');
    },
  );

  it('FR-18: NOT_UTF8: a file with characters that were lost when it was read', () => {
    const before = `/* caf\uFFFD */\n${SHOP}`;
    const position = at(before, 'color:var(--clay);', 'var(--clay)');
    rejects(
      check(before.replace('color:var(--clay);', `color:${NEW};`), before, position),
      'NOT_UTF8',
    );
  });
});

it('FR-18: whatever is changed, only a six-digit colour at the position gets through', () => {
  const start = SHOP.indexOf('var(--clay);margin');
  const end = start + 'var(--clay)'.length;
  fc.assert(
    fc.property(
      fc.nat(SHOP.length),
      fc.nat(20),
      fc.oneof(fc.string({ maxLength: 12 }), fc.constantFrom(NEW, '#000000', '}', '/*', ';')),
      fc.boolean(),
      (from, length, text, alsoFix) => {
        const base = alsoFix ? SHOP.slice(0, start) + NEW + SHOP.slice(end) : SHOP;
        const after = base.slice(0, from) + text + base.slice(from + length);
        const allowed =
          after.startsWith(SHOP.slice(0, start)) &&
          after.endsWith(SHOP.slice(end)) &&
          /^#[0-9a-f]{6}$/i.test(after.slice(start, after.length - (SHOP.length - end)));
        expect(check(after).ok).toBe(allowed);
      },
    ),
    { numRuns: 2000 },
  );
});
