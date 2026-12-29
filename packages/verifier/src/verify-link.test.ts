// A vague link joined to its heading (FR-39, D-108): no rule can say it was a problem, so the check is
// on the name itself, on a copy of the page.
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verify } from './verify.ts';

const doc = (body: string) =>
  `<!doctype html><html lang="en"><head><title>Blog</title></head><body><main><h1>Blog</h1>${body}</main></body></html>`;
const CARD = '<h2>Glazing &amp; firing</h2><p>Start.</p><a class="m" href="/g">Read more</a>';
const JOINED = CARD.replace('<h2>', '<h2 id="g">').replace(
  '<a ',
  '<a id="gl" aria-labelledby="gl g" ',
);

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
}, 60_000);
afterAll(() => browser.close());

const run = (after: string, before = CARD, target = 'a.m') =>
  verify(
    browser,
    {
      files: { 'index.html': doc(before) },
      page: 'index.html',
      finding: { engine_rule: 'vague-link', target },
      patch: { path: 'index.html', after: doc(after) },
    },
    { evidence: true },
  );

describe('a vague link', { timeout: 60_000 }, () => {
  it('FR-39: passes when the name is the words on screen, then the heading', async () => {
    expect(await run(JOINED)).toMatchObject({
      status: 'passed',
      violationResolved: true,
      newViolations: 0,
      visualDiffRatio: 0,
      evidence: {
        before: expect.stringContaining('link "Read more"') as string,
        after: expect.stringContaining('link "Read more Glazing & firing"') as string,
      },
    });
  });

  it.each([
    ['the reference points nowhere, so nothing changed', JOINED.replace('"gl g"', '"gl gone"')],
    ['the words on screen are not first', JOINED.replace('"gl g"', '"g gl"')],
  ])('FR-39: fails when %s', async (_why, after) => {
    expect(await run(after)).toMatchObject({
      status: 'failed',
      reasons: ['violation_not_resolved'],
    });
  });

  it('FR-39: fails when a link to somewhere else has the same name', async () => {
    const other = '<a href="/other">Read more Glazing &amp; firing</a>';
    expect(await run(JOINED + other, CARD + other)).toMatchObject({ status: 'failed' });
    const same = '<a href="/g">Read more Glazing &amp; firing</a>';
    expect(await run(JOINED + same, CARD + same)).toMatchObject({ status: 'passed' });
  });

  it('FR-39: an old problem on the same link is not a new one because the link now has an id', async () => {
    const faint = (s: string) => s.replace('<a ', '<a style="color:#ccc;background:#fff" ');
    expect(await run(faint(JOINED), faint(CARD))).toMatchObject({
      status: 'passed',
      newViolations: 0,
    });
  });

  it('FR-39: a link that is not on the copy is left alone', async () => {
    expect(await run(JOINED, CARD, 'a.gone')).toMatchObject({ status: 'unmapped' });
  });
});
