// The name-case set (FR-34, D-092): hand-written pages with one name problem each, labelled with
// what a good answer is.
import { describe, expect, it } from 'vitest';
import { loadNameCases } from './names.ts';

describe('name cases', () => {
  it('FR-34: labels each case of the two name rules with a good answer, including when to ask', () => {
    const cases = loadNameCases();
    expect(cases.map((c) => [c.id, c.rule])).toEqual([
      ['name--home', 'label-content-name-mismatch'],
      ['name--readmore', 'label-content-name-mismatch'],
      ['name--button', 'label-content-name-mismatch'],
      ['name--contradict', 'label-content-name-mismatch'],
      ['name--card', 'label-content-name-mismatch'],
      ['name--split', 'aria-prohibited-attr'],
      ['name--rating', 'aria-prohibited-attr'],
      ['name--divider', 'aria-prohibited-attr'],
    ]);
    expect(cases.filter((c) => 'ask' in c.expect).map((c) => c.id)).toEqual(['name--contradict']);
    for (const c of cases) {
      expect(c.html, c.id).toMatch(/^<!doctype html>/);
      expect(c.why, c.id).not.toBe('');
    }
  });
});
