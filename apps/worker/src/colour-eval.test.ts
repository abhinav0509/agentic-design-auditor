/// <reference lib="dom" />
// The contrast evaluation (FR-18, docs/plans/contrast-fix.md step 8): every labelled case, with the
// site's code and from its address alone. An offered fix is put into the real style sheet and judged
// here by loading the pages again, not by the verifier that let it through.
import { FakeLlm } from '@beacon/agent/testing';
import { contrastRatio } from '@beacon/core';
import { InMemoryBlobStore } from '@beacon/core/testing';
import { asApp, loadReportInput } from '@beacon/db';
import { createTestDb, seedOrg, type TestDb } from '@beacon/db/testing';
import { COLOUR_CASES, type ColourCase } from '@beacon/evals';
import { guardContext } from '@beacon/scanner';
import axe from 'axe-core';
import { chromium, type Browser, type BrowserContextOptions } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { previewFixes } from './preview-fixes.ts';
import { runFixJobs } from './run-fix-jobs.ts';
import { scanRun } from './scan-run.ts';

const ORG = '00000000-0000-4000-8000-0000000000ce';
const ORIGIN = 'https://shop.example';
const DESKTOP = { viewport: { width: 1280, height: 800 } };
/** How visitors may see the site. The scan itself uses only the first. */
const VIEWS: BrowserContextOptions[] = [
  DESKTOP,
  { ...DESKTOP, colorScheme: 'dark' },
  { viewport: { width: 390, height: 800 } },
];
type Files = Record<string, string>;

