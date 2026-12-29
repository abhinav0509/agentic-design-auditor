import { describe, expect, it } from 'vitest';
import { plainOf, undecidedOf } from './plain.ts';

describe('the words for what the first pilot added', () => {
  it('FR-43: a hint used as a label is explained, with what to do about it', () => {
    const { title, why } = plainOf('hint-as-label') ?? {};
    expect(title).toBe('Form fields lose their only label when someone types');
    expect(why).toContain('Put a label above the field');
    expect(undecidedOf('label-not-joined', '').title).toBe(
      'Are these words the label of the field?',
    );
  });

  it('FR-37: sideways scrolling covers a part of a page too', () => {
    expect(plainOf('page-scrolls-sideways')?.why).toContain(
      'The whole page does it, or a part of it.',
    );
  });
});
