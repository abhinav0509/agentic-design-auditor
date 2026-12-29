// A field whose only name is the hint inside it (FR-43, D-113). axe accepts the hint as a name, but it
// is gone as soon as someone types.
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scanPageContent } from './scanner.ts';
import { guardContext } from './url-safety.ts';

const PAGE = 'https://hints.test/';
let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
}, 60_000);
afterAll(async () => {
  await browser.close();
});

async function scan(body: string) {
  const context = await browser.newContext();
  await context.route('**/*', (r) =>
    r.request().url() === PAGE
      ? r.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: `<!doctype html><html lang="en"><head><title>Shop</title></head><body><main><h1>Shop</h1>${body}</main></body></html>`,
        })
      : r.abort(),
  );
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
  try {
    const page = await scanPageContent(context, PAGE);
    return {
      problems: page.reported
        .filter((r) => r.engine_rule === 'hint-as-label')
        .map((r) => r.target.replace(/.*> /, '')),
      check: page.undecided
        .filter((u) => u.engine_rule === 'label-not-joined')
        .map((u) => u.target.replace(/.*> /, '')),
      findings: page.findings.map((f) => f.rule_id),
    };
  } finally {
    await context.close();
  }
}

describe.concurrent('fields named only by their hint', { timeout: 60_000 }, () => {
  it('FR-43: text boxes with only a hint are a problem', async () => {
    const got = await scan(
      '<form><div><input name="a" placeholder="Your name"></div><div><textarea placeholder="Your message"></textarea></div><button>Send</button></form>',
    );
    expect(got).toEqual({
      problems: ['input:nth-of-type(1)', 'textarea:nth-of-type(1)'],
      check: [],
      findings: [],
    });
  });

  it('FR-43: words just before the field may be its label, so a person decides', async () => {
    const got = await scan('<form><div><p>Your name</p><input placeholder="Asha"></div></form>');
    expect(got).toMatchObject({ problems: [], check: ['input:nth-of-type(1)'] });
  });

  it.each([
    ['a label', '<label>Name <input placeholder="Asha"></label>'],
    ['a label elsewhere', '<label for="n">Name</label><p><input id="n" placeholder="Asha"></p>'],
    ['a name for screen readers', '<input aria-label="Name" placeholder="Name">'],
    [
      'a search box',
      '<form role="search"><input placeholder="Search mugs"><button>Go</button></form>',
    ],
    ['a search field', '<input type="search" placeholder="Search mugs">'],
    ['a hidden field', '<input placeholder="Leave this empty" style="display:none">'],
    ['a trap for robots', '<div aria-hidden="true"><input tabindex="-1" placeholder="Site"></div>'],
  ])('FR-43: says nothing about %s', async (_name, body) => {
    expect(await scan(body)).toEqual({ problems: [], check: [], findings: [] });
  });

  it('FR-43: a field with no name at all stays one finding, as before', async () => {
    expect(await scan('<p><input name="n"></p>')).toEqual({
      problems: [],
      check: [],
      findings: ['label'],
    });
  });
});
