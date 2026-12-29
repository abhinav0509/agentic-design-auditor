/// <reference lib="dom" />
// Scanner (v1.0 §9.1 steps 1-2): render with Playwright, run axe-core for the MVP rules only.
// Pages are served by Playwright routing; every other request is aborted, so no test touches the network.
import { buildCorpus, loadCleanPages } from '@beacon/evals';
import { chromium, type Browser, type BrowserContext } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scanPage, scanPageContent } from './scanner.ts';
import { guardContext } from './url-safety.ts';

const ORIGIN = 'https://corpus.test';
const url = (id: string) => (id.includes('.') ? `${ORIGIN}/${id}` : `${ORIGIN}/${id}.html`);
const doc = (body: string) =>
  `<!doctype html><html lang="en"><head><title>t</title></head><body>${body}</body></html>`;

const clean = loadCleanPages();
const corpus = buildCorpus(clean, 42);
const extra: Record<string, { html: string; headers?: Record<string, string>; type?: string }> = {
  'one-image': { html: doc('<main><img src="x.png"></main>') },
  'two-images': { html: doc('<img src="a.png">\n<img src="b.png">') },
  'select-only': { html: doc('<select><option>a</option></select>') },
  'other-problems': {
    html: doc(
      '<h3></h3><p style="color:#eee;background:#fff">faint</p><a href="/x"></a><div id="d"></div><div id="d"></div>',
    ),
  },
  crops: {
    html: doc(
      '<img src="x.png" width="40" height="30"><button style="width:80px;height:30px"></button>' +
        '<div role="button" style="width:3000px;height:3000px"></div>',
    ),
  },
  review: {
    html: doc(
      '<main><p>Our studio opened in 2019.<img src="a.png" alt="IMG_0042.jpg" width="60" height="40"></p>' +
        '<img src="b.png" alt="" width="60" height="40">' +
        '<p>To see prices, <a href="/pricing">click here</a>.</p>' +
        '<p><a href="/guide">Read our pricing guide for small teams</a></p>' +
        '<a href="/hidden" style="display:none">here</a></main>',
    ),
  },
  scripted: {
    html: doc('<p>Hello</p><img src="x.png"><script>document.body.append("Added")</script>'),
  },
  // A client-rendered page (FR-33): the elements exist only after its script runs.
  'client-rendered': {
    html:
      '<!doctype html><html lang="en"><head><title>t</title><link rel="stylesheet" href="/site.css"></head>' +
      '<body><div id="root"></div><script>document.getElementById("root").innerHTML = ' +
      '\'<main><a href="/" class="brand" aria-label="Home page" onclick="go()">Fern</a></main>\'</script></body></html>',
  },
  'site.css': { html: '.brand { color: rgb(1, 2, 3); }', type: 'text/css' },
  'name-mismatch': { html: doc('<main><a href="/" aria-label="Home page">Fern</a></main>') },
  'name-prohibited': {
    html: doc(
      '<main><h1><span aria-label="Let\'s talk"><span aria-hidden="true">Let\'s talk</span></span></h1></main>',
    ),
  },
  // axe cannot measure text on a gradient, so it leaves each of these for a person.
  undecided: {
    html: doc(
      '<main style="background:linear-gradient(#fff,#000)"><h1>One</h1><p>Two</p><p>Three</p></main>',
    ),
  },
  'strict-csp': {
    html: doc('<img src="x.png">'),
    headers: { 'content-security-policy': "default-src 'none'; script-src 'none'" },
  },
};

let browser: Browser;
let context: BrowserContext;

async function sameElement(id: string, a: string, b: string): Promise<boolean> {
  const page = await context.newPage();
  try {
    await page.goto(url(id));
    return await page.evaluate(
      ([x, y]) => {
        const el = document.querySelector(x);
        return el !== null && el === document.querySelector(y);
      },
      [a, b] as const,
    );
  } finally {
    await page.close();
  }
}

beforeAll(async () => {
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const pages = new Map<string, { html: string; headers?: Record<string, string>; type?: string }>([
    ...clean.map((p) => [url(p.id), { html: p.html }] as const),
    ...corpus.map((c) => [url(c.id), { html: c.html }] as const),
    ...Object.entries(extra).map(([id, p]) => [url(id), p] as const),
  ]);
  await context.route('**/*', (route) => {
    const page = pages.get(route.request().url());
    return page
      ? route.fulfill({
          contentType: page.type ?? 'text/html',
          body: page.html,
          headers: page.headers ?? {},
        })
      : route.abort();
  });
  // corpus.test stands in for a public site; the guard itself is tested in egress-guard.test.ts.
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
}, 60_000);

afterAll(async () => {
  await browser.close();
});

