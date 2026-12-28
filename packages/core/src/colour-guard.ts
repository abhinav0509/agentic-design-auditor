// The guard for style sheets (FR-18, D-096). Pure code, security critical: one `color` value may
// become a plain six-digit colour, at the position the scan found, and nothing else may change.
import { contentHash, safePath, type GuardReason, type GuardResult } from './guard.ts';

/** Where the scan found the declaration, and its value. The scanner's ColourCause satisfies this. */
export type ColourPosition = {
  /** Zero-based, as Chromium counts: UTF-16 units, only \n ends a line, a byte order mark left out. */
  range: { startLine: number; startColumn: number; endLine: number; endColumn: number };
  value: string;
};

/** A colour fix's new value, stored beside its proposal so a reviewer can type another (FR-24). */
export type ColourOp = { op: 'set_colour'; value: string };

const HEX = /^#[0-9a-f]{6}$/i;
/** A plain six-digit colour, the only value a colour fix may write. */
export const isPlainColour = (value: string) => HEX.test(value);
const NOT_CODE =
  /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n])*"?|'(?:\\[\s\S]|[^'\\\n])*'?|url\(\s*(?!["'\s])(?:\\[\s\S]|[^)\\])*\)?/gi;

/** Comments, strings and addresses become spaces, so text inside them cannot pass for code. */
const codeOnly = (css: string) => css.replace(NOT_CODE, (m) => ' '.repeat(m.length));

/** Where the value starts and ends in the file, or null unless the position holds that `color`. */
function valueSpan(css: string, { range, value }: ColourPosition): [number, number] | null {
  const lines = [css.startsWith('\uFEFF') ? 1 : 0];
  for (const m of css.matchAll(/\n/g)) lines.push(m.index + 1);
  const offset = (line: number, column: number) => {
    const start = lines[line];
    if (start === undefined || !Number.isInteger(column) || column < 0) return null;
    return start + column <= (lines[line + 1] ?? css.length) ? start + column : null;
  };
  const from = offset(range.startLine, range.startColumn);
  const to = offset(range.endLine, range.endColumn);
  if (from === null || to === null || from >= to) return null;

  const code = codeOnly(css);
  // A whole declaration: it follows `{`, `;` or `}`, and ends at its own `;` or before the next one.
  if (!/[{;}]\s*$/.test(code.slice(0, from))) return null;
  const found = /^(color\s*:\s*)([^\s;{}!](?:[^;{}!]*[^\s;{}!])?)\s*(;?)$/i.exec(
    code.slice(from, to).trimEnd(),
  );
  if (!found || (found[3] === '' && !/^\s*(?:[;}]|$)/.test(code.slice(to)))) return null;
  const start = from + (found[1] ?? '').length;
  const end = start + (found[2] ?? '').length;
  // Chromium keeps comments in the value it reports, so both sides are compared without them.
  return code.slice(start, end) === codeOnly(value).trim() ? [start, end] : null;
}

/** The style sheet with that one value changed, or null when it cannot be done safely. */
export function applyColour(css: string, position: ColourPosition, colour: string): string | null {
  const span = valueSpan(css, position);
  return span && HEX.test(colour) ? css.slice(0, span[0]) + colour + css.slice(span[1]) : null;
}

export function guardColour(input: {
  baseHash: string;
  files: { path: string; before: string; after: string }[];
  position: ColourPosition;
}): GuardResult {
  const reasons = new Set<GuardReason>();
  if (input.files.length !== 1) reasons.add('MULTI_FILE');
  if (input.files.some((f) => !safePath(f.path) || !/\.css$/i.test(f.path)))
    reasons.add('PATH_INVALID');

  const file = input.files[0];
  if (file) {
    const { before, after } = file;
    if (contentHash(before) !== input.baseHash) reasons.add('BASE_MISMATCH');
    // Bytes that are not UTF-8 are already lost here, so writing the file back would change them.
    if (before.includes('\uFFFD')) reasons.add('NOT_UTF8');
    const span = valueSpan(before, input.position);
    if (!span) reasons.add('NOT_A_COLOUR');
    if (before === after) reasons.add('EMPTY_PATCH');
    else if (span) {
      const [start, end] = span;
      const newEnd = after.length - (before.length - end);
      if (
        newEnd < start ||
        after.slice(0, start) !== before.slice(0, start) ||
        after.slice(newEnd) !== before.slice(end)
      )
        reasons.add('OUTSIDE_POSITION');
      else if (!HEX.test(after.slice(start, newEnd))) reasons.add('VALUE_UNSAFE');
    }
  }
  const sorted = [...reasons].sort();
  return { ok: sorted.length === 0, reasons: sorted };
}
