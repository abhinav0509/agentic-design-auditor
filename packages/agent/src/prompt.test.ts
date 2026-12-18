// The prompt's list of the elements inside a finding's element (FR-34, D-092): offsets the model can
// use in edit ops on them.
import { describe, expect, it } from 'vitest';
import { inside, userPrompt } from './prompt.ts';

const SOURCE =
  '<h1><span aria-label="Let’s talk"><span aria-hidden="true">Let’s</span> <span aria-hidden="true">talk</span></span></h1>';
const AT = SOURCE.indexOf('<span');

describe('inside', () => {
  it('FR-34: lists every element inside, in order, with the offset of its start tag', () => {
    const first = SOURCE.indexOf('<span aria-hidden');
    const second = SOURCE.lastIndexOf('<span aria-hidden');
    expect(inside(SOURCE, AT)).toBe(
      `${String(first)}: <span aria-hidden="true">\n${String(second)}: <span aria-hidden="true">`,
    );
  });

  it('is empty for an offset that starts no element', () => {
    expect(inside(SOURCE, AT + 1)).toBe('');
  });

  it('FR-34: the prompt lists them for aria-prohibited-attr only, escaped like page content', () => {
    const finding = { impact: 'serious', selector: 'span', snippet: '', at: AT, pageText: '' };
    const file = { path: 'index.html', source: SOURCE };
    expect(userPrompt({ ...finding, ruleId: 'aria-prohibited-attr' }, file)).toContain(
      '&lt;span aria-hidden="true"&gt;',
    );
    expect(userPrompt({ ...finding, ruleId: 'label' }, file)).not.toContain('<inside>');
  });
});
