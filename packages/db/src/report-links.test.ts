// Share links for the URL-only report (FR-27, D-044): a link names one run, expires and can be
// revoked; only the token's hash is stored, and holding a token reveals that one link, nothing else.
import { blobRef, fingerprint, type RawFinding } from '@beacon/core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { finishFixJob } from './jobs.ts';
import { savePreview } from './previews.ts';
import {
  createReportLink,
  loadReportInput,
  reportSender,
  resolveReportLink,
  resolveReviewLink,
  revokeReportLink,
  runHasCrop,
} from './report-links.ts';
import { savePageError, savePageScan } from './scans.ts';
import { asApp, createTestDb, seedOrg, type TestDb } from './test-db.ts';

const ORG = '00000000-0000-4000-8000-0000000000c1';
const OTHER = '00000000-0000-4000-8000-0000000000c2';
const NOW = new Date('2026-11-15T10:00:00Z');
const LATER = new Date('2026-11-29T10:00:00Z');
const TOKEN = 'tok_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

let db: TestDb;
let seed: Record<string, string>;

beforeAll(async () => {
  db = await createTestDb('report_links');
  seed = await seedOrg(db.sql, ORG);
  await seedOrg(db.sql, OTHER);
});
afterAll(async () => {
  await db.drop();
});

const link = (token: string, expiresAt = LATER) =>
  asApp(db.sql, ORG, (tx) =>
    createReportLink(tx, { orgId: ORG, runId: seed['run'] ?? '', token, expiresAt }),
  );

it('FR-27: a link resolves to its org and run until it expires', async () => {
  await link(TOKEN);

  expect(await resolveReportLink(db.sql, TOKEN, NOW)).toEqual({ orgId: ORG, runId: seed['run'] });
  expect(await resolveReportLink(db.sql, TOKEN, LATER)).toBeNull();
});

it('FR-27: only the hash of the token is stored', async () => {
  const rows = await db.sql`select * from report_links`;

  expect(JSON.stringify(rows)).not.toContain(TOKEN);
});

it('FR-27: a revoked link no longer resolves', async () => {
  const token = 'tok_revoked_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const { id } = await link(token);

  await asApp(db.sql, ORG, (tx) => revokeReportLink(tx, { id, at: NOW }));

  expect(await resolveReportLink(db.sql, token, NOW)).toBeNull();
});

it('FR-27: an unknown or empty token resolves to nothing', async () => {
  expect(await resolveReportLink(db.sql, 'tok_nope', NOW)).toBeNull();
  expect(await resolveReportLink(db.sql, '', NOW)).toBeNull();
});

it('FR-27: holding a token reveals that one link, not the others', async () => {
  await link('tok_second_ccccccccccccccccccccccccccccccccccccccccc');

  const seen = await asApp(db.sql, null, async (tx) => {
    await tx`select set_config('app.report_token_hash', encode(sha256(${TOKEN}::bytea), 'hex'), true)`;
    return tx`select run_id from report_links`;
  });

  expect(seen).toHaveLength(1);
});

it('FR-27: another org cannot revoke a link', async () => {
  const token = 'tok_theirs_dddddddddddddddddddddddddddddddddddddddddd';
  const { id } = await link(token);

  await asApp(db.sql, OTHER, (tx) => revokeReportLink(tx, { id, at: NOW }));

  expect(await resolveReportLink(db.sql, token, NOW)).toEqual({ orgId: ORG, runId: seed['run'] });
});

