// A colour fix from the address alone (FR-18, D-101): no code. The scan's copy of each page holds the
// site's styles in one block; the line is found again there, changed, guarded and checked.
import { FakeLlm, toolUse } from '@beacon/agent/testing';
import { InMemoryBlobStore } from '@beacon/core/testing';
import { asApp, loadReportInput } from '@beacon/db';
import { createTestDb, seedOrg, type TestDb } from '@beacon/db/testing';
import { guardContext } from '@beacon/scanner';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { previewFixes } from './preview-fixes.ts';
import { scanRun } from './scan-run.ts';

const ORG = '00000000-0000-4000-8000-0000000000ca';
const ORIGIN = 'https://shop.example';
const page = (body: string, sheets = ['style.css']) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shop</title>${sheets.map((s) => `<link rel="stylesheet" href="/${s}">`).join('')}</head><body><main><h1>Shop</h1>${body}</main></body></html>`;
const CSS = `:root{--clay:#a8643a}
body{background:#f6f1e8;color:#2b2622}
.price{color:var(--clay)}
.note{color:#9a8f80}
`;
type Files = Record<string, string>;
const SITE: Files = {
  'shop.html': page('<p class="price">£24</p><p class="price">£28</p>'),
  'mug.html': page('<p class="price">£18</p>'),
  'about.html': page('<p>One kiln.</p>'),
  'style.css': CSS,
};

let next = 0;
const ids = { uuid: () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}` };
const clock = { now: () => new Date('2026-12-28T10:00:00.000Z') };
let db: TestDb;
let seed: Record<string, string>;
let browser: Browser;

beforeAll(async () => {
  db = await createTestDb('colour_preview');
  seed = await seedOrg(db.sql, ORG);
  browser = await chromium.launch();
}, 60_000);
afterAll(async () => {
  await browser.close();
  await db.drop();
});

async function check(
  live: Files = SITE,
  o: { max?: number; colours?: boolean; llm?: FakeLlm; paused?: boolean } = {},
) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route('**/*', (route) => {
    const path = new URL(route.request().url()).pathname.slice(1);
    const body = live[path];
    return body === undefined
      ? route.abort()
      : route.fulfill({
          contentType: `text/${path.endsWith('.css') ? 'css' : 'html'}; charset=utf-8`,
          body,
        });
  });
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
  const [row] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'queued', 'none', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = row?.id ?? '';
  const blobs = new InMemoryBlobStore();
  const urls = Object.keys(live)
    .filter((f) => f.endsWith('.html'))
    .map((f) => `${ORIGIN}/${f}`);
  await scanRun({ sql: db.sql, context, blobs, causes: true }, { orgId: ORG, runId, urls });
  await context.close();

  const llm = o.llm ?? new FakeLlm([]);
  if (o.paused) await db.sql`update organizations set agent_paused_at = now() where id = ${ORG}`;
  try {
    await previewFixes(
      {
        sql: db.sql,
        browser,
        llm,
        clock,
        ids,
        blobs,
        colours: o.colours ?? true,
        ...(o.max === undefined ? {} : { max: o.max }),
      },
      { orgId: ORG, runId },
    );
  } finally {
    if (o.paused) await db.sql`update organizations set agent_paused_at = null where id = ${ORG}`;
  }
  const { previews, left } = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, runId));
  const jobs = await db.sql<{ status: string }[]>`
    select status from fix_jobs where run_id = ${runId} and cause_key is not null order by status`;
  return { previews, left, llm, blobs, jobs: jobs.map((j) => j.status) };
}