let next = 0;
const ids = { uuid: () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}` };
const clock = { now: () => new Date('2026-12-28T10:00:00.000Z') };
let db: TestDb;
let seed: Record<string, string>;
let browser: Browser;

beforeAll(async () => {
  db = await createTestDb('colour_eval');
  seed = await seedOrg(db.sql, ORG);
  await db.sql`update sites set base_url = ${`${ORIGIN}/`} where org_id = ${ORG}`;
  browser = await chromium.launch();
}, 60_000);
afterAll(async () => {
  await browser.close();
  await db.drop();
});

async function open(files: Files, elsewhere: Files = {}, view: BrowserContextOptions = DESKTOP) {
  const context = await browser.newContext(view);
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const body = url.origin === ORIGIN ? files[url.pathname.slice(1)] : elsewhere[url.href];
    return body === undefined
      ? route.abort()
      : route.fulfill({
          contentType: `text/${url.pathname.endsWith('.css') ? 'css' : 'html'}; charset=utf-8`,
          body,
        });
  });
  return context;
}
const pagesOf = (files: Files) => Object.keys(files).filter((f) => f.endsWith('.html'));

/** `sheets`: the style sheet after each change the report offers. The rest are texts by name. */
type Outcome = { sheets: string[]; faint: string[]; left: string[]; undecided: string[] };

async function tenji(c: ColourCase, withCode: boolean): Promise<Outcome> {
  const context = await open(c.files, c.elsewhere);
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
  const [row] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'queued', 'abc1234', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = row?.id ?? '';
  const blobs = new InMemoryBlobStore();
  const urls = pagesOf(c.files).map((f) => `${ORIGIN}/${f}`);
  await scanRun({ sql: db.sql, context, blobs, causes: true }, { orgId: ORG, runId, urls });
  await context.close();
  const deps = { sql: db.sql, browser, llm: new FakeLlm([]), clock, ids, blobs };
  const css = c.files['style.css'] ?? '';
  const sheets: string[] = [];
  if (withCode) {
    const site = { files: c.files, commitSha: 'abc1234', url: `${ORIGIN}/` };
    await runFixJobs(deps, { orgId: ORG, runId, site });
    const offered = await db.sql<{ diff: string }[]>`
      select payload->'change'->>'diff' as diff from proposals
      where run_id = ${runId} and status = 'pending'`;
    for (const { diff } of offered) {
      const [out, into] = ['-', '+'].map((sign) =>
        diff.split('\n').filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))),
      );
      expect([out?.length, into?.length], 'one line changes').toEqual([1, 1]);
      const was = out?.[0]?.slice(1) ?? '';
      expect(css.split(was)).toHaveLength(2);
      sheets.push(css.replace(was, () => into?.[0]?.slice(1) ?? ''));
    }
  } else await previewFixes({ ...deps, colours: true }, { orgId: ORG, runId });

  const report = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, runId));
  // From the address alone, do by hand what the card says: this line, this value, this colour.
  for (const p of report.previews) {
    const [, line, value] = /, line (\d+)\ncolor: (.*);$/.exec(p.before) ?? [];
    const lines = css.split('\n');
    const at = Number(line) - 1;
    const parts = (lines[at] ?? '').split(`color:${value ?? ''}`);
    expect(parts, p.before).toHaveLength(2);
    lines[at] = parts.join(`color:${p.colour?.after ?? ''}`);
    sheets.push(lines.join('\n'));
  }
  const name = (i: { pageUrl: string; selector: string }) =>
    `${new URL(i.pageUrl).pathname.slice(1)} ${i.selector}`;
  const contrast = <T extends { ruleId: string }>(xs: T[]) =>
    xs.filter((x) => x.ruleId === 'color-contrast');
  return {
    sheets,
    faint: contrast(report.issues).map(name).sort(),
    left: contrast(report.left).map(name).sort(),
    undecided: contrast(report.undecided).map(name).sort(),
  };
}

/** Every problem axe finds, on every page, in every view. */
async function problems(files: Files, elsewhere?: Files) {
  const found = new Set<string>();
  for (const [i, view] of VIEWS.entries()) {
    const context = await open(files, elsewhere, view);
    for (const file of pagesOf(files)) {
      const p = await context.newPage();
      await p.goto(`${ORIGIN}/${file}`);
      await p.evaluate(axe.source);
      const { violations } = await p.evaluate(() =>
        (window as unknown as { axe: typeof axe }).axe.run(document),
      );
      for (const v of violations)
        for (const n of v.nodes) found.add(`${String(i)} ${file} ${v.id} ${String(n.target[0])}`);
    }
    await context.close();
  }
  return found;
}

/** What is wrong with an offered change; an empty list is a good fix. */
async function faults(c: ColourCase, sheet: string): Promise<string[]> {
  const before = c.files['style.css'] ?? '';
  const files = { ...c.files, 'style.css': sheet };
  const wrong: string[] = [];
  const definitions = (css: string) => (css.match(/--[\w-]+\s*:[^;}]*/g) ?? []).join('|');
  if (definitions(before) !== definitions(sheet)) wrong.push('changed a variable');
  const [was, now] = [before.split('\n'), sheet.split('\n')];
  const changed = was.filter((l, i) => l !== now[i]);
  if (c.expect === 'fix' && !(changed.length === 1 && changed[0]?.startsWith(c.line)))
    wrong.push('changed the wrong line');

  const context = await open(files, c.elsewhere);
  for (const t of c.texts) {
    const p = await context.newPage();
    await p.goto(`${ORIGIN}/${t.page}`);
    const rgb = await p.locator(t.selector).evaluate((el) => getComputedStyle(el).color);
    const hex = `#${(rgb.match(/\d+/g) ?? []).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
    if (contrastRatio(hex, t.background) < t.needed) wrong.push(`${t.selector} is still faint`);
  }
  await context.close();
  const old = await problems(c.files, c.elsewhere);
  for (const p of await problems(files, c.elsewhere)) if (!old.has(p)) wrong.push(`new: ${p}`);
  return wrong;
}

describe.each([
  ['with the code', true],
  ['from the address alone', false],
])('contrast cases %s', { timeout: 120_000 }, (_name, withCode) => {
  it.concurrent.each(COLOUR_CASES.map((c) => [c.id, c.expect, c] as const))(
    'FR-18: %s: %s',
    async (_id, _expect, c) => {
      const got = await tenji(c, withCode);
      const wrong = (await Promise.all(got.sheets.map((s) => faults(c, s)))).flat();
      const texts = c.texts.map((t) => `${t.page} ${t.selector}`).sort();
      const found = c.expect === 'fix' || c.expect === 'report';

      expect({ ...got, sheets: got.sheets.length, wrong }).toEqual({
        sheets: c.expect === 'fix' ? 1 : 0,
        faint: found ? texts : [],
        // One entry a style sheet line, on its first text (D-098). No case has two faint lines.
        left: c.expect === 'report' ? texts.slice(0, 1) : [],
        undecided: c.expect === 'check' ? texts : [],
        wrong: [],
      });
    },
  );
});