it('FR-29: loads a run as report input: site, pages with errors, and every issue with its crop', async () => {
  const runId = seed['run'] ?? '';
  const crop = blobRef(new Uint8Array([5]), 'image/png');
  await asApp(db.sql, ORG, async (tx) => {
    await savePageScan(tx, {
      orgId: ORG,
      runId,
      url: 'https://example.test/about',
      served: '<html></html>',
      text: '',
      findings: [
        {
          page_url: 'https://example.test/about',
          rule_id: 'image-alt',
          engine_rule: 'image-alt',
          impact: 'critical',
          target: 'img.hero',
          html: '<img class="hero">',
        },
      ],
      reported: [
        {
          page_url: 'https://example.test/about',
          engine_rule: 'link-name',
          impact: 'serious',
          target: 'a',
          html: '<a></a>',
          help: 'Links must have discernible text',
          tags: ['wcag2a'],
        },
      ],
      crops: { 'img.hero': crop },
    });
    await savePageError(tx, {
      orgId: ORG,
      runId,
      url: 'https://example.test/admin',
      reason: 'URL_NOT_ALLOWED',
    });
  });

  const input = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, runId));

  expect(input.siteUrl).toMatch(/^https?:\/\//);
  expect(input.scannedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  expect(input.pages).toEqual(
    expect.arrayContaining([
      { url: 'https://example.test/about', error: null },
      { url: 'https://example.test/admin', error: 'URL_NOT_ALLOWED' },
    ]),
  );
  expect(input.issues).toEqual(
    expect.arrayContaining([
      {
        pageUrl: 'https://example.test/about',
        ruleId: 'image-alt',
        actionable: true,
        impact: 'critical',
        selector: 'img.hero',
        html: '<img class="hero">',
        help: null,
        tags: [],
        crop,
      },
      {
        pageUrl: 'https://example.test/about',
        ruleId: 'link-name',
        actionable: false,
        impact: 'serious',
        selector: 'a',
        html: '<a></a>',
        help: 'Links must have discernible text',
        tags: ['wcag2a'],
        crop: null,
      },
    ]),
  );
  expect(await asApp(db.sql, ORG, (tx) => runHasCrop(tx, runId, crop))).toBe(true);
  expect(
    await asApp(db.sql, ORG, (tx) =>
      runHasCrop(tx, runId, blobRef(new Uint8Array([6]), 'image/png')),
    ),
  ).toBe(false);
});

it('FR-29: the colours of weak contrast are stored and read back for the report (D-085)', async () => {
  const runId = seed['run'] ?? '';
  const url = 'https://example.test/faint';
  const colors = { text: '#eeeeee', background: '#ffffff', ratio: 1.16, needed: 4.5 };
  await asApp(db.sql, ORG, (tx) =>
    savePageScan(tx, {
      orgId: ORG,
      runId,
      url,
      served: '<html></html>',
      text: '',
      findings: [],
      reported: [
        {
          page_url: url,
          engine_rule: 'color-contrast',
          impact: 'serious',
          target: 'p',
          html: '<p>faint</p>',
          help: 'Elements must meet minimum color contrast ratio thresholds',
          tags: ['wcag143'],
          colors,
        },
      ],
    }),
  );

  const { issues } = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, runId));

  expect(issues.find((i) => i.pageUrl === url)?.colors).toEqual(colors);
});

it('FR-11: a reviewer link resolves for review; a plain share link never does', async () => {
  const reviewer = 'tok_reviewer_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
  await asApp(db.sql, ORG, (tx) =>
    createReportLink(tx, {
      orgId: ORG,
      runId: seed['run'] ?? '',
      token: reviewer,
      expiresAt: LATER,
      canReview: true,
    }),
  );

  expect(await resolveReviewLink(db.sql, reviewer, NOW)).toEqual({
    orgId: ORG,
    runId: seed['run'],
  });
  expect(await resolveReviewLink(db.sql, TOKEN, NOW)).toBeNull();
  expect(await resolveReviewLink(db.sql, reviewer, LATER)).toBeNull();
  expect(await resolveReportLink(db.sql, reviewer, NOW)).toEqual({
    orgId: ORG,
    runId: seed['run'],
  });
});

it('D-076: a report names the member who asked for the scan, and never anyone outside the org', async () => {
  const run = seed['run'] ?? '';
  const emailOf = async (org: string) => {
    const [u] = await db.sql<{ email: string }[]>`
      select u.email from users u join memberships m on m.user_id = u.id where m.org_id = ${org}`;
    return u?.email ?? '';
  };
  const sender = () => asApp(db.sql, ORG, (tx) => reportSender(tx, run));
  const asker = await emailOf(ORG);
  await db.sql`update scan_runs set requested_by = ${asker} where id = ${run}`;

  expect(await sender()).toBeNull(); // the member has no name yet
  await db.sql`update users set name = 'Ada Lovelace' where email = ${asker}`;
  expect(await sender()).toBe('Ada Lovelace');

  const outsider = await emailOf(OTHER);
  await db.sql`update users set name = 'Bo Outsider' where email = ${outsider}`;
  await db.sql`update scan_runs set requested_by = ${outsider} where id = ${run}`;
  expect(await sender()).toBeNull();
});

