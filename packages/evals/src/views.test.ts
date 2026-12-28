import { describe, expect, it } from 'vitest';
import { VIEW_CASES } from './views.ts';

describe('small screen and theme cases', () => {
  it('FR-37: every case is labelled and points at a real element, and good pages are there too', () => {
    const ids = VIEW_CASES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of VIEW_CASES) {
      expect(c.why, c.id).not.toBe('');
      for (const [, selector] of [...c.problems, ...c.check])
        expect(c.html, c.id).toContain(`id="${selector.slice(1)}"`);
    }
    expect(VIEW_CASES.filter((c) => !c.problems.length && !c.check.length)).toHaveLength(13);
    expect(new Set(VIEW_CASES.flatMap((c) => c.problems.map(([rule]) => rule)))).toEqual(
      new Set(['page-scrolls-sideways', 'words-cut-off', 'target-size', 'color-contrast-dark']),
    );
  });
});
