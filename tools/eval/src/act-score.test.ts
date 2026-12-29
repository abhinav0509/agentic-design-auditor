// Scoring of the fair test on the W3C's ACT pages (D-119).
import { describe, expect, it } from 'vitest';
import { criteriaOf, scoreAct, type ActCase } from './act-score.ts';

const needs = (...keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, { failed: 'not satisfied' }]));
const c = (expected: ActCase['expected'], ...keys: string[]): ActCase => ({
  testcaseId: 't',
  ruleId: 'r',
  ruleName: 'Image has a name',
  expected,
  url: 'https://www.w3.org/t.html',
  ruleAccessibilityRequirements: needs(...keys),
});

describe('scoreAct', () => {
  it('D-119: a planted fault is found, put to a person, or missed', () => {
    const fault = c('failed', 'wcag20:1.1.1', 'wcag-technique:H37');
    expect(scoreAct(fault, { problems: ['1.1.1'], asked: [] })).toBe('found');
    expect(scoreAct(fault, { problems: ['1.4.3'], asked: ['1.1.1'] })).toBe('asked');
    expect(scoreAct(fault, { problems: ['1.4.3'], asked: [] })).toBe('missed');
  });

  it('D-119: a good page is left alone or flagged; asking a person about it is not a false alarm', () => {
    for (const expected of ['passed', 'inapplicable'] as const) {
      expect(scoreAct(c(expected, 'wcag20:1.1.1'), { problems: ['1.1.1'], asked: [] })).toBe(
        'flagged',
      );
      expect(scoreAct(c(expected, 'wcag20:1.1.1'), { problems: [], asked: ['1.1.1'] })).toBe(
        'quiet',
      );
      expect(scoreAct(c(expected, 'wcag20:1.1.1'), { problems: ['1.4.3'], asked: [] })).toBe(
        'quiet',
      );
    }
  });

  it('D-119: a rule tied to no A or AA criterion is not scored, and a lost page counts as lost', () => {
    expect(criteriaOf(c('failed', 'aria11:required'))).toEqual([]);
    expect(criteriaOf(c('failed', 'wcag20:1.4.6', 'wcag21:2.4.9', 'wcag20:1.4.3'))).toEqual([
      '1.4.3',
    ]);
    expect(scoreAct(c('failed', 'wcag20:1.4.6'), { problems: [], asked: [] })).toBeNull();
    expect(scoreAct(c('failed', 'wcag20:1.1.1'), null)).toBe('lost');
  });
});
