import { expect, it } from 'vitest';
import { resultLines } from './site-results.ts';

const scan = {
  status: 'ready',
  startedAt: new Date('2026-12-29T09:00:00Z'),
  seconds: 356,
  costMicros: 390_000,
  pages: 6,
  pagesFailed: 0,
  problems: 26,
  previews: 0,
  offered: 14,
  accepted: 9,
  edited: 2,
  rejected: [
    { title: 'Name the logo', reason: 'Not our logo' },
    { title: 'Name the map', reason: null },
  ],
  undecided: 1,
  undone: 1,
  questions: 2,
  answered: 1,
};
const text = (o: Partial<typeof scan> | { costMicros: null } = {}) =>
  resultLines({ ...scan, ...o }).join('\n');

it('FR-42: says in plain words what was decided, with every reason', () => {
  const t = text();
  expect(t).toContain('29 December 2026');
  expect(t).toContain('6 pages, 26 problems, 5 min 56 s, $0.39');
  expect(t).toContain('14 fixes offered: 9 accepted, 2 edited, 2 rejected, 1 not decided');
  expect(t).toContain('Name the logo: Not our logo');
  expect(t).toContain('Name the map: no reason given');
  expect(t).toContain('1 fix undone later');
  expect(t).toContain('2 questions, 1 answered');
  expect(t).not.toContain('%'); // three sites are too few for percentages
});

it('FR-42: never guesses a cost, and says when decisions belong on the sheet', () => {
  expect(text({ costMicros: null })).toContain('cost not known');
  const alone = text({
    offered: 0,
    accepted: 0,
    edited: 0,
    rejected: [],
    undecided: 0,
    undone: 0,
    questions: 0,
    answered: 0,
    previews: 18,
  });
  expect(alone).toContain('18 fixes made from the address alone');
  expect(alone).toContain('record sheet');
  expect(alone).not.toContain('accepted');
});

it('FR-42: a reason cannot control the terminal it is printed in', () => {
  const t = text({ rejected: [{ title: 'a\u001b[2J', reason: 'b\nc' }] });
  expect(t).toContain('Rejected: a [2J: b c');
  expect(t).not.toContain('\u001b');
});