describe('scanPage', { timeout: 60_000 }, () => {
  it('reports nothing on the ten clean pages', async () => {
    for (const p of clean) expect(await scanPage(context, url(p.id)), p.id).toEqual([]);
  });

  it.each(corpus)('finds exactly the injected violation in $id', async (c) => {
    const findings = await scanPage(context, url(c.id));
    expect(findings).toHaveLength(1);
    const [finding] = findings;
    expect(finding?.rule_id).toBe(c.truth.rule);
    expect(await sameElement(c.id, finding?.target ?? '', c.truth.selector)).toBe(true);
  });

  it('a finding carries page url, rule, engine rule, impact, target and html snippet', async () => {
    expect(await scanPage(context, url('one-image'))).toEqual([
      {
        page_url: url('one-image'),
        rule_id: 'image-alt',
        engine_rule: 'image-alt',
        impact: 'critical',
        target: 'img',
        html: '<img src="x.png">',
      },
    ]);
  });

  it('keeps the engine impact per rule (a missing lang is serious, not critical)', async () => {
    expect(await scanPage(context, url('about--html-has-lang'))).toMatchObject([
      { rule_id: 'html-has-lang', impact: 'serious' },
    ]);
  });

  it('reports every instance on a page', async () => {
    const findings = await scanPage(context, url('two-images'));
    expect(findings.map((f) => f.rule_id)).toEqual(['image-alt', 'image-alt']);
    expect(new Set(findings.map((f) => f.target)).size).toBe(2);
  });

  it('reports an unlabelled <select> under label, keeping the engine rule select-name', async () => {
    expect(await scanPage(context, url('select-only'))).toMatchObject([
      { rule_id: 'label', engine_rule: 'select-name' },
    ]);
  });

  it('FR-34: a name that leaves out the visible words, and a name where none is allowed, are findings (D-092)', async () => {
    expect(await scanPage(context, url('name-mismatch'))).toMatchObject([
      { rule_id: 'label-content-name-mismatch', engine_rule: 'label-content-name-mismatch' },
    ]);
    expect(await scanPage(context, url('name-prohibited'))).toMatchObject([
      { rule_id: 'aria-prohibited-attr', engine_rule: 'aria-prohibited-attr' },
    ]);
  });

  it('runs only the MVP rules', async () => {
    expect(await scanPage(context, url('other-problems'))).toEqual([]);
  });

  it('still scans a page whose CSP forbids all scripts', async () => {
    expect(await scanPage(context, url('strict-csp'))).toMatchObject([{ rule_id: 'image-alt' }]);
  });
});