describe('a colour fix from the address alone', { timeout: 120_000 }, () => {
  it('FR-18: three faint texts on two pages become one tested suggestion with both pictures', async () => {
    const { previews, left, llm, blobs, jobs } = await check();

    expect(previews).toHaveLength(1);
    const [p] = previews;
    expect(p).toMatchObject({
      ruleId: 'color-contrast',
      verified: true,
      before: 'style.css, line 3\ncolor: var(--clay);',
      colour: {
        before: { text: '#a8643a', background: '#f6f1e8', ratio: 4.1, needed: 4.5 },
        after: '#a05d33',
      },
    });
    expect(p?.after).toBe('style.css, line 3\ncolor: #a05d33;');
    expect(p?.rationale).toContain('3 texts on 2 pages');
    expect(p?.rationale).toContain('No other text on the scanned pages changes colour.');
    expect(p?.rationale).toContain('Hover, focus and dark theme colours were not checked.');
    const [before, after] = await Promise.all(
      [p?.colour?.beforeCrop, p?.crop].map((ref) => blobs.get(ref ?? '')),
    );
    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
    expect(after).not.toEqual(before);
    expect(left).toEqual([]);
    expect(jobs).toEqual(['done']);
    expect(llm.calls).toHaveLength(0);
  });

  it('FR-18: a faint texture over the whole page does not stop the suggestion (D-113)', async () => {
    const texture =
      'body{position:relative}body::after{content:"";position:absolute;inset:0;pointer-events:none;opacity:.5;background-image:radial-gradient(rgba(0,0,0,.03) 1px,transparent 0)}';
    const { previews } = await check({ ...SITE, 'style.css': CSS + texture });
    expect(previews).toMatchObject([{ verified: true, colour: { before: { text: '#a8643a' } } }]);
    expect(previews[0]?.colour?.after).not.toBe('#a8643a');
  });

  it('FR-33: works when the page is built in the browser', async () => {
    const shell = (body: string) =>
      page(
        `<div id="root"></div><script>document.getElementById('root').innerHTML='${body}'</script>`,
      );
    const { previews } = await check({
      'shop.html': shell('<p class="price">£24</p>'),
      'style.css': CSS,
    });
    expect(previews).toMatchObject([{ verified: true, colour: { after: '#a05d33' } }]);
  });

  it('FR-32: colours do not use up the limit on kinds of fix, and have the same limit of their own', async () => {
    const live = {
      ...SITE,
      'mug.html': page('<p class="price">£18</p><p class="note">Small</p><img src="/m.jpg">'),
    };
    const ask = {
      kind: 'needs_input',
      title: 'Ask',
      rationale: 'Unclear.',
      confidence: 0.4,
      question: { text: 'What does this image show?', options: ['Skip'] },
    };
    const { previews, left, jobs } = await check(live, {
      max: 1,
      llm: new FakeLlm([toolUse(['submit_proposal', ask])]),
    });
    expect(left).toMatchObject([{ ruleId: 'image-alt', reason: 'question' }]); // the one kind
    expect(previews).toMatchObject([{ colour: { before: { text: '#a8643a' } } }]); // most texts first
    expect(jobs).toEqual(['done', 'queued']);
  });

  it('FR-18: says which pages it was tested on when a page uses other style sheets', async () => {
    const { previews } = await check({
      ...SITE,
      'about.html': page('<p>One kiln.</p>', ['other.css']),
      'other.css': 'body{color:#222}',
    });
    expect(previews[0]?.rationale).toContain('No other text on the 2 pages it was tested on');
  });

  it('FR-18: finds the line on each page when pages load different style sheets', async () => {
    const { previews } = await check({
      ...SITE,
      'mug.html': page('<p class="price">£18</p>', ['extra.css', 'style.css']),
      'extra.css': 'h1{margin:0}\n',
    });
    expect(previews).toMatchObject([{ verified: true, colour: { after: '#a05d33' } }]);
    expect(previews[0]?.rationale).toContain('3 texts on 2 pages');
  });

  it.each<[string, Files, string]>([
    [
      'no shade can be read on both backgrounds',
      {
        ...SITE,
        'mug.html': page('<div style="background:#5c4a3e"><p class="price">£18</p></div>'),
      },
      'No shade of this colour can be read on every background it sits on.',
    ],
    [
      'the change would make other text faint',
      {
        ...SITE,
        'about.html': page(
          '<div style="background:#2b2622"><p class="price" style="font-size:40px">Big</p></div>',
        ),
      },
      'Tenji found a readable shade, but testing it showed another problem.',
    ],
  ])('FR-29: suggests nothing, and says why, when %s', async (_name, live, note) => {
    const { previews, left } = await check(live);
    expect(previews).toEqual([]);
    expect(left).toEqual([
      expect.objectContaining({ ruleId: 'color-contrast', reason: 'declined', note }),
    ]);
  });

  it('FR-28: a paused organisation gets no colour work', async () => {
    const { previews, jobs } = await check(SITE, { paused: true });
    expect(previews).toEqual([]);
    expect(jobs).toEqual(['queued']);
  });

  it('FR-18: with `colours` off, nothing changes', async () => {
    const { previews, jobs } = await check(SITE, { colours: false });
    expect(previews).toEqual([]);
    expect(jobs).toEqual(['queued']);
  });
});