it('FR-35: the report learns which problems a fix could not be written for, without the reason', async () => {
  const runId = seed['run'] ?? '';
  const url = 'https://example.test/unwritten';
  const found = (rule_id: string, target: string) => ({
    page_url: url,
    rule_id,
    engine_rule: rule_id,
    impact: 'critical',
    target,
    html: `<${target}>`,
  });
  const findings = [found('label', 'input'), found('image-alt', 'img')];
  await asApp(db.sql, ORG, (tx) =>
    savePageScan(tx, { orgId: ORG, runId, url, served: '', text: '', findings }),
  );
  await db.sql`
    update fix_jobs set status = 'failed', error_code = 'MODEL_KEY_REJECTED'
    where run_id = ${runId} and fingerprint = ${fingerprint(findings[0] as RawFinding)}`;

  const input = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, runId));

  expect(input.unwritten).toEqual(['label']);
  expect(JSON.stringify(input)).not.toContain('MODEL_KEY_REJECTED');
});

it('FR-17: what the checks could not decide is stored apart from the problems, once', async () => {
  const runId = seed['run'] ?? '';
  const url = 'https://example.test/undecided';
  const undecided = {
    engine_rule: 'color-contrast',
    target: 'h1',
    html: '<h1>One</h1>',
    help: 'Elements must meet minimum color contrast ratio thresholds',
    reason: 'The background is a gradient',
  };
  const save = () =>
    asApp(db.sql, ORG, (tx) =>
      savePageScan(tx, {
        orgId: ORG,
        runId,
        url,
        served: '',
        text: '',
        findings: [],
        undecided: [undecided],
      }),
    );
  await save();
  await save();

  const input = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, runId));

  expect(input.undecided).toEqual([
    {
      pageUrl: url,
      ruleId: 'color-contrast',
      selector: 'h1',
      html: '<h1>One</h1>',
      help: undecided.help,
      reason: undecided.reason,
    },
  ]);
  expect(input.issues.filter((i) => i.pageUrl === url)).toEqual([]);
});

it('FR-29: the report learns which elements got no fix, and why (D-098)', async () => {
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'fixing', 'none', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  const url = 'https://example.test/left';
  const targets = ['fixed', 'asked', 'older', 'waiting'];
  await asApp(db.sql, ORG, (tx) =>
    savePageScan(tx, {
      orgId: ORG,
      runId,
      url,
      served: '',
      text: '',
      findings: targets.map((t) => ({
        page_url: url,
        rule_id: 'image-alt',
        engine_rule: 'image-alt',
        impact: 'critical',
        target: `#${t}`,
        html: `<img id="${t}">`,
      })),
    }),
  );
  const left = () => asApp(db.sql, ORG, async (tx) => (await loadReportInput(tx, runId)).left);
  const end = async (target: string, why?: { reason: 'question'; note: string }) => {
    await db.sql`
      update fix_jobs set status = 'running', attempts = 1 where run_id = ${runId}
        and fingerprint = (select fingerprint from findings where run_id = ${runId} and selector = ${target})`;
    const [job] = await db.sql<{ id: string }[]>`
      select id from fix_jobs where run_id = ${runId} and status = 'running'`;
    await asApp(db.sql, ORG, (tx) =>
      finishFixJob(tx, {
        id: job?.id ?? '',
        attempt: 1,
        outcome: 'done',
        ...(why ? { left: why } : {}),
      }),
    );
  };

  await end('#older'); // ended before reasons were kept
  expect(await left()).toEqual([]); // a run without previews says nothing it does not know

  await end('#asked', { reason: 'question', note: 'What does the chart show?' });
  await end('#fixed');
  const [finding] = await db.sql<{ id: string }[]>`
    select id from findings where run_id = ${runId} and selector = '#fixed'`;
  await asApp(db.sql, ORG, (tx) =>
    savePreview(tx, {
      orgId: ORG,
      runId,
      findingId: finding?.id ?? '',
      preview: {
        ruleId: 'image-alt',
        title: 't',
        rationale: 'r',
        before: 'b',
        after: 'a',
        announcedBefore: null,
        announcedAfter: null,
        verified: true,
        crop: null,
      },
    }),
  );

  // Not the fixed one, and not the one still waiting.
  expect(await left()).toEqual([
    {
      pageUrl: url,
      ruleId: 'image-alt',
      selector: '#asked',
      html: '<img id="asked">',
      reason: 'question',
      note: 'What does the chart show?',
    },
    {
      pageUrl: url,
      ruleId: 'image-alt',
      selector: '#older',
      html: '<img id="older">',
      reason: null,
      note: null,
    },
  ]);
});

