import { describe, expect, it } from 'vitest';
import { KEYBOARD_CASES } from './keyboard.ts';

describe('keyboard cases', () => {
  it('FR-36: every case is labelled, points at a real element, and there are good pages too', () => {
    const ids = KEYBOARD_CASES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of KEYBOARD_CASES) {
      expect(c.why, c.id).not.toBe('');
      for (const [, selector] of [...c.problems, ...c.check])
        expect(c.html, c.id).toContain(`id="${selector.slice(1)}"`);
    }
    const good = KEYBOARD_CASES.filter((c) => !c.problems.length && !c.check.length);
    expect([good.length, ids.length]).toEqual([15, 29]);
    expect(new Set(KEYBOARD_CASES.flatMap((c) => c.problems.map(([r]) => r)))).toEqual(
      new Set(['keyboard-trap', 'focus-not-visible', 'control-not-reachable']),
    );
  });
});
