// A fix for a site built with Next.js (FR-46, FR-47, D-115): written and tested on a copy of the page,
// then carried to the one source line that drew the element. The code is an invented site's; its pages
// were rendered by Next.js. No real model: FakeLlm scripts every turn.
import { FakeLlm, toolUse } from '@beacon/agent/testing';
import { contentHash, guardSource } from '@beacon/core';
import { replacementOf, linesOf } from '@beacon/exporter';
import { scanHtml } from '@beacon/scanner';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runFixJob } from './fix-job.ts';

const ROOT = join(import.meta.dirname, '../../../fixtures/next-site');
const CODE: Record<string, string> = Object.fromEntries(
  readdirSync(join(ROOT, 'code'), { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.\w+$/.test(f))
    .map((f) => [f, readFileSync(join(ROOT, 'code', f), 'utf8')]),
);
const pageOf = (name: string) =>
  readFileSync(join(ROOT, 'pages', `${name}.html`), 'utf8').replace(/ data-loc="[^"]*"/g, '');

let next = 0;
const ids = { uuid: () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}` };
const clock = { now: () => new Date('2026-12-30T10:00:00.000Z') };
let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser.close();
});

/** Scans the page as a run does, and fixes its finding of `rule` on the tag that starts with `tag`. */
async function fix(
  o: { page: string; path: string; rule: string; tag: string },
  ops: (at: number, html: string) => object[],
) {
  const html = pageOf(o.page);
  const url = `https://site.test${o.path}`;
  const { findings, pageText } = await scanHtml(browser, url, html);
  const finding = findings.find((f) => f.rule_id === o.rule && f.html.startsWith(o.tag));
  if (!finding) throw new Error(`no ${o.rule} on ${o.tag}`);
  const llm = new FakeLlm([
    toolUse([
      'submit_proposal',
      {
        kind: 'patch',
        title: 'Name it',
        rationale: 'It has no name.',
        confidence: 0.9,
        ops: ops(html.indexOf(o.tag), html),
      },
    ]),
  ]);
  const result = await runFixJob(
    { browser, llm, clock, ids },
    {
      runId: '11111111-1111-4111-8111-111111111111',
      site: { files: CODE, commitSha: 'abc1234' },
      page: { url, served: html, text: pageText },
      finding,
    },
  );
  return { result, calls: llm.calls.length };
}
const set = (name: string, value: string) => (at: number) => [{ op: 'set_attr', at, name, value }];

describe('a fix for a site built with Next.js', { timeout: 60_000 }, () => {
  it.each([
    [
      { page: 'home', path: '/', rule: 'html-has-lang', tag: '<html' },
      'lang',
      'en',
      'app/layout.jsx',
      '    <html lang="en">\n',
    ],
    [
      { page: 'home', path: '/', rule: 'image-alt', tag: '<img src="/portrait' },
      'alt',
      'Ada Rao at a desk',
      'app/page.jsx',
      '        <img src="/portrait.jpg" className="portrait" width="300" height="300" alt="Ada Rao at a desk" />\n',
    ],
    [
      { page: 'contact', path: '/contact', rule: 'image-alt', tag: '<img src="/logo' },
      'alt',
      'Ada Rao, home',
      'components/Nav.tsx',
      null,
    ],
  ])('FR-47: %o lands in the source as one attribute', async (o, name, value, file, line) => {
    const { result } = await fix(o, set(name, value));
    if (result.kind !== 'proposal') throw new Error(JSON.stringify(result));
    const { proposal: p, status } = result;
    expect(status).toBe('pending');
    expect(p.target.file).toBe(file);
    expect(p.target.page_url).toBe(`https://site.test${o.path}`);
    expect(p.base.content_hash).toBe(contentHash(CODE[file] ?? ''));
    expect(p.verification).toMatchObject({ violation_resolved: true, new_violations: 0 });
    // The saved change applies to the file as it is, and passes the guard for component files.
    const before = CODE[file] ?? '';
    const change = replacementOf(before, p.change?.diff ?? '');
    if (!change) throw new Error('the change does not apply');
    if (line !== null) expect(change.add).toEqual([line]);
    const lines = linesOf(before);
    lines.splice(change.line, change.remove.length, ...change.add);
    const files = [{ path: file, before, after: lines.join('') }];
    expect(guardSource({ ruleId: o.rule, baseHash: contentHash(before), files }).ok).toBe(true);
  });

  it('FR-46: a field that one line draws twice gets no fixed text, and no model is called', async () => {
    const o = { page: 'contact', path: '/contact', rule: 'label', tag: '<select' };
    expect((await fix(o, set('aria-label', 'Topic'))).result.kind).toBe('proposal');
    const cover = {
      page: 'kiln',
      path: '/work/kiln',
      rule: 'image-alt',
      tag: '<img loading="lazy" width="900"',
    };
    expect(await fix(cover, set('alt', 'A kiln'))).toEqual({
      result: { kind: 'unmapped', reason: 'drawn_many_times' },
      calls: 0,
    });
  });

  it('FR-46: something the code did not draw is left alone, and no model is called', async () => {
    const o = { page: 'kiln', path: '/work/kiln', rule: 'image-alt', tag: '<img src="/cms' };
    expect(await fix(o, set('alt', 'x'))).toEqual({
      result: { kind: 'unmapped', reason: 'no_match' },
      calls: 0,
    });
  });
});
