// The report's first minute (FR-49, D-117): one real barrier from the reader's own site before the list,
// then fixes short enough to read, and a printout with no half-empty sheets.
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildReport, type ReportInput } from './build.ts';
import { renderReport } from './render.ts';

const SITE = 'https://acme.test/';
const crop = (c: string) => `blob://sha256/${c.repeat(64)}.png`;
type Preview = NonNullable<ReportInput['previews']>[number];
const preview = (o: Partial<Preview> = {}): Preview => ({
  pageUrl: `${SITE}about.html`,
  ruleId: 'image-alt',
  title: 'Describe the studio photo',
  rationale: 'The photo shows the studio at work.',
  before: '<img src="studio.jpg">',
  after: '<img src="studio.jpg" alt="Potter at the wheel">',
  announcedBefore: '- img',
  announcedAfter: '- img "Potter at the wheel"',
  verified: true,
  crop: crop('b'),
  ...o,
});
const issue = (ruleId: string, c: string | null, n = 0): ReportInput['issues'][number] => ({
  pageUrl: `${SITE}about.html`,
  ruleId,
  actionable: true,
  impact: 'critical',
  selector: `#x${String(n)}`,
  html: '<img src="studio.jpg">',
  help: null,
  tags: [],
  crop: c,
});
const html = (o: Partial<ReportInput>, siteUrl = SITE) => {
  const input: ReportInput = {
    siteUrl,
    scannedAt: '2026-12-30T10:00:00.000Z',
    pages: [{ url: siteUrl, error: null }],
    issues: [issue('image-alt', crop('a'))],
    ...o,
  };
  return renderReport(buildReport(input), {
    siteUrl,
    scannedAt: input.scannedAt,
    expiresAt: '2027-01-13T10:00:00.000Z',
    cropUrl: (ref) => `/crops/${ref.slice(-68)}`,
  });
};
const specimen = (page: string) => /<figure class="specimen"[^]*?<\/figure>/.exec(page)?.[0] ?? '';