it('FR-18: faint text whose colour cannot be changed safely says why, once for each element', async () => {
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'fixing', 'none', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  for (const url of ['https://example.test/a', 'https://example.test/b'])
    await asApp(db.sql, ORG, (tx) =>
      savePageScan(tx, {
        orgId: ORG,
        runId,
        url,
        served: '',
        text: '',
        findings: [],
        reported: [
          {
            page_url: url,
            engine_rule: 'color-contrast',
            impact: 'serious',
            target: '.note',
            html: '<p class="note">',
            help: 'Contrast',
            tags: [],
            cause: { stop: 'important' },
          },
        ],
      }),
    );

  const { left } = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, runId));

  expect(left).toEqual([
    {
      pageUrl: 'https://example.test/a',
      ruleId: 'color-contrast',
      selector: '.note',
      html: '<p class="note">',
      reason: 'colour_line',
      note: 'important',
    },
  ]);
});

it('FR-45: gives each page’s title: as rendered when there is a copy, else as served', async () => {
  const [run] = await db.sql<{ id: string }[]>`
    insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
      model_name, budget, engine_version)
    values (${ORG}, ${seed['site'] ?? ''}, 'fixing', 'none', 'a1', 'p1', 'm1', '{}', 'axe-4.14.0')
    returning id`;
  const runId = run?.id ?? '';
  const save = (path: string, served: string, rendered: string | null) =>
    asApp(db.sql, ORG, (tx) =>
      savePageScan(tx, {
        orgId: ORG,
        runId,
        url: `https://example.test/${path}`,
        served,
        rendered,
        text: '',
        findings: [],
      }),
    );
  await save('a', '<title>Fern &amp; Clay</title><svg><title>Logo</title></svg>', null);
  await save('b', '<title>Loading</title>', '<title\n>Blue mug</title>');
  await save('c', '<p>No title</p>', null);

  const { titles } = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, runId));

  expect(titles).toEqual([
    { pageUrl: 'https://example.test/a', title: 'Fern &amp; Clay' },
    { pageUrl: 'https://example.test/b', title: 'Blue mug' },
  ]);
});

it('FR-48: a report knows the last finished scan of the same site, and no other', async () => {
  const run = async (site: string, status: string, at: string, version = 'a1') => {
    const [row] = await db.sql<{ id: string }[]>`
      insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
        model_name, budget, engine_version, started_at)
      values (${ORG}, ${site}, ${status}, 'none', ${version}, 'p1', 'm1', '{}', 'axe-4.14.0', ${at})
      returning id`;
    const runId = row?.id ?? '';
    await asApp(db.sql, ORG, (tx) =>
      savePageScan(tx, {
        orgId: ORG,
        runId,
        url: 'https://example.test/a',
        served: '',
        text: '',
        findings: [],
        reported: [
          {
            page_url: 'https://example.test/a',
            engine_rule: `rule-${at.slice(0, 4)}`,
            impact: 'serious',
            target: '.x',
            html: '<p>',
            help: 'h',
            tags: [],
          },
        ],
      }),
    );
    return runId;
  };
  const [own, other] = await Promise.all(
    ['https://own.test/', 'https://other.test/'].map(async (url) => {
      const [s] = await db.sql<{ id: string }[]>`
        insert into sites (org_id, base_url) values (${ORG}, ${url}) returning id`;
      return s?.id ?? '';
    }),
  );
  const first = await run(own ?? '', 'ready', '2030-01-01T00:00:00Z', 'a0');
  await run(own ?? '', 'failed', '2031-01-01T00:00:00Z');
  await run(other ?? '', 'ready', '2032-01-01T00:00:00Z');
  const now = await run(own ?? '', 'ready', '2033-01-01T00:00:00Z');

  const { previous } = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, now));
  expect(previous).toMatchObject({
    scannedAt: '2030-01-01T00:00:00.000Z',
    sameChecks: false,
    pages: [{ url: 'https://example.test/a', error: null }],
    issues: [{ ruleId: 'rule-2030' }],
  });
  // Scans from before checks had a version cannot be said to have run the same ones.
  await db.sql`update scan_runs set agent_version = 'none' where id in (${first}, ${now})`;
  const old = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, now));
  expect(old.previous?.sameChecks).toBe(false);
  const earliest = await asApp(db.sql, ORG, (tx) => loadReportInput(tx, first));
  expect(earliest.previous).toBeUndefined();
});
