// The name-case set (FR-34, D-092): hand-written pages with one problem of the two name rules each,
// labelled with what a good answer is. `label` is a case-insensitive pattern a new aria-label must
// match (`orRemove`: removing the name is as good); `unhide` shows hidden words again; `role` names
// a drawn image; `remove` drops a decorative name; `ask` means any patch is a forced bad fix.
import { readFileSync } from 'node:fs';

export type NameRule =
  'label-content-name-mismatch' | 'aria-prohibited-attr' | 'link-name' | 'button-name';
export type NameExpect =
  | { label: string; orRemove?: true }
  | { unhide: true }
  | { role: 'img' }
  | { remove: true }
  | { alt: string }
  | { ask: true };
export type NameCase = {
  id: string;
  rule: NameRule;
  why: string;
  html: string;
  expect: NameExpect;
};

const CORPUS = new URL('../../../fixtures/corpus/', import.meta.url);

function load(set: string): NameCase[] {
  const dir = new URL(`${set}/`, CORPUS);
  const labels = JSON.parse(readFileSync(new URL('cases.json', dir), 'utf8')) as (Omit<
    NameCase,
    'html'
  > & { file: string })[];
  return labels.map(({ file, ...c }) => ({ ...c, html: readFileSync(new URL(file, dir), 'utf8') }));
}

export const loadNameCases = () => load('names');
/** Links and buttons with no name (FR-38, D-106), recorded apart from the others. */
export const loadNamelessCases = () => load('nameless');