describe('scanPageContent', { timeout: 60_000 }, () => {
  it('FR-05: returns the HTML as served (not the rendered DOM), its visible text and its findings', async () => {
    const result = await scanPageContent(context, url('scripted'));

    expect(result.served).toBe(extra['scripted']?.html); // the mapper compares this with the repo file
    expect(result.text).toBe('Hello\n\nAdded'); // rendered: the script's text is what a visitor sees
    expect(result.findings).toMatchObject([{ rule_id: 'image-alt', target: 'img' }]);
  });

  it('FR-33: also returns the page as rendered, inert: scripts emptied, handlers dropped, its own style sheets inlined (D-091)', async () => {
    const result = await scanPageContent(context, url('client-rendered'));
    const { rendered } = result;

    expect(result.served).toContain('<div id="root"></div>'); // an empty app shell
    expect(rendered).toMatch(/^<!DOCTYPE html>/);
    expect(rendered).toContain('aria-label="Home page"');
    expect(rendered).not.toContain('innerHTML');
    expect(rendered).toMatch(/<script type="text\/plain"/);
    expect(rendered).not.toMatch(/\sonclick=/);
    expect(rendered).toContain('.brand { color: rgb(1, 2, 3); }');
    expect(rendered).not.toContain('href="/site.css"');
    // Each start tag ends its line, so a one-line app shell still gives short lines to read and diff.
    expect((rendered ?? '').split('\n').every((l) => l.length < 200)).toBe(true);
  });

  it('FR-29: keeps every other axe violation for the report, with help text and WCAG tags', async () => {
    const result = await scanPageContent(context, url('other-problems'));

    expect(result.findings).toEqual([]);
    const rules = new Set(result.reported.map((r) => r.engine_rule));
    for (const rule of ['color-contrast', 'empty-heading', 'link-name'])
      expect(rules).toContain(rule);
    expect(result.reported.find((r) => r.engine_rule === 'link-name')).toEqual({
      page_url: url('other-problems'),
      engine_rule: 'link-name',
      impact: 'serious',
      target: 'a',
      html: '<a href="/x"></a>',
      help: 'Links must have discernible text',
      tags: expect.arrayContaining(['wcag2a', 'wcag244']) as string[],
    });
  });

  it('FR-17: keeps every result axe could not decide, apart from the problems (addendum A.5)', async () => {
    const { findings, reported, undecided } = await scanPageContent(context, url('undecided'));

    expect([...findings, ...reported].map((r) => r.engine_rule)).not.toContain('color-contrast');
    expect(undecided.map((u) => [u.engine_rule, u.html])).toEqual([
      ['color-contrast', '<h1>One</h1>'],
      ['color-contrast', '<p>Two</p>'],
      ['color-contrast', '<p>Three</p>'],
    ]);
    expect(undecided[0]).toMatchObject({
      target: 'h1',
      help: 'Elements must meet minimum color contrast ratio thresholds',
      reason: expect.stringContaining('gradient') as string,
    });
  });

  it('FR-29: weak contrast keeps its two colours, its ratio and the ratio it needs (D-085)', async () => {
    const { reported } = await scanPageContent(context, url('other-problems'));

    const faint = reported.find((r) => r.engine_rule === 'color-contrast');
    expect(faint?.colors).toEqual({
      text: '#eeeeee',
      background: '#ffffff',
      ratio: 1.16,
      needed: 4.5,
    });
  });

  it('FR-29: an MVP rule is a finding, never also a reported item', async () => {
    const result = await scanPageContent(context, url('two-images'));

    expect(result.findings).toHaveLength(2);
    expect(result.reported.filter((r) => r.engine_rule === 'image-alt')).toEqual([]);
  });

  it('FR-29: with crops on, returns a PNG of each flagged element once, showing where it is on the page (D-074)', async () => {
    const result = await scanPageContent(context, url('crops'), { crops: true });

    // Every flagged target gets one: a page-wide issue (html) and an element bigger than the
    // screen (div) are shown too, as part of the page.
    expect(result.crops.map((c) => c.target).sort()).toEqual(['button', 'div', 'html', 'img']);
    for (const c of result.crops) expect([...c.png.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    const size = (target: string) => {
      const png = result.crops.find((c) => c.target === target)?.png ?? new Uint8Array(24);
      const view = new DataView(png.buffer, png.byteOffset);
      return { width: view.getUint32(16), height: view.getUint32(20) };
    };
    // The 40 by 30 image is shown with its surroundings, not cropped to its own edges.
    expect(size('img').width).toBeGreaterThan(40 + 100);
    expect(size('img').height).toBeGreaterThan(30 + 100);
    // The page-wide issue is the page as a visitor first sees it.
    expect(size('html')).toEqual({ width: 1280, height: 800 }); // the scan's screen size
  });

  it('FR-29: takes no crops unless asked', async () => {
    expect((await scanPageContent(context, url('crops'))).crops).toEqual([]);
  });

  it('FR-29: with review on, lists images with alt text and short links as candidates, with image crops', async () => {
    const result = await scanPageContent(context, url('review'), { review: true });

    expect(result.review.candidates).toEqual([
      {
        id: 'c1',
        kind: 'image',
        selector: expect.any(String) as string,
        alt: 'IMG_0042.jpg',
        context: 'Our studio opened in 2019.',
      },
      {
        id: 'c2',
        kind: 'link',
        selector: expect.any(String) as string,
        text: 'click here',
        href: `${ORIGIN}/pricing`,
        context: 'To see prices, click here.',
      },
    ]);
    expect(result.review.images.map((i) => i.id)).toEqual(['c1']);
    expect([...(result.review.images[0]?.png.slice(0, 4) ?? [])]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('FR-29: candidate selectors find their element again', async () => {
    const result = await scanPageContent(context, url('review'), { review: true });
    const page = await context.newPage();
    try {
      await page.goto(url('review'));
      for (const c of result.review.candidates)
        expect(await page.locator(`css=${c.selector}`).count()).toBe(1);
    } finally {
      await page.close();
    }
  });

  it('FR-29: lists no candidates unless asked', async () => {
    expect((await scanPageContent(context, url('review'))).review).toEqual({
      candidates: [],
      images: [],
    });
  });
});

describe('links and buttons with no name (FR-38)', { timeout: 60_000 }, () => {
  const svg = '<svg width="24" height="24"><path d="M3 3h18v18H3z"/></svg>';
  const scan = async (body: string, names: boolean) => {
    const c = await browser.newContext();
    const at = 'https://names.test/';
    const html = `<!doctype html><html lang="en"><head><title>t</title></head><body><main><h1>Shop</h1>${body}</main></body></html>`;
    await c.route('**/*', (r) =>
      r.request().url() === at ? r.fulfill({ contentType: 'text/html', body: html }) : r.abort(),
    );
    await guardContext(c, () => Promise.resolve(['93.184.215.14']));
    try {
      return await scanPageContent(c, at, { names });
    } finally {
      await c.close();
    }
  };

  it('FR-38: they are findings to fix only when asked for', async () => {
    const body = `<a href="/x">${svg}</a><button type="button">${svg}</button>`;
    const on = await scan(body, true);
    expect(on.findings.map((f) => [f.rule_id, f.target])).toEqual([
      ['button-name', 'button'],
      ['link-name', 'a'],
    ]);
    expect((await scan(body, false)).findings).toEqual([]);
  });

  it('FR-38: a picture with no alt in a link gets one fix, for the picture', async () => {
    const r = await scan('<a href="/mug"><img src="m.png"></a><a href="/jar"></a>', true);
    expect(r.findings.map((f) => f.rule_id).sort()).toEqual(['image-alt', 'link-name']);
    expect(r.findings.find((f) => f.rule_id === 'link-name')?.html).toContain('/jar');
    expect(r.reported.map((x) => x.html).join()).toContain('/mug');
  });
});