describe('the first screen', () => {
  it('FR-49: shows a barrier from the site and its checked fix, before the list', () => {
    const page = html({ previews: [preview()] });
    const s = specimen(page);
    expect(s).toContain('/crops/' + 'b'.repeat(64));
    expect(s).toContain('Image, with no name');
    expect(s).toContain('“Potter at the wheel”, image');
    expect(s).toContain('href="#p0"');
    expect(page.indexOf('class="specimen"')).toBeLessThan(page.indexOf('class="route"'));
  });

  it('FR-49: a fix that failed its check is never the example', () => {
    const s = specimen(html({ previews: [preview({ verified: false })] }));
    expect(s).not.toContain('Potter at the wheel');
    // The barrier itself is still real, so it is shown without a fix.
    expect(s).toContain('/crops/' + 'a'.repeat(64));
    expect(s).toContain('href="#g0"');
  });

  it('FR-49: skips a fix whose words do not change much to hear, and one with no picture', () => {
    const s = specimen(
      html({
        previews: [
          preview({ crop: null, title: 'No picture' }),
          preview({ announcedAfter: '', title: 'Decoration' }),
          preview({ title: 'The good one', crop: crop('c') }),
        ],
      }),
    );
    expect(s).toContain('/crops/' + 'c'.repeat(64));
    expect(s).toContain('href="#p2"');
  });

  it('FR-49: the example is the fix that tells a listener most, within the first kind of problem', () => {
    const says = (words: string, c: string, ruleId = 'image-alt') =>
      preview({ ruleId, announcedAfter: `- img "${words}"`, crop: crop(c) });
    const s = specimen(
      html({
        issues: [issue('image-alt', null), issue('label', null, 1)],
        previews: [
          says('Basket', 'c'),
          says('Terracotta pots and bowls on stone slabs', 'd'),
          says('Potter at the wheel', 'e'),
          says('x'.repeat(200), 'f'), // too long to read at a glance
          says('The address we write to about your order today', '9', 'label'),
        ],
      }),
    );
    expect(s).toContain('/crops/' + 'd'.repeat(64));
    expect(s).toContain('href="#p1"');
  });

  describe('a link named by the picture inside it', () => {
    const link = (inside: string) => ({
      ...issue('link-name', null, 1),
      actionable: false,
      html: `<a class="basket" href="/basket">${inside}</a>`,
    });
    const fixed = (o = {}) =>
      preview({ before: '<img src="b.png">', after: '<img src="b.png" alt="Basket">', ...o });
    const linkStop = (links: ReturnType<typeof link>[], previews = [fixed()]) => {
      const page = html({ issues: [issue('image-alt', crop('a')), ...links], previews });
      const rows = /<ol class="route"[^]*?<\/ol>/.exec(page)?.[0].split('</li>') ?? [];
      const at = rows.findIndex((r) => r.includes('Links need words'));
      const card = page.slice(page.indexOf(`id="g${String(at)}"`));
      return { row: rows[at] ?? '', card: card.slice(0, card.indexOf('<h3', 5)) };
    };

    it('FR-29: says the fix for the picture solves the link too, and where it is', () => {
      const { row, card } = linkStop([link('<img src="b.png">')]);
      expect(row).toContain('Fixed at stop 1');
      expect(row).toContain('href="#p0"');
      expect(card).toContain('The fix at stop 1 solves this too.');
    });

    it.each([
      ['another picture', [link('<img src="other.png">')], undefined],
      ['only one of two links', [link('<img src="b.png">'), link('<img src="c.png">')], undefined],
      [
        'a picture hidden from screen readers',
        [link('<img src="b.png" aria-hidden="true">')],
        undefined,
      ],
      [
        'a fix that marks it as decoration',
        [link('<img src="b.png">')],
        [fixed({ after: '<img src="b.png" alt="">' })],
      ],
      ['a fix that failed its check', [link('<img src="b.png">')], [fixed({ verified: false })]],
    ])('FR-29: does not say so for %s', (_, links, previews) => {
      const { row, card } = linkStop(links, previews);
      expect(row).toContain('Found');
      expect(card).not.toContain('solves this too');
    });
  });

  it('FR-49: with no picture at all there is no empty frame', () => {
    expect(html({ issues: [issue('image-alt', null)] })).not.toContain('class="specimen"');
    expect(html({ issues: [] })).not.toContain('class="specimen"');
  });

  it('FR-49: a keyboard path with nothing wrong is folded away, and one with a problem is not', () => {
    const path = (url: string, name: string) => ({
      pageUrl: url,
      stops: [{ target: '#a', kind: 'Link', name }],
      picture: crop('d'),
      complete: true,
      blocked: false,
    });
    const section = (o: Partial<ReportInput>) =>
      /<section aria-labelledby="keyboard"[^]*?<\/section>/.exec(html(o))?.[0] ?? '';
    const fine = section({ keyboard: [path(SITE, 'Shop')] });
    expect(fine.indexOf('<details>')).toBeLessThan(fine.indexOf('<img'));
    expect(fine).toContain('1 stop, nothing flagged');
    const broken = section({
      keyboard: [path(SITE, 'Shop')],
      issues: [
        { ...issue('focus-not-visible', null), pageUrl: SITE, selector: '#a', actionable: false },
      ],
    });
    expect(broken.indexOf('<img')).toBeLessThan(broken.indexOf('<details>'));
  });

  it('FR-49: a long address is not the headline, and is still on the first screen', () => {
    const long = 'https://someone0509.github.io/a-long-shop-name/';
    const page = html({}, long);
    expect(/<h1>([^<]*)/.exec(page)?.[1]).toBe(
      '1 thing on this site that can stop people using it',
    );
    expect(/<p class="meta">([^]*?)<\/p>/.exec(page)?.[1]).toContain(
      'someone0509.github.io/a-long-shop-name',
    );
  });
});

