import { complianceClaims } from '@beacon/core';
import { guardContext, scanPageContent } from '@beacon/scanner';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildReport, type ReportInput } from './build.ts';
import { plainOf, undecidedOf } from './plain.ts';
import { renderReport, spoken } from './render.ts';

const SITE = 'https://acme.test/';
const CROP = `blob://sha256/${'b'.repeat(64)}.png`;
const sample = (o: Partial<ReportInput> = {}): ReportInput => ({
  siteUrl: SITE,
  scannedAt: '2026-11-15T10:00:00.000Z',
  pages: [
    { url: SITE, error: null },
    { url: 'https://acme.test/admin', error: 'URL_NOT_ALLOWED' },
  ],
  issues: [
    {
      pageUrl: SITE,
      ruleId: 'image-alt',
      actionable: true,
      impact: 'critical',
      selector: 'img',
      html: '<img src="hero.jpg">',
      help: null,
      tags: [],
      crop: CROP,
    },
    {
      pageUrl: SITE,
      ruleId: 'region',
      actionable: false,
      impact: 'moderate',
      selector: 'h1',
      html: '<h1>Hi</h1>',
      help: 'All page content should be contained by landmarks',
      tags: ['best-practice'],
      crop: null,
    },
  ],
  ...o,
});
const render = (input = sample()) =>
  renderReport(buildReport(input), {
    siteUrl: input.siteUrl,
    scannedAt: input.scannedAt,
    expiresAt: '2026-11-29T10:00:00.000Z',
    cropUrl: (ref) => `/r/tok/crops/${ref.slice(-68)}`,
  });

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
}, 60_000);
afterAll(async () => {
  await browser.close();
});

