// The time budget for a 10-page run (NFR-04, D-062): scan ten pages and take every finding to a
// verified proposal with a scripted model. The model's own time is not in the measurement, so the
// test keeps an allowance for it: what Beacon spends plus the allowance must fit in 8 minutes.
import { FakeLlm, toolUse } from '@beacon/agent/testing';
import { InMemoryBlobStore } from '@beacon/core/testing';
import { asApp } from '@beacon/db';
import { createTestDb, type TestDb } from '@beacon/db/testing';
import { IMAGES_DIR } from '@beacon/evals';
import { guardContext } from '@beacon/scanner';
import { readFileSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { planFixRun } from './fix-plan.ts';
import { runReport } from './run.ts';

const BUDGET_MS = 8 * 60_000;
/** Two model turns per fix (look at the image, submit); 20 s is the allowance, not a measurement. */
const MODEL_ALLOWANCE_MS = 20_000;
const PAGES = Array.from({ length: 10 }, (_, i) => `page-${String(i + 1)}.html`);
/** Without its alt text. Each page marks its image, or the ten findings would share one fix (D-018). */
const BASE = readFileSync(new URL('../clean/about.html', IMAGES_DIR), 'utf8').replace(
  ' alt="Potter shaping a bowl on a wheel"',
  '',
);
const pageHtml = (n: number) => BASE.replace('<img', `<img data-page="${String(n)}"`);
const HTML = Object.fromEntries(PAGES.map((p, i) => [p, pageHtml(i + 1)]));
const IMAGE = new Uint8Array(readFileSync(new URL('studio.jpg', IMAGES_DIR)));
const SITE = 'https://jo.github.io/shop/';
let next = 0;
const ids = { uuid: () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}` };

let db: TestDb;
let browser: Browser;
let context: BrowserContext;

beforeAll(async () => {
  db = await createTestDb('performance');
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route('**/*', (route) => {
    const body = HTML[route.request().url().slice(SITE.length)];
    return route.request().url().startsWith(SITE) && body !== undefined
      ? route.fulfill({ contentType: 'text/html', body })
      : route.abort();
  });
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
}, 60_000);
afterAll(async () => {
  await browser.close();
  await db.drop();
});

it(
  'NFR-04: ten pages go from scan to verified proposals inside the 8-minute budget',
  { timeout: BUDGET_MS },
  async () => {
    const planned = planFixRun(['--repo', 'jo/shop', ...PAGES]);
    if (!planned.ok) throw new Error(planned.error);
    const fix = [
      toolUse(['get_image', {}]),
      toolUse([
        'submit_proposal',
        {
          kind: 'patch',
          title: 'Add alt text to the studio photo',
          rationale: 'The photo shows the studio at work.',
          confidence: 0.9,
          ops: [
            {
              op: 'set_attr',
              at: BASE.indexOf('<img'),
              name: 'alt',
              value: 'Potter shaping a bowl on a wheel',
            },
          ],
        },
      ]),
    ];

    const started = performance.now();
    await runReport(
      {
        sql: db.sql,
        context,
        blobs: new InMemoryBlobStore(),
        clock: { now: () => new Date('2026-12-11T12:00:00Z') },
        token: () => 'Perfperfperfperfperfperfperfperfperfperfpe1',
        fix: {
          llm: new FakeLlm(PAGES.flatMap(() => fix)),
          ids,
          files: { ...HTML, 'img/studio.jpg': IMAGE },
          commitSha: 'a'.repeat(40),
          repoFullName: 'jo/shop',
          defaultBranch: 'main',
        },
      },
      planned.plan,
    );
    const elapsed = performance.now() - started;

    const pending = await asApp(
      db.sql,
      planned.plan.orgId,
      (tx) => tx`select 1 from proposals where status = 'pending'`,
    );
    expect(pending).toHaveLength(PAGES.length);
    expect(elapsed + PAGES.length * MODEL_ALLOWANCE_MS).toBeLessThan(BUDGET_MS);
  },
);