describe('in a browser', () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await chromium.launch();
  }, 60_000);
  afterAll(async () => {
    await browser.close();
  });
  // A picture the size of a real one, so the layout is the real layout.
  const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><rect width="640" height="420" fill="#345"/></svg>`;
  const open = async (width: number, body: string): Promise<Page> => {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.route('**/*', (r) =>
      r.request().url() === 'https://report.test/'
        ? r.fulfill({ contentType: 'text/html', body })
        : r.fulfill({ contentType: 'image/svg+xml', body: PICTURE }),
    );
    await page.goto('https://report.test/');
    return page;
  };
  const many = Array.from({ length: 12 }, (_, i) =>
    preview({ title: `Describe photo ${String(i)}`, crop: crop(i.toString(16)) }),
  );

  it.each([1440, 390])(
    'FR-49: the example starts on the first screen at %i wide',
    async (w) => {
      const page = await open(w, html({ previews: [preview()] }));
      const box = await page.locator('.specimen').boundingBox();
      expect(box?.y).toBeLessThan(w === 1440 ? 450 : 620);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(w);
      await page.close();
    },
    30_000,
  );

  it('FR-49: a dozen fixes stay short enough to read down', async () => {
    const page = await open(1440, html({ previews: many }));
    const heights = await page
      .locator('#previews ~ ol li.card')
      .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    expect(heights).toHaveLength(12);
    expect(Math.max(...heights)).toBeLessThan(420);
    // The code is there for a developer, one press away.
    expect(await page.getByText('Show the code').count()).toBe(12);
    await page.close();
  }, 30_000);

  it('FR-49: a fix waiting for a reviewer sits beside its picture too', async () => {
    const fix: NonNullable<ReportInput['fixes']>[number] = {
      id: 'p1',
      status: 'pending',
      title: 'Describe the studio photo',
      rationale: 'The photo shows the studio at work.',
      ruleId: 'image-alt',
      pageUrl: SITE,
      file: 'index.html',
      diff: '-a\n+b',
      risk: 'low',
      announcedBefore: '- img',
      announcedAfter: '- img "Potter"',
      crop: crop('e'),
    };
    const page = await open(1440, html({ fixes: [fix] }));
    const [picture, title] = await Promise.all(
      ['#f0 img', '#f0 h3'].map((s) => page.locator(s).boundingBox()),
    );
    expect((picture?.x ?? 0) + (picture?.width ?? 0)).toBeLessThan(title?.x ?? 0);
    expect(Math.abs((picture?.y ?? 0) - (title?.y ?? 0))).toBeLessThan(40);
    await page.close();
  }, 30_000);

  it('FR-24: a reviewer sees Approve and the words to change, and Reject opens by keyboard', async () => {
    const fix: NonNullable<ReportInput['fixes']>[number] = {
      id: 'p1',
      status: 'pending',
      title: 'Describe the photo',
      rationale: 'It has no text.',
      ruleId: 'image-alt',
      pageUrl: SITE,
      file: 'index.html',
      diff: undefined,
      risk: 'medium',
      announcedBefore: null,
      announcedAfter: null,
      crop: null,
      edit: { name: 'alt', value: 'Potter' },
    };
    const input: ReportInput = {
      siteUrl: SITE,
      scannedAt: '2026-12-30T10:00:00.000Z',
      pages: [{ url: SITE, error: null }],
      issues: [issue('image-alt', null)],
      fixes: [fix],
    };
    const page = await open(
      390,
      renderReport(buildReport(input), {
        siteUrl: SITE,
        scannedAt: input.scannedAt,
        expiresAt: input.scannedAt,
        cropUrl: (r) => r,
        review: { actionBase: '/review/x' },
      }),
    );
    const card = page.locator('#f0');
    expect(await card.getByRole('button', { name: /^Approve/ }).isVisible()).toBe(true);
    expect(await card.locator('#edit-p1').isVisible()).toBe(true);
    expect(await card.locator('#why-p1').isVisible()).toBe(false);
    await card.locator('summary', { hasText: 'Reject it' }).focus();
    await page.keyboard.press('Enter');
    expect(await card.locator('#why-p1').isVisible()).toBe(true);
    await page.close();
  }, 30_000);

  it('FR-51: on a phone, fixes of one kind fold after the first, and open by keyboard or by a link', async () => {
    const page = await open(390, html({ previews: many }));
    const shown = (i: number) => page.locator(`#p${String(i)}`).isVisible();
    expect(await shown(0)).toBe(true);
    expect(await shown(1)).toBe(false);
    const more = page.locator('summary', {
      hasText: `Show ${String(many.length - 1)} more fixes of this kind`,
    });
    await more.focus();
    await page.keyboard.press('Enter');
    expect(await shown(many.length - 1)).toBe(true);
    await page.keyboard.press('Enter');
    expect(await shown(1)).toBe(false);
    await page.evaluate(() => {
      location.hash = '#p2';
    });
    await page.waitForFunction(() => document.querySelector('#p2')?.checkVisibility());
    await page.close();
  }, 30_000);

  it('FR-51: on a wide screen and on paper, every fix is open', async () => {
    const page = await open(1440, html({ previews: many }));
    const all = async () => {
      for (const i of many.keys())
        expect(await page.locator(`#p${String(i)}`).isVisible()).toBe(true);
      expect(await page.locator('summary', { hasText: 'of this kind' }).isVisible()).toBe(false);
    };
    await all();
    await page.setViewportSize({ width: 390, height: 800 });
    await page.emulateMedia({ media: 'print' });
    await all();
    await page.close();
  }, 30_000);

  it('FR-51: one or two fixes of a kind are not folded', async () => {
    const page = await open(390, html({ previews: many.slice(0, 2) }));
    expect(await page.locator('#p1').isVisible()).toBe(true);
    await page.close();
  }, 30_000);

  it('FR-49: printed, a dozen fixes do not leave half-empty sheets', async () => {
    const page = await open(1440, html({ previews: many }));
    const pdf = (await page.pdf({ format: 'A4' })).toString('latin1');
    expect((pdf.match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length).toBeLessThanOrEqual(9);
    await page.close();
  }, 30_000);
});
