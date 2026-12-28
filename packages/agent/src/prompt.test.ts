// The prompt's list of the elements inside a finding's element (FR-34, D-092): offsets the model can
// use in edit ops on them.
import { describe, expect, it } from 'vitest';
import { inside, PROMPT_VERSION, userPrompt } from './prompt.ts';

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

describe('links and buttons with no name', () => {
  const page = '<a href="/basket"><img src="b.png" alt=""></a>';
  const finding = { impact: 'serious', selector: 'a', snippet: page, at: 0, pageText: '' };
  const file = { path: 'index.html', source: page };

  it('FR-38: the request says what counts as proof of a name, and lists the picture inside', () => {
    for (const ruleId of ['link-name', 'button-name']) {
      const prompt = userPrompt({ ...finding, ruleId }, file);
      expect(prompt).toMatch(/class names, ids and file names are not proof/i);
      expect(prompt).toContain('18: &lt;img src="b.png" alt=""&gt;');
    }
  });

  it('FR-38: requests for the older kinds do not change, so their recorded answers stay valid', () => {
    for (const ruleId of ['label', 'image-alt', 'aria-prohibited-attr'])
      expect(userPrompt({ ...finding, ruleId }, file)).not.toMatch(/not proof/i);
    expect(PROMPT_VERSION).toBe('4');
  });
});