describe('renderReport', () => {
  it('FR-31: Beacon’s own words in the report make no compliance claim', () => {
    expect(complianceClaims(render())).toEqual([]);
  });

  it('D-075: the report calls the product Tenji, never by its internal name', () => {
    const full = render(sample({ fixes: [], pullRequests: [] }));
    expect(full).toContain('Tenji');
    expect(full).not.toContain('Beacon');
  });

  it('D-076: the title says how many things on the site can stop people using it', () => {
    expect(render()).toContain('2 things on acme.test that can stop people using it');
    expect(render(sample({ issues: [] }))).toContain('Automated checks found nothing on acme.test');
  });

  it('D-076: the report names the person who prepared it, when there is one', () => {
    const input = sample();
    const html = (sender?: string) =>
      renderReport(buildReport(input), {
        siteUrl: input.siteUrl,
        scannedAt: input.scannedAt,
        expiresAt: '2026-11-29T10:00:00.000Z',
        cropUrl: (ref) => ref,
        ...(sender ? { sender } : {}),
      });
    expect(html('Abhinav <Raj>')).toContain('Prepared by Abhinav &lt;Raj&gt;');
    expect(html()).not.toContain('Prepared by');
  });

  it('NFR-06: the report carries its own fonts, so a saved, emailed or printed copy reads the same', () => {
    const html = render();
    expect(html).toContain('font-family:"Atkinson Hyperlegible Next"');
    expect(html.match(/src:url\("data:font\/woff2;base64,[A-Za-z0-9+/=]+"\)/g)).toHaveLength(3);
    expect(html).not.toMatch(/https?:\/\/[^"'\s]*font/i);
  });

  it('D-123: headlines use Barlow, carried inside the report, and reading text stays Atkinson', () => {
    const html = render();
    expect(html).toMatch(
      /@font-face\{font-family:"Barlow Semi Condensed";font-weight:600;[^}]*src:url\("data:font\/woff2;base64,[A-Za-z0-9+/=]{1000,}"\)/,
    );
    expect(html).toMatch(/--headline:"Barlow Semi Condensed","Atkinson Hyperlegible Next"/);
    expect(html).toMatch(/\nh1,h2\{font-family:var\(--headline\);font-weight:600/);
    expect(html).toMatch(/\nbody\{[^}]*"Atkinson Hyperlegible Next"/);
  });

  it('FR-17: shows totals, each issue group with its references, crops, unscanned pages and what was not checked', () => {
    const html = render();

    expect(html).toContain('Images need a text alternative');
    expect(html).toContain('WCAG 1.1.1');
    expect(html).toContain('Best practice, not a WCAG requirement');
    expect(html).toContain(`src="/r/tok/crops/${CROP.slice(-68)}"`);
    expect(html).toContain('https://acme.test/admin');
    expect(html).toMatch(/keyboard/i);
    expect(html).toMatch(/expires/i);
  });

  it('FR-29: each kind of issue shows where it is on the page without opening anything (D-074)', () => {
    const html = render();
    const shot = html.indexOf(`src="/r/tok/crops/${CROP.slice(-68)}"`);
    expect(shot).toBeGreaterThan(-1);
    expect(shot).toBeLessThan(html.indexOf('<details>'));
    expect(html).toContain('outlined in yellow');
  });

  it('NFR-02: page content is shown as text, never as markup', () => {
    const hostile = sample({
      issues: [
        {
          pageUrl: 'https://acme.test/"><script>alert(1)</script>',
          ruleId: 'link-name',
          actionable: false,
          impact: 'serious',
          selector: 'a[onclick="x"]',
          html: '<a href="javascript:alert(1)"><img src=x onerror=alert(1)></a>',
          help: '<b>bold</b> help',
          tags: [],
          crop: null,
        },
      ],
    });

    const html = render(hostile);

    expect(html).not.toContain('<script>alert(1)');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<b>bold</b>');
    expect(html).toContain('&lt;a href=&quot;javascript:alert(1)&quot;&gt;');
  });

  it.each(['light', 'dark'] as const)(
    'NFR-06: the report page itself has no axe violations, best practice included (%s)',
    { timeout: 60_000 },
    async (colorScheme) => {
      const context = await browser.newContext({ colorScheme });
      try {
        const url = 'https://report.test/r/tok';
        const html = render();
        await context.route('**/*', (route) =>
          route.request().url() === url
            ? route.fulfill({ contentType: 'text/html', body: html })
            : route.fulfill({ contentType: 'image/png', body: Buffer.alloc(0) }),
        );
        await guardContext(context, () => Promise.resolve(['93.184.215.14']));
        const { findings, reported } = await scanPageContent(context, url);
        expect([...findings, ...reported].map((f) => `${f.engine_rule} ${f.target}`)).toEqual([]);
      } finally {
        await context.close();
      }
    },
  );
});

describe('renderReport: agent review', () => {
  const withReview = (flags: NonNullable<ReportInput['reviewFlags']>) =>
    sample({
      reviewedPages: [SITE],
      reviewFlags: flags,
    });
  const FLAG = {
    pageUrl: SITE,
    candidate: 'image' as const,
    kind: 'unhelpful_alt' as const,
    selector: 'img',
    text: 'IMG_0042.jpg',
    reason: 'The alt text is a camera file name.',
    suggestion: 'Potter shaping a bowl at the wheel',
    crop: CROP,
  };

  it('FR-29: shows each likely issue as needing a human, with the suggestion marked as untested', () => {
    const html = render(withReview([FLAG]));

    expect(html).toContain('Likely issues');
    expect(html).toContain('An AI agent also noticed 1 likely issue for a human to confirm.');
    expect(html).toContain('Needs a human to confirm');
    expect(html).toContain('Suggestion, not tested on your site');
    expect(html).toContain('Potter shaping a bowl at the wheel');
    expect(html).toContain('IMG_0042.jpg');
    expect(complianceClaims(html)).toEqual([]);
  });

  it('NFR-02: agent and page text in the review section is shown as text, never as markup', () => {
    const html = render(
      withReview([
        {
          ...FLAG,
          text: '<img src=x onerror=alert(1)>',
          reason: '<b>r</b>',
          suggestion: '<script>s</script>',
        },
      ]),
    );

    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<b>r</b>');
    expect(html).not.toContain('<script>s');
  });

  it.each(['light', 'dark'] as const)(
    'NFR-06: the report with a review section has no axe violations (%s)',
    { timeout: 60_000 },
    async (colorScheme) => {
      const context = await browser.newContext({ colorScheme });
      try {
        const url = 'https://report.test/r/tok';
        const html = render(
          withReview([
            FLAG,
            {
              ...FLAG,
              candidate: 'link',
              kind: 'vague_link',
              selector: 'a',
              text: 'click here',
              suggestion: 'See workshop prices',
              crop: null,
            },
          ]),
        );
        await context.route('**/*', (route) =>
          route.request().url() === url
            ? route.fulfill({ contentType: 'text/html', body: html })
            : route.fulfill({ contentType: 'image/png', body: Buffer.alloc(0) }),
        );
        await guardContext(context, () => Promise.resolve(['93.184.215.14']));
        const { findings, reported } = await scanPageContent(context, url);
        expect([...findings, ...reported].map((f) => `${f.engine_rule} ${f.target}`)).toEqual([]);
      } finally {
        await context.close();
      }
    },
  );
});

describe('renderReport: proposed fixes', () => {
  const ID = '00000000-0000-4000-8000-000000000a01';
  const FIX = {
    id: ID,
    status: 'applied',
    title: 'Add alt text to the studio photo',
    rationale: 'The photo shows the studio at work.',
    ruleId: 'image-alt',
    pageUrl: 'https://acme.test/about.html',
    file: 'about.html',
    diff: '--- a/about.html\n+++ b/about.html\n@@ -7 +7 @@\n-<img src="img/studio.jpg">\n+<img src="img/studio.jpg" alt="Potter shaping a bowl on a wheel">\n',
    risk: 'low',
    announcedBefore: '- img',
    announcedAfter: '- img "Potter shaping a bowl on a wheel"',
    crop: CROP,
  };
  const withFixes = (
    fixes = [FIX],
    pullRequests = [
      {
        number: 4,
        url: 'https://github.com/jo/shop/pull/4',
        branch: 'beacon/x/y',
        proposalIds: [ID],
      },
    ],
  ) => sample({ fixes, pullRequests });

  it('FR-10: shows each fix with its status, risk, what a screen reader announces before and after, and the change', () => {
    const html = render(
      withFixes(
        [
          FIX,
          { ...FIX, id: 'p2', status: 'pending', title: 'Label the name field', risk: 'medium' },
        ],
        [],
      ),
    );

    expect(html).toContain('Fixes Tenji proposes');
    expect(html).toContain('Waiting for approval');
    expect(html).toContain('Medium risk');
    expect(html).toContain('What a screen reader announces');
    expect(html).toContain('Potter shaping a bowl on a wheel');
    expect(html).toContain('Show the change');
    expect(complianceClaims(html)).toEqual([]);
  });

  it('FR-14: an applied fix links to the pull request it is in', () => {
    const html = render(withFixes());

    expect(html).toContain('In pull request #4');
    expect(html).toContain('href="https://github.com/jo/shop/pull/4"');
  });

  it('NFR-02: the diff and the announced text are shown as text, never as markup', () => {
    const html = render(
      withFixes(
        [
          {
            ...FIX,
            diff: '+<script>alert(1)</script>\n',
            announcedAfter: '<img src=x onerror=alert(1)>',
          },
        ],
        [],
      ),
    );

    expect(html).not.toContain('<script>alert(1)');
    expect(html).not.toContain('<img src=x');
  });

  it.each(['light', 'dark'] as const)(
    'NFR-06: the report with fixes has no axe violations (%s)',
    { timeout: 60_000 },
    async (colorScheme) => {
      const context = await browser.newContext({ colorScheme });
      try {
        const url = 'https://report.test/r/tok';
        const html = render(
          withFixes([FIX, { ...FIX, id: 'p2', status: 'failed_verification', risk: 'high' }]),
        );
        await context.route('**/*', (route) =>
          route.request().url() === url
            ? route.fulfill({ contentType: 'text/html', body: html })
            : route.fulfill({ contentType: 'image/png', body: Buffer.alloc(0) }),
        );
        await guardContext(context, () => Promise.resolve(['93.184.215.14']));
        const page = await context.newPage();
        await page.goto(url);
        await page.evaluate(() => {
          document.querySelectorAll('details').forEach((d) => (d.open = true));
        });
        const { findings, reported } = await scanPageContent(context, url);
        expect([...findings, ...reported].map((f) => `${f.engine_rule} ${f.target}`)).toEqual([]);
      } finally {
        await context.close();
      }
    },
  );
});

describe('renderReport: reviewer controls', () => {
  const fix = (id: string, status: string, title: string) => ({
    id,
    status,
    title,
    rationale: 'Why.',
    ruleId: 'image-alt',
    pageUrl: 'https://acme.test/about.html',
    file: 'about.html',
    diff: '-a\n+b\n',
    risk: 'low',
    announcedBefore: '- img',
    announcedAfter: '- img "A potter"',
    crop: null,
  });
  const input = sample({
    fixes: [
      fix('p1', 'pending', 'Add alt text'),
      fix('p2', 'approved', 'Add lang'),
      fix('p3', 'approved', 'Label the field'),
    ],
    pullRequests: [],
  });
  const reviewer = (notice?: string) =>
    renderReport(buildReport(input), {
      siteUrl: SITE,
      scannedAt: input.scannedAt,
      expiresAt: '2026-11-29T10:00:00.000Z',
      cropUrl: (ref) => ref,
      review: { actionBase: '/review/tok', ...(notice ? { notice } : {}) },
    });

  it('FR-11: the share page has no controls at all', () => {
    expect(render(input)).not.toContain('<form');
  });

  it('FR-11: a waiting fix has Approve and Reject; approved fixes can go into one pull request', () => {
    const html = reviewer();

    expect(html).toContain('action="/review/tok/approve/p1"');
    expect(html).toContain('action="/review/tok/reject/p1"');
    expect(html).not.toContain('action="/review/tok/approve/p2"');
    expect(html).toContain('action="/review/tok/export"');
    expect(html).toContain('Open a pull request with 2 approved fixes');
    expect(html).toContain('method="post"');
  });

  it('FR-11: Reject has a labelled, optional box for the reason, which says it is kept', () => {
    const html = reviewer();
    const form = /<form[^>]*\/reject\/p1"[^]*?<\/form>/.exec(html)?.[0] ?? '';
    expect(form).toMatch(/<label for="why-p1">[^<]*\(optional\)<\/label>/);
    expect(form).toMatch(
      /<input id="why-p1" name="reason" maxlength="500"[^>]*aria-describedby="why-hint-p1"/,
    );
    expect(form).not.toContain('required');
    expect(form).toMatch(/id="why-hint-p1">[^<]*cannot be deleted/);
  });

  it('FR-12: low-risk waiting fixes can be approved at once, and the PR button warns while some still wait', () => {
    const html = reviewer();

    expect(html).toContain('action="/review/tok/approve-all"');
    expect(html).toContain('Approve the low-risk fix');
    expect(html).toContain(
      '1 fix is still waiting. Decide it first to keep everything in one pull request.',
    );
  });

  it('FR-15: a fix that is in a pull request can be undone from the reviewer page', () => {
    const html = renderReport(
      buildReport(
        sample({
          fixes: [fix('p5', 'applied', 'Add lang')],
          pullRequests: [
            {
              number: 3,
              url: 'https://github.com/jo/shop/pull/3',
              branch: 'beacon/x/y',
              proposalIds: ['p5'],
            },
          ],
        }),
      ),
      {
        siteUrl: SITE,
        scannedAt: '2026-11-15T10:00:00.000Z',
        expiresAt: '2026-11-29T10:00:00.000Z',
        cropUrl: (ref) => ref,
        review: { actionBase: '/review/tok' },
      },
    );

    expect(html).toContain('action="/review/tok/undo/p5"');
    expect(
      render(sample({ fixes: [fix('p5', 'applied', 'Add lang')], pullRequests: [] })),
    ).not.toContain('/undo/');
  });

  it('FR-12: medium and high risk fixes are never in the bulk button', () => {
    const only = (risk: string) =>
      renderReport(
        buildReport(
          sample({
            fixes: [{ ...fix('p9', 'pending', 'Label the field'), risk }],
            pullRequests: [],
          }),
        ),
        {
          siteUrl: SITE,
          scannedAt: '2026-11-15T10:00:00.000Z',
          expiresAt: '2026-11-29T10:00:00.000Z',
          cropUrl: (ref) => ref,
          review: { actionBase: '/review/tok' },
        },
      );

    expect(only('medium')).not.toContain('approve-all');
    expect(only('high')).not.toContain('approve-all');
    expect(only('medium')).toContain('action="/review/tok/approve/p9"');
  });

  it('FR-11: shows the outcome of the last action as a status message', () => {
    expect(reviewer('Approved “Add alt text”.')).toMatch(
      /role="status"[^>]*>[^<]*Approved “Add alt text”\./,
    );
  });

  it.each(['light', 'dark'] as const)(
    'NFR-06: the reviewer page has no axe violations (%s)',
    { timeout: 60_000 },
    async (colorScheme) => {
      const context = await browser.newContext({ colorScheme });
      try {
        const url = 'https://report.test/review/tok';
        const html = reviewer('Approved “Add alt text”.');
        await context.route('**/*', (route) =>
          route.request().url() === url
            ? route.fulfill({ contentType: 'text/html', body: html })
            : route.fulfill({ contentType: 'image/png', body: Buffer.alloc(0) }),
        );
        await guardContext(context, () => Promise.resolve(['93.184.215.14']));
        const { findings, reported } = await scanPageContent(context, url);
        expect([...findings, ...reported].map((f) => `${f.engine_rule} ${f.target}`)).toEqual([]);
      } finally {
        await context.close();
      }
    },
  );
});

describe('renderReport: fix previews (URL only)', () => {
  const PREVIEW = {
    pageUrl: 'https://acme.test/about.html',
    ruleId: 'image-alt',
    title: 'Add alt text to the studio photo',
    rationale: 'The photo shows the studio at work.',
    before: '<img src="img/studio.jpg">',
    after: '<img src="img/studio.jpg" alt="Potter shaping a bowl on a wheel">',
    announcedBefore: '- img',
    announcedAfter: '- img "Potter shaping a bowl on a wheel"',
    verified: true,
    crop: CROP as string | null,
  };
  const withPreviews = (previews = [PREVIEW]) => sample({ previews });

  it('FR-29: shows each fix Beacon would make, checked on a copy of the live page, and what applying it needs', () => {
    const html = render(
      withPreviews([PREVIEW, { ...PREVIEW, title: 'Label the field', verified: false }]),
    );

    expect(html).toContain('Fixes Tenji would make');
    expect(html).toContain('Checked on a copy of the live page');
    expect(html).toContain('Did not pass the check');
    expect(html).toContain('What a screen reader announces');
    expect(html).toContain('access to the site’s code');
    expect(html).toContain(
      '&lt;img src=&quot;img/studio.jpg&quot; alt=&quot;Potter shaping a bowl on a wheel&quot;&gt;',
    );
    expect(complianceClaims(html)).toEqual([]);
  });

  it('D-076: the first screen lists each kind of issue as a numbered stop, linked to its fix when one is ready', () => {
    const html = render(withPreviews());
    const route = /<ol class="route"[^]*?<\/ol>/.exec(html)?.[0] ?? '';
    expect(route).toContain('Images need a text alternative');
    expect(route).toContain('href="#p0"');
    expect(route).toContain('Fix ready');
    // The best-practice item has no fix, so its stop links to the issue itself.
    expect(route).toMatch(/href="#g\d"/);
    expect(html.indexOf('class="route"')).toBeLessThan(html.indexOf('id="previews"'));
  });

  it('D-076: what a screen reader says is written as it is spoken, with the exact tree kept for developers', () => {
    const html = render(withPreviews());
    expect(html).toContain('<td>Image, with no name</td>');
    expect(html).toContain('<td>“Potter shaping a bowl on a wheel”, image</td>');
    expect(html).toContain('- img &quot;Potter shaping a bowl on a wheel&quot;');
  });

  it('D-076: an issue that already has a fix above points to it instead of repeating it', () => {
    const html = render(withPreviews());
    const group = /id="g0">[^]*?<\/details>/.exec(html)?.[0] ?? '';
    expect(group).toContain('href="#p0"');
    expect(group).not.toContain('class="where"');
  });

  it('FR-32: the report says how many more problems Tenji could fix with the code, and how to get there', () => {
    const label = {
      pageUrl: SITE,
      ruleId: 'label',
      actionable: true,
      impact: 'critical',
      selector: 'input',
      html: '<input id="q">',
      help: null,
      tags: [],
      crop: null,
    };
    const input = withPreviews();
    const html = render({ ...input, issues: [...input.issues, label] });
    const lede = /<p class="lede">[^]*?<\/p>/.exec(html)?.[0] ?? '';
    expect(lede).toContain(
      'With access to the site’s code, Tenji can make a fix for 1 more problem.',
    );
    const next = /<section aria-labelledby="next">[^]*?<\/section>/.exec(html)?.[0] ?? '';
    expect(next).toContain('href="/"');
    expect(next).toContain('pull request');
    expect(complianceClaims(html)).toEqual([]);
    // With every fixable problem fixed, there is nothing more to offer.
    expect(render(withPreviews())).not.toContain('aria-labelledby="next"');
  });

  it('NFR-02: before and after are page content, shown as text', () => {
    const html = render(
      withPreviews([
        { ...PREVIEW, before: '<script>alert(1)</script>', after: '<img src=x onerror=alert(1)>' },
      ]),
    );

    expect(html).not.toContain('<script>alert(1)');
    expect(html).not.toContain('<img src=x');
  });

  it.each(['light', 'dark'] as const)(
    'NFR-06: the report with previews has no axe violations (%s)',
    { timeout: 60_000 },
    async (colorScheme) => {
      const context = await browser.newContext({ colorScheme });
      try {
        const url = 'https://report.test/r/tok';
        const html = render(
          withPreviews([
            PREVIEW,
            { ...PREVIEW, title: 'Label the field', verified: false, crop: null },
          ]),
        );
        await context.route('**/*', (route) =>
          route.request().url() === url
            ? route.fulfill({ contentType: 'text/html', body: html })
            : route.fulfill({ contentType: 'image/png', body: Buffer.alloc(0) }),
        );
        await guardContext(context, () => Promise.resolve(['93.184.215.14']));
        const { findings, reported } = await scanPageContent(context, url);
        expect([...findings, ...reported].map((f) => `${f.engine_rule} ${f.target}`)).toEqual([]);
      } finally {
        await context.close();
      }
    },
  );
});

describe('renderReport: edit then approve', () => {
  const editable = (value: string) =>
    sample({
      fixes: [
        {
          id: 'p1',
          status: 'pending',
          title: 'Add alt text',
          rationale: 'Why.',
          ruleId: 'image-alt',
          pageUrl: 'https://acme.test/about.html',
          file: 'about.html',
          diff: '-a\n+b\n',
          risk: 'medium',
          announcedBefore: null,
          announcedAfter: null,
          crop: null,
          edit: { name: 'alt', value },
        },
      ],
      pullRequests: [],
    });
  const asReviewer = (input: ReturnType<typeof sample>) =>
    renderReport(buildReport(input), {
      siteUrl: SITE,
      scannedAt: input.scannedAt,
      expiresAt: '2026-11-29T10:00:00.000Z',
      cropUrl: (ref) => ref,
      review: { actionBase: '/review/tok' },
    });

  it('FR-24: a waiting fix has a labelled field with its value, to change it and approve; the share page has none', () => {
    const html = asReviewer(editable('A potter'));

    expect(html).toContain('action="/review/tok/edit/p1"');
    expect(html).toMatch(/<label for="edit-p1">[^<]*<code>alt<\/code>/);
    expect(html).toContain('<input id="edit-p1" name="value" value="A potter"');
    expect(html).toContain('Save and approve');
    expect(render(editable('A potter'))).not.toContain('/edit/');
  });

  it('NFR-02: the value in the field is escaped', () => {
    const html = asReviewer(editable('"><script>x</script>'));

    expect(html).not.toContain('<script>x');
    expect(html).toContain('value="&quot;&gt;&lt;script&gt;x&lt;/script&gt;"');
  });
});

describe('renderReport: questions from the agent (D-064)', () => {
  const asking = sample({
    fixes: [],
    pullRequests: [],
    questions: [
      {
        id: 'q1',
        title: 'Ask about the photo',
        rationale: 'The photo could be decorative.',
        pageUrl: 'https://acme.test/about.html',
        file: 'about.html',
        question: { text: 'What does the <photo> show?', options: ['The team', 'The "office"'] },
      },
    ],
  });
  const asReviewer = () =>
    renderReport(buildReport(asking), {
      siteUrl: SITE,
      scannedAt: asking.scannedAt,
      expiresAt: '2026-11-29T10:00:00.000Z',
      cropUrl: (ref) => ref,
      review: { actionBase: '/review/tok' },
    });

  it('FR-09: the reviewer can pick an option or type an answer, in one labelled group', () => {
    const html = asReviewer();

    expect(html).toContain('action="/review/tok/answer/q1"');
    expect(html).toMatch(/<fieldset>\s*<legend>What does the &lt;photo&gt; show\?<\/legend>/);
    expect(html).toContain(
      '<input type="radio" id="answer-q1-0" name="choice" value="The team"><label for="answer-q1-0">The team</label>',
    );
    expect(html).toContain('value="The &quot;office&quot;"');
    expect(html).toMatch(
      /<label for="answer-q1">[^<]+<\/label>\s*<input id="answer-q1" name="answer" maxlength="500">/,
    );
    expect(html).toContain('Send answer');
  });

  it('the share page shows the question without a form', () => {
    const html = render(asking);

    expect(html).toContain('What does the &lt;photo&gt; show?');
    expect(html).not.toContain('/answer/');
    expect(html).not.toContain('<fieldset>');
  });

  it.each(['light', 'dark'] as const)(
    'NFR-06: the reviewer page with a question has no axe violations (%s)',
    { timeout: 60_000 },
    async (colorScheme) => {
      const context = await browser.newContext({ colorScheme });
      try {
        const url = 'https://report.test/review/tok';
        await context.route('**/*', (route) =>
          route.request().url() === url
            ? route.fulfill({ contentType: 'text/html', body: asReviewer() })
            : route.fulfill({ contentType: 'image/png', body: Buffer.alloc(0) }),
        );
        await guardContext(context, () => Promise.resolve(['93.184.215.14']));
        const { findings, reported } = await scanPageContent(context, url);
        expect([...findings, ...reported].map((f) => `${f.engine_rule} ${f.target}`)).toEqual([]);
      } finally {
        await context.close();
      }
    },
  );

  it('a report without questions has no questions section', () => {
    expect(render(sample({ fixes: [], pullRequests: [] }))).not.toContain('id="questions"');
  });
});

describe('renderReport: fixes in the route (D-079)', () => {
  const fix = (id: string, ruleId: string, title: string, status: string) => ({
    id,
    status,
    title,
    rationale: 'Why.',
    ruleId,
    pageUrl: SITE,
    file: 'index.html',
    diff: '-a\n+b\n',
    risk: 'low',
    announcedBefore: null,
    announcedAfter: null,
    crop: CROP,
  });
  const input = sample({
    issues: [
      ...sample().issues,
      {
        pageUrl: SITE,
        ruleId: 'label',
        actionable: true,
        impact: 'serious',
        selector: '#email',
        html: '<input id="email">',
        help: null,
        tags: [],
        crop: CROP,
      },
    ],
    fixes: [
      fix('p2', 'label', 'Label the email box', 'approved'),
      fix('p1', 'image-alt', 'Describe the hero photo', 'pending'),
    ],
    pullRequests: [],
  });
  const html = renderReport(buildReport(input), {
    siteUrl: SITE,
    scannedAt: input.scannedAt,
    expiresAt: '2026-11-29T10:00:00.000Z',
    cropUrl: (ref) => ref,
    review: { actionBase: '/review/tok' },
  });
  const fixes = html.slice(html.indexOf('id="fixes"'), html.indexOf('id="found"'));
  const found = html.slice(html.indexOf('id="found"'));

  it('D-079: each fix carries the stop number of its issue, in the same order as the route', () => {
    expect([...fixes.matchAll(/data-stop="(\d)"/g)].map((m) => m[1])).toEqual(['1', '2']);
    expect(fixes.indexOf('Describe the hero photo')).toBeLessThan(
      fixes.indexOf('Label the email box'),
    );
  });

  it('D-079: the route says where each fix stands and links to it', () => {
    expect(html).toMatch(/<a href="#f0">[^]*?<span class="state">Waiting for you<\/span>/);
    expect(html).toMatch(/<a href="#f1">[^]*?<span class="state">Approved<\/span>/);
  });

  it('D-079: an issue with a fix points to it, and does not offer one it already has', () => {
    expect(found).toContain('href="#f0"');
    expect(found).toContain('href="#f1"');
    expect(found).not.toContain('Tenji can propose a tested fix');
  });

  it('D-079: the reviewer page does not claim to be on this computer only', () => {
    expect(html).not.toContain('this computer only');
  });
});

describe('renderReport: a six-page shop (D-083)', () => {
  const preview = (ruleId: string, title: string) => ({
    pageUrl: SITE,
    ruleId,
    title,
    rationale: 'Why.',
    before: '<x>',
    after: '<x y>',
    announcedBefore: null,
    announcedAfter: null,
    verified: true,
    crop: null,
  });
  const issue = (ruleId: string, impact: string, help: string | null, actionable = false) => ({
    pageUrl: SITE,
    ruleId,
    actionable,
    impact,
    selector: ruleId,
    html: `<${ruleId}>`,
    help,
    tags: [],
    crop: null,
  });
  const input = sample({
    issues: [
      ...sample().issues,
      issue('label', 'serious', null, true),
      issue(
        'color-contrast',
        'serious',
        'Elements must meet minimum color contrast ratio thresholds',
      ),
      issue('link-name', 'serious', 'Links must have discernible text'),
    ],
    previews: [
      preview('label', 'Name the email field'),
      preview('image-alt', 'Describe the hero photo'),
      preview('image-alt', 'Describe the logo'),
    ],
  });

  it('FR-29, D-083: fixes follow the route, and each issue links to its own fix', () => {
    const html = render(input);
    const hero = html.indexOf('Describe the hero photo');
    expect(hero).toBeGreaterThan(-1);
    expect(hero).toBeLessThan(html.indexOf('Name the email field'));
    expect(html).toMatch(/<h3 id="p0">Describe the hero photo<\/h3>/);
    expect(html).toMatch(/<h3 id="p2">Name the email field<\/h3>/);
  });

  it('FR-29, D-083: the lede counts the fixes made, not the kinds of issue', () => {
    expect(render(input)).toContain('It has already made 3 fixes, each on a copy of the page');
  });

  it('D-083: common issues Tenji does not fix yet read in plain words too', () => {
    const html = render(input);
    expect(html).toContain('Text needs more contrast with its background');
    expect(html).not.toContain('Elements must meet minimum color contrast ratio thresholds');
  });

  it('D-072, D-083: a site under a path is named with its path', () => {
    const shop = 'https://jo.github.io/shop/';
    const html = render(
      sample({
        siteUrl: shop,
        pages: [{ url: shop, error: null }],
        issues: [{ ...issue('label', 'serious', null, true), pageUrl: shop }],
      }),
    );
    expect(html).toContain('1 thing on jo.github.io/shop that can stop people using it');
  });
});

it('D-084: an image the fix marks as decoration is said to be skipped, not left blank', () => {
  expect(spoken('')).toBe('');
  const html = renderReport(
    buildReport(
      sample({
        previews: [
          {
            pageUrl: SITE,
            ruleId: 'image-alt',
            title: 'Mark the divider as decoration',
            rationale: 'A wavy line.',
            before: '<img src="d.png">',
            after: '<img src="d.png" alt="">',
            announcedBefore: '- img',
            announcedAfter: '',
            verified: true,
            crop: null,
          },
        ],
      }),
    ),
    {
      siteUrl: SITE,
      scannedAt: sample().scannedAt,
      expiresAt: '2026-11-29T10:00:00.000Z',
      cropUrl: (r) => r,
    },
  );
  expect(html).toContain('<th scope="row">After</th><td>Skipped, as decoration</td>');
});

describe('renderReport: one cause, one entry (D-085)', () => {
  const about = 'https://acme.test/about';
  const faint = (selector: string, pageUrl = SITE) => ({
    pageUrl,
    ruleId: 'color-contrast',
    actionable: false,
    impact: 'serious',
    selector,
    html: `<${selector}>`,
    help: null,
    tags: ['wcag143'],
    crop: null,
    colors: { text: '#3776ab', background: '#f2f4f6', ratio: 4.38, needed: 4.5 },
  });
  const input = sample({
    pages: [
      { url: SITE, error: null },
      { url: about, error: null },
    ],
    issues: [faint('a'), faint('a', about), faint('p')],
  });

  it('FR-17: the title counts causes, and the opening says how many elements they cover', () => {
    const html = render(input);
    expect(html).toContain('1 thing on acme.test that can stop people using it');
    expect(html).toContain('flagged 3 elements, which come down to the 1 problem below');
  });

  it('FR-29: weak contrast names its colours and how far off they are', () => {
    expect(render(input)).toMatch(
      /#3776ab<\/code> on <code>#f2f4f6<\/code>[^]*?3 elements, at 4\.38 to 1\. It needs 4\.5 to 1\./,
    );
  });

  it('FR-29: a repeated element is shown once, with every page it is on', () => {
    const html = render(input);
    expect(html).toContain(
      '3 elements flagged, 2 of them different. The rest repeat on other pages',
    );
    expect(html.match(/element <code>a<\/code>/g)).toHaveLength(1);
    expect(html).toContain('Show the 2 different elements');
  });

  it('NFR-02: a colour that is not a plain hex value never reaches the page', () => {
    const colors = { text: 'red;}</style><script>', background: '#fff', ratio: 1, needed: 4.5 };
    const html = render(sample({ issues: [{ ...faint('a'), colors }] }));
    expect(html).not.toContain('red;}');
  });

  it.each(['light', 'dark'] as const)(
    'NFR-06: the report with colour pairs has no axe violations (%s)',
    { timeout: 60_000 },
    async (colorScheme) => {
      const context = await browser.newContext({ colorScheme });
      try {
        const url = 'https://report.test/r/tok';
        const html = render(input);
        await context.route('**/*', (route) =>
          route.fulfill({ contentType: 'text/html', body: html }),
        );
        await guardContext(context, () => Promise.resolve(['93.184.215.14']));
        const { findings, reported } = await scanPageContent(context, url);
        expect([...findings, ...reported].map((f) => `${f.engine_rule} ${f.target}`)).toEqual([]);
      } finally {
        await context.close();
      }
    },
  );
});

describe('fixes the AI service could not write (FR-35, D-093)', () => {
  const PREVIEW = {
    pageUrl: SITE,
    ruleId: 'image-alt',
    title: 'Add alt text to the hero photo',
    rationale: 'It shows the shop.',
    before: '<img>',
    after: '<img alt="The shop">',
    announcedBefore: null,
    announcedAfter: null,
    verified: true,
    crop: null,
  };

  it('FR-35: when no fix could be written, the report says so and does not blame missing code', () => {
    const html = render(sample({ unwritten: ['image-alt'] }));
    expect(html).toContain(
      'Tenji found the problems below, but could not write fixes for them this time.',
    );
    expect(html).toContain('The problems are real. Only the fixes are missing.');
    expect(html).not.toContain('access to the site’s code');
    expect(complianceClaims(html)).toEqual([]);
  });

  it('FR-35: when only some could not be written, the report says how many', () => {
    const one = render(sample({ previews: [PREVIEW], unwritten: ['image-alt'] }));
    expect(one).toContain('Tenji could not write 1 other fix this time.');
    const two = render(sample({ previews: [PREVIEW], unwritten: ['image-alt', 'label'] }));
    expect(two).toContain('Tenji could not write 2 other fixes this time.');
    expect(two).not.toContain('could not write fixes for them');
  });

  it('FR-35: a report with nothing missing says nothing about it', () => {
    expect(render(sample({ unwritten: [] }))).not.toContain('could not write');
  });
});

describe('what the checks could not decide (FR-17, D-094)', () => {
  const item = (o: Partial<NonNullable<ReportInput['undecided']>[number]> = {}) => ({
    pageUrl: SITE,
    ruleId: 'color-contrast',
    selector: 'h1',
    html: '<h1>One</h1>',
    help: 'Elements must meet minimum color contrast ratio thresholds',
    reason: 'The background is a gradient',
    ...o,
  });
  const section = (html: string) =>
    /<section aria-labelledby="undecided">[^]*?<\/section>/.exec(html)?.[0] ?? '';

  it('FR-17: lists them under "A person should check these", never counted as problems', () => {
    const html = render(
      sample({
        undecided: [
          item(),
          item({ pageUrl: 'https://acme.test/about' }),
          item({ ruleId: 'new-rule', help: 'Widgets must be ready', html: '<b>x</b>' }),
        ],
      }),
    );
    const s = section(html);
    expect(s).toContain('A person should check these');
    expect(s).toContain('They are not counted as problems.');
    expect(s).toContain('Is this text easy to read?');
    expect(s).toContain('Check by hand: Widgets must be ready'); // a rule we have no words for
    expect(s).toContain('The background is a gradient');
    expect(s.match(/&lt;h1&gt;One&lt;\/h1&gt;/g)).toHaveLength(1); // one element on two pages
    expect(s).toContain('https://acme.test/about');
    expect(html).toContain('2 things on acme.test that can stop people using it');
    expect(html).not.toContain('The checks flagged');
    expect(complianceClaims(html)).toEqual([]);
  });

  it('NFR-02: page content in it is shown as text, never as markup', () => {
    const s = section(
      render(
        sample({
          undecided: [item({ html: '<script>x()</script>', reason: '<img src=x>', help: '<i>' })],
        }),
      ),
    );
    expect(s).toContain('&lt;script&gt;');
    expect(s).not.toMatch(/<script|<img|<i>/);
  });

  it('FR-17: a report where everything was decided has no such section', () => {
    expect(render()).not.toContain('A person should check these');
  });

  it.each([
    ['light', 390],
    ['dark', 390],
    ['light', 1440],
    ['dark', 1440],
  ] as const)(
    'NFR-06: the report with missing fixes and undecided items has no axe violations (%s, %i wide)',
    { timeout: 60_000 },
    async (colorScheme, width) => {
      const context = await browser.newContext({ colorScheme, viewport: { width, height: 900 } });
      try {
        const url = 'https://report.test/r/tok';
        const body = render(sample({ unwritten: ['image-alt'], undecided: [item()] }));
        await context.route('**/*', (route) =>
          route.request().url() === url
            ? route.fulfill({ contentType: 'text/html', body })
            : route.abort(),
        );
        await guardContext(context, () => Promise.resolve(['93.184.215.14']));
        const { findings, reported } = await scanPageContent(context, url);
        expect([...findings, ...reported]).toEqual([]);
        const page = await context.newPage();
        await page.goto(url);
        const wide = await page.evaluate('document.documentElement.scrollWidth');
        expect(wide).toBeLessThanOrEqual(width);
        await page.close();
      } finally {
        await context.close();
      }
    },
  );
});

describe('elements left for a person (FR-29, D-098)', () => {
  const PREVIEW = {
    pageUrl: SITE,
    ruleId: 'image-alt',
    title: 'Add alt text to the hero photo',
    rationale: 'It shows the shop.',
    before: '<img>',
    after: '<img alt="The shop">',
    announcedBefore: null,
    announcedAfter: null,
    verified: true,
    crop: null,
  };
  type Left = NonNullable<ReportInput['left']>[number];
  const left = (o: Partial<Left> = {}): Left => ({
    pageUrl: 'https://acme.test/about.html',
    ruleId: 'image-alt',
    selector: '.chart',
    html: '<img class="chart">',
    reason: 'question',
    note: 'What does the chart show?',
    ...o,
  });
  const only = sample().issues.filter((i) => i.ruleId === 'image-alt');
  const routeOf = (html: string) =>
    html.slice(html.indexOf('class="route"'), html.indexOf('</ol>'));

  it('FR-29: a problem that is only partly fixed never reads as "Fix ready"', () => {
    const html = render(sample({ previews: [PREVIEW], left: [left()] }));
    expect(routeOf(html)).toContain('1 of 2 fixes ready');
    expect(routeOf(html)).not.toContain('Fix ready');
    expect(html).toContain('1 of 2 fixes are ready.');
    expect(html).toContain('1 more needs a person, and this report says which.');
  });

  it('FR-29: an outage and a failed check count as missing too', () => {
    const outage = render(sample({ previews: [PREVIEW], unwritten: ['image-alt'] }));
    expect(routeOf(outage)).toContain('1 of 2 fixes ready');
    const failed = render(sample({ previews: [PREVIEW, { ...PREVIEW, verified: false }] }));
    expect(routeOf(failed)).toContain('1 of 2 fixes ready');
  });

  it('FR-29: names the element and gives the question, as text', () => {
    const html = render(
      sample({ previews: [PREVIEW], left: [left({ note: 'Is it <script>alert(1)</script>?' })] }),
    );
    expect(html).toContain('<code>.chart</code>');
    expect(html).toContain('Tenji asks: Is it &lt;script&gt;alert(1)&lt;/script&gt;?');
    expect(html).not.toContain('<script>alert(1)');
  });

  it.each<[Left['reason'], string | null, string]>([
    [
      'declined',
      'It may be a trap for bots.',
      'Tenji chose not to change it: It may be a trap for bots.',
    ],
    ['blocked', null, 'The fix Tenji wrote broke its safety rules, so it was dropped.'],
    ['unmapped', null, 'Tenji could not repeat the problem on a copy of the page.'],
    ['unsettled', null, 'Tenji did not settle on a fix.'],
    [null, null, 'Tenji did not make a fix for this one.'],
  ])('FR-29: says why in plain words: %s', (reason, note, words) => {
    expect(render(sample({ previews: [PREVIEW], left: [left({ reason, note })] }))).toContain(
      words,
    );
  });

  it('FR-29: with no fix at all, the problem needs a person, and code access is not promised', () => {
    const html = render(sample({ issues: only, left: [left()] }));
    expect(routeOf(html)).toContain('Needs a person');
    expect(html).toContain('1 needs a person, and this report says which.');
    expect(html).not.toContain('access to the site’s code');
  });

  it('FR-29: never says every problem is fixed while some are left', () => {
    const html = render(sample({ issues: only, previews: [PREVIEW], left: [left(), left()] }));
    expect(html).not.toMatch(/made (?:the fix on|a fix for every)/);
    expect(html).toContain('It has already made 1 fix');
    expect(html).toContain('2 more need a person, and this report says which.');
  });

  it('FR-29: with nothing left, the report reads as before', () => {
    const html = render(sample({ previews: [PREVIEW], left: [] }));
    expect(routeOf(html)).toContain('Fix ready');
    expect(html).not.toMatch(/needs? a person/i);
  });

  it.each([390, 1440])(
    'FR-29, NFR-06: passes axe and fits at %i wide',
    { timeout: 60_000 },
    async (width) => {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      try {
        const url = 'https://report.test/r/tok';
        const items = [left(), left({ reason: null, note: null })];
        const body = render(sample({ previews: [PREVIEW], left: items }));
        expect(body).toContain('Tenji asks:');
        await context.route('**/*', (route) =>
          route.request().url() === url
            ? route.fulfill({ contentType: 'text/html', body })
            : route.abort(),
        );
        await guardContext(context, () => Promise.resolve(['93.184.215.14']));
        const { findings, reported } = await scanPageContent(context, url);
        expect([...findings, ...reported]).toEqual([]);
        const page = await context.newPage();
        await page.goto(url);
        const wide = await page.evaluate('document.documentElement.scrollWidth');
        expect(wide).toBeLessThanOrEqual(width);
      } finally {
        await context.close();
      }
    },
  );
});

describe('renderReport: a colour fix (FR-18)', () => {
  const COLOUR = {
    id: 'c1',
    status: 'pending',
    title: 'Make faint text easier to read',
    rationale: 'Hover, focus and dark theme colours were not checked.',
    ruleId: 'color-contrast',
    pageUrl: 'https://acme.test/shop.html',
    file: 'style.css',
    diff: '-.price{color:var(--clay)}\n+.price{color:#a05d33}\n',
    risk: 'high',
    announcedBefore: null,
    announcedAfter: null,
    crop: 'blob://after',
    colour: {
      before: { text: '#a8643a', background: '#f6f1e8', ratio: 4.1, needed: 4.5 },
      after: '#a05d33',
      beforeCrop: 'blob://before',
    },
  };
  const card = (over: object = {}, review = true) => {
    const input = sample({ issues: [], fixes: [{ ...COLOUR, ...over }], pullRequests: [] });
    return renderReport(buildReport(input), {
      siteUrl: SITE,
      scannedAt: input.scannedAt,
      expiresAt: '2026-11-29T10:00:00.000Z',
      cropUrl: (ref) => `/crops/${ref.slice('blob://'.length)}`,
      ...(review ? { review: { actionBase: '/review/tok' } } : {}),
    });
  };

  it('FR-18: shows both pictures, both colour codes and what each contrast is', () => {
    const html = card();
    expect(html).toContain('src="/crops/before"');
    expect(html).toContain('src="/crops/after"');
    expect(html).toContain('Before: <code>#a8643a</code> on <code>#f6f1e8</code>, 4.1 to 1');
    expect(html).toContain('After: <code>#a05d33</code> on <code>#f6f1e8</code>, 4.54 to 1');
    expect(html).not.toContain('outlined in yellow');
    expect(html).toContain('Hover, focus and dark theme colours were not checked.');
  });

  it('FR-18: a person confirms it alone, or types another colour', () => {
    const html = card();
    expect(html).toContain('action="/review/tok/approve/c1"');
    expect(html).toContain('Use this colour');
    expect(html).not.toContain('approve-all');
    expect(html).toContain('action="/review/tok/edit/c1"');
    expect(html).toContain('<label for="edit-c1">Or type another colour</label>');
    expect(html).toContain('pattern="#[0-9a-fA-F]{6}"');
    expect(card({}, false)).not.toContain('<form');
  });

  it('FR-18: a check from the address alone shows the same pictures, and nothing to press', () => {
    const input = sample({
      issues: [],
      previews: [
        {
          pageUrl: COLOUR.pageUrl,
          ruleId: COLOUR.ruleId,
          title: COLOUR.title,
          rationale: COLOUR.rationale,
          before: 'style.css, line 3\ncolor: var(--clay);',
          after: 'style.css, line 3\ncolor: #a05d33;',
          announcedBefore: null,
          announcedAfter: null,
          verified: true,
          crop: COLOUR.crop,
          colour: COLOUR.colour,
        },
      ],
    });
    const html = render(input);
    expect(html).toContain('Before: <code>#a8643a</code> on <code>#f6f1e8</code>, 4.1 to 1');
    expect(html).toContain('After: <code>#a05d33</code> on <code>#f6f1e8</code>, 4.54 to 1');
    expect(html).toContain('The style sheet now:');
    expect(html).not.toContain('The element now:');
    expect(html).not.toContain('outlined in yellow');
    expect(html).not.toContain('<form');
  });

  it('NFR-02: colours that are not plain codes are left out, never put in the page', () => {
    const html = card({ colour: { ...COLOUR.colour, after: 'red"><script>' } });
    expect(html).not.toContain('red&quot;');
    expect(html).not.toContain('"><script>');
  });

  it.each([
    ['important', '!important'],
    ['conditional', 'only applies in some'],
    ['inline_style', 'in the page itself'],
    ['style_tag', 'in the page itself'],
    ['other_site', 'another site'],
    ['see_through', 'see-through'],
    ['not_found', 'could not find'],
    ['something new', 'could not change this colour safely'],
  ])('FR-29: a line Tenji leaves alone (%s) is explained in plain words', (note, words) => {
    const left = { pageUrl: SITE, ruleId: 'color-contrast', selector: 'p', html: '<p>' };
    const report = buildReport(sample({ left: [{ ...left, reason: 'colour_line', note }] }));
    expect(report.left[0]?.why).toContain(words);
  });

  it.each([390, 1440])(
    'NFR-06: the card has no axe violations or sideways scroll at %i wide',
    { timeout: 60_000 },
    async (width) => {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      try {
        const url = 'https://report.test/r/tok';
        await context.route('**/*', (route) =>
          route.request().url() === url
            ? route.fulfill({ contentType: 'text/html', body: card() })
            : route.fulfill({ contentType: 'image/png', body: Buffer.alloc(0) }),
        );
        await guardContext(context, () => Promise.resolve(['93.184.215.14']));
        const page = await context.newPage();
        await page.goto(url);
        const { findings, reported } = await scanPageContent(context, url);
        const found = [...findings, ...reported].map((f) => `${f.engine_rule} ${f.target}`);
        expect(found).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
      } finally {
        await context.close();
      }
    },
  );
});

describe('the keyboard path (FR-36)', () => {
  const walk = (o: Partial<NonNullable<ReportInput['keyboard']>[number]> = {}) => ({
    pageUrl: SITE,
    complete: true,
    blocked: false,
    picture: CROP,
    stops: [
      { target: '#a', kind: 'link', name: 'Our mugs' },
      { target: '#b', kind: 'button', name: '' },
    ],
    ...o,
  });
  const hidden = {
    pageUrl: SITE,
    ruleId: 'focus-not-visible',
    actionable: false,
    impact: 'serious',
    selector: '#b',
    html: '<button id="b"></button>',
    help: 'Focus must be visible',
    tags: ['wcag247'],
    crop: null,
  };
  const section = (html: string) =>
    /<section aria-labelledby="keyboard">[^]*?<\/section>/.exec(html)?.[0] ?? '';

  it('FR-36: shows the numbered picture, and the same path in words', () => {
    const html = render(sample({ keyboard: [walk()], issues: [hidden] }));
    const s = section(html);
    expect(s).toContain('Moving through the pages with a keyboard');
    expect(s).toMatch(/<img src="\/r\/tok\/crops\/[^"]+" alt="[^"]*numbered[^"]*"/);
    expect(s).toMatch(/<li>link, “Our mugs”<\/li>/);
    expect(s).toMatch(
      /<li>button, with no name\. <strong>[^<]*cannot be seen[^<]*<\/strong><\/li>/,
    );
    expect(html).toContain('WCAG 2.4.7');
    expect(complianceClaims(html)).toEqual([]);
  });

  it('FR-36: says when a walk ended early, and when the page tried to send something', () => {
    const s = section(render(sample({ keyboard: [walk({ complete: false, blocked: true })] })));
    expect(s).toContain('Tenji stopped before the end of this page, so the rest was not checked.');
    expect(s).toContain('Tenji stopped it');
    expect(section(render(sample({ keyboard: [walk()] })))).not.toContain('was not checked');
  });

  it('FR-36: the report says what the keyboard check covers, and what it does not', () => {
    const words = (keyboard: NonNullable<ReportInput['keyboard']>) =>
      buildReport(sample({ keyboard })).coverage;
    const { checked, notChecked } = words([walk()]);
    expect(checked.join(' ')).toMatch(/Tab key/);
    expect(notChecked.join(' ')).toMatch(/Enter, Space and the arrow keys/);
    expect(notChecked).not.toContain('Using the site with a keyboard alone, and where focus goes');
    expect(words([]).notChecked).toContain(
      'Using the site with a keyboard alone, and where focus goes',
    );
    expect(words([]).checked.join(' ')).not.toMatch(/Tab key/);
  });

  it('NFR-02: a control’s name is shown as text, never as markup', () => {
    const stops = [{ target: '#a', kind: '<i>', name: '<script>x()</script>' }];
    const s = section(render(sample({ keyboard: [walk({ stops })] })));
    expect(s).toContain('&lt;script&gt;');
    expect(s).not.toMatch(/<script|<i>/);
  });

  it('FR-36: every rule has plain words, for problems and for a person', () => {
    const problems = ['keyboard-trap', 'focus-not-visible', 'control-not-reachable'];
    const checks = [
      ...['keyboard-loop', 'focus-hard-to-see', 'control-skipped', 'click-only', 'focus-order'],
    ];
    for (const rule of problems) expect(plainOf(rule)?.why, rule).toBeTruthy();
    for (const rule of checks) expect(undecidedOf(rule, 'x').title, rule).toMatch(/\?$/);
  });

  it.each([390, 1440])(
    'NFR-06: the keyboard section has no axe violations and fits (%i wide)',
    { timeout: 60_000 },
    async (width) => {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      try {
        const url = 'https://report.test/r/tok';
        const body = render(
          sample({ keyboard: [walk(), walk({ pageUrl: `${SITE}${'a'.repeat(60)}` })] }),
        );
        await context.route('**/*', (route) =>
          route.request().url() === url
            ? route.fulfill({ contentType: 'text/html', body })
            : route.abort(),
        );
        await guardContext(context, () => Promise.resolve(['93.184.215.14']));
        const { findings, reported } = await scanPageContent(context, url, { keyboard: true });
        expect([...findings, ...reported]).toEqual([]);
        const page = await context.newPage();
        await page.goto(url);
        const wide = await page.evaluate('document.documentElement.scrollWidth');
        expect(wide).toBeLessThanOrEqual(width);
      } finally {
        await context.close();
      }
    },
  );
});

describe('small screens and themes (FR-37)', () => {
  const issue = {
    pageUrl: SITE,
    ruleId: 'page-scrolls-sideways',
    actionable: false,
    impact: 'serious',
    selector: '#wide',
    html: '<div id="wide"></div>',
    help: 'Content must fit a narrow screen',
    tags: ['wcag1410'],
    crop: CROP,
    view: 'At 320 pixels wide',
  };

  it('FR-37: says which view a problem is in, and where the guidelines cover it', () => {
    const html = render(sample({ issues: [issue], views: true }));
    expect(html).toContain('The page scrolls sideways on a small screen');
    expect(html).toContain('At 320 pixels wide');
    expect(html).toContain('WCAG 1.4.10');
    expect(complianceClaims(html)).toEqual([]);
  });

  it('FR-37: the report says what these checks cover, only when they ran', () => {
    const words = (views: boolean) => buildReport(sample({ views })).coverage;
    expect(words(true).checked.join(' ')).toMatch(/320 pixels wide/);
    expect(words(true).notChecked.join(' ')).toMatch(/real phone/);
    expect(words(false).checked.join(' ')).not.toMatch(/320 pixels/);
    expect(words(false).notChecked.join(' ')).toMatch(/small screen/i);
  });

  it('FR-37: does not say every axe rule ran, since axe leaves some off', () => {
    expect(render()).not.toContain('Every automated rule');
  });

  it('FR-37: every rule has plain words, for problems and for a person', () => {
    const problems = ['page-scrolls-sideways', 'words-cut-off', 'target-size'];
    for (const rule of [...problems, 'color-contrast-dark'])
      expect(plainOf(rule)?.why, rule).toBeTruthy();
    for (const rule of ['wide-content', 'words-shortened', 'target-size', 'color-contrast-dark'])
      expect(undecidedOf(rule, 'x').title, rule).toMatch(/\?$/);
  });
});

describe('the heading outline (FR-40)', () => {
  const page = (...headings: [number, string][]) => ({
    pageUrl: SITE,
    headings: headings.map(([level, text]) => ({ level, text })),
  });
  const section = (html: string) =>
    /<section aria-labelledby="headings">[^]*?<\/section>/.exec(html)?.[0] ?? '';

  it('FR-40: shows each heading with its level, and marks only the skipped ones', () => {
    const headings = [page([1, 'Shop'], [2, 'Mugs'], [4, 'Blue'], [2, 'Jars'], [3, ''])];
    const html = render(sample({ headings }));
    const s = section(html);
    const items = [...s.matchAll(/<li class="l\d">([^]*?)<\/li>/g)].map((m) =>
      (m[1] ?? '')
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim(),
    );
    expect(items).toEqual([
      'Level 1 Shop',
      'Level 2 Mugs',
      'Level 4 Blue Skips level 3',
      'Level 2 Jars',
      'Level 3 No words',
    ]);
    expect(s).toMatch(/<details open>/);
    expect(complianceClaims(html)).toEqual([]);
  });

  it('FR-40: a jump over several levels names them all; the first heading is never a jump', () => {
    const s = section(render(sample({ headings: [page([3, 'Menu'], [1, 'Shop'], [5, 'Blue'])] })));
    expect(s.match(/Skips/g)).toHaveLength(1);
    expect(s).toContain('Skips levels 2 to 4');
  });

  it('FR-40: a page with no jump is folded away, and one with no headings says so', () => {
    const s = section(render(sample({ headings: [page([1, 'Shop']), page()] })));
    expect(s).toMatch(/<details>/);
    expect(s).not.toMatch(/<details open>/);
    expect(s).toContain('This page has no headings.');
  });

  it('FR-40: the outline never adds to the number of problems', () => {
    const totals = (headings: ReturnType<typeof page>[]) =>
      buildReport(sample({ headings })).totals;
    expect(totals([page([1, 'Shop'], [4, 'Mugs'])])).toEqual(totals([]));
  });

  it('FR-40: a run that did not read headings shows no outline and claims none', () => {
    expect(section(render(sample({})))).toBe('');
    const checked = (headings: ReturnType<typeof page>[]) =>
      buildReport(sample({ headings })).coverage.checked.join(' ');
    expect(checked([])).not.toMatch(/headings/);
    expect(checked([page()])).toMatch(/headings/);
  });

  it('FR-40: says when a long page was cut short', () => {
    const many = page(...Array.from({ length: 200 }, (): [number, string] => [2, 'x']));
    expect(section(render(sample({ headings: [many] })))).toContain('Only the first 200');
    expect(section(render(sample({ headings: [page([1, 'x'])] })))).not.toContain('Only the first');
  });

  it('NFR-02: a heading’s words are shown as text, never as markup', () => {
    const s = section(render(sample({ headings: [page([1, '<script>x()</script>'])] })));
    expect(s).toContain('&lt;script&gt;');
    expect(s).not.toMatch(/<script/);
  });

  it.each([390, 1440])(
    'NFR-06: the outline has no axe violations and fits (%i wide)',
    { timeout: 60_000 },
    async (width) => {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      try {
        const url = 'https://report.test/r/tok';
        const headings = [page([1, 'Shop'], [6, 'a'.repeat(200)]), page([1, 'Shop']), page()];
        const body = render(sample({ headings }));
        expect(section(body)).not.toBe('');
        await context.route('**/*', (route) =>
          route.request().url() === url
            ? route.fulfill({ contentType: 'text/html', body })
            : route.abort(),
        );
        await guardContext(context, () => Promise.resolve(['93.184.215.14']));
        const { findings, reported } = await scanPageContent(context, url);
        expect([...findings, ...reported]).toEqual([]);
        const p = await context.newPage();
        await p.goto(url);
        expect(await p.evaluate('document.documentElement.scrollWidth')).toBeLessThanOrEqual(width);
      } finally {
        await context.close();
      }
    },
  );
});
