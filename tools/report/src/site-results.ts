// `pnpm site results <address>` (FR-42, D-111): what people decided, in plain words and plain counts.
import type { ScanResults } from '@beacon/db';

const count = (n: number, one: string, many = `${one}s`) => `${String(n)} ${n === 1 ? one : many}`;
/** Titles and reasons are other people's words: on one line, and with no control characters. */
const plain = (s: string) => s.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();

export function resultLines(r: ScanResults): string[] {
  const day = r.startedAt?.toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' });
  const took =
    r.seconds === null
      ? r.status
      : `${String(Math.floor(r.seconds / 60))} min ${String(r.seconds % 60)} s`;
  const cost =
    r.costMicros === null
      ? 'cost not known, because it shared its time with another scan or has not finished'
      : `$${(r.costMicros / 1e6).toFixed(2)}`;
  return [
    `Scan of ${day ?? 'a day not known'}: ${count(r.pages, 'page')}, ${count(r.problems, 'problem')}, ${took}, ${cost}`,
    ...(r.pagesFailed ? [`  ${count(r.pagesFailed, 'page')} could not be scanned`] : []),
    ...(r.offered
      ? [
          `  ${count(r.offered, 'fix', 'fixes')} offered: ${String(r.accepted)} accepted, ${String(r.edited)} edited, ${String(r.rejected.length)} rejected, ${String(r.undecided)} not decided`,
        ]
      : []),
    ...r.rejected.map(
      (x) => `    Rejected: ${plain(x.title)}: ${x.reason ? plain(x.reason) : 'no reason given'}`,
    ),
    ...(r.undone ? [`  ${count(r.undone, 'fix', 'fixes')} undone later`] : []),
    ...(r.questions ? [`  ${count(r.questions, 'question')}, ${String(r.answered)} answered`] : []),
    ...(r.previews
      ? [
          `  ${count(r.previews, 'fix', 'fixes')} made from the address alone. Nobody can accept or reject those in Tenji, so write the answers on the record sheet.`,
        ]
      : []),
  ];
}
