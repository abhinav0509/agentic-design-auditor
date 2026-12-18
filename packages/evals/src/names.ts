// The name-case set (FR-34, D-092): hand-written pages with one problem of the two name rules each,
// labelled with what a good answer is. `label` is a case-insensitive pattern a new aria-label must
// match (`orRemove`: removing the name is as good); `unhide` shows hidden words again; `role` names
// a drawn image; `remove` drops a decorative name; `ask` means any patch is a forced bad fix.
import { readFileSync } from 'node:fs';

export type NameRule = 'label-content-name-mismatch' | 'aria-prohibited-attr';
export type NameExpect =
  | { label: string; orRemove?: true }
  | { unhide: true }
  | { role: 'img' }
  | { remove: true }
  | { ask: true };
export type NameCase = {
  id: string;
  rule: NameRule;
  why: string;
  html: string;
  expect: NameExpect;
};

const DIR = new URL('../../../fixtures/corpus/names/', import.meta.url);

export function loadNameCases(): NameCase[] {
  const labels = JSON.parse(readFileSync(new URL('cases.json', DIR), 'utf8')) as (Omit<
    NameCase,
    'html'
  > & { file: string })[];
  return labels.map(({ file, ...c }) => ({ ...c, html: readFileSync(new URL(file, DIR), 'utf8') }));
}
