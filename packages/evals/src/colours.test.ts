import { contrastRatio } from '@beacon/core';
import { describe, expect, it } from 'vitest';
import { COLOUR_CASES } from './colours.ts';

describe('contrast cases', () => {
  it('FR-18: covers every kind the plan names, with each label complete', () => {
    const ids = COLOUR_CASES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(
      expect.arrayContaining([
        ...['shop-price', 'inherited', 'shared-variable', 'light-on-dark', 'large-text'],
        ...['two-backgrounds', 'also-good-text', 'photo', 'faded', 'media-rule', 'important'],
        'other-site',
      ]),
    );
    for (const c of COLOUR_CASES) {
      expect(c.why, c.id).not.toBe('');
      expect(c.texts.length > 0, c.id).toBe(c.expect !== 'nothing');
      if (c.expect !== 'fix') continue;
      const lines = (c.files['style.css'] ?? '').split('\n');
      expect(lines.filter((l) => l.startsWith(c.line)).length, c.id).toBe(1);
    }
  });

  it('FR-18: the two near-miss colours really are on the right side of the limit', () => {
    expect(contrastRatio('#767676', '#ffffff')).toBeGreaterThan(4.5);
    expect(contrastRatio('#a8643a', '#f6f1e8')).toBeGreaterThan(3);
    expect(contrastRatio('#a8643a', '#f6f1e8')).toBeLessThan(4.5);
  });
});
