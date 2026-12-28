// Which style sheet line sets a text's colour (FR-18, docs/plans/contrast-fix.md step 2). A found line
// is proven: its value is swapped, the page loaded again, and the text must take the new colour.
import { applyColour } from '@beacon/core';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { watchColours, type ColourCause } from './css-cause.ts';
import { scanPageContent } from './scanner.ts';
import { guardContext } from './url-safety.ts';

const ORIGIN = 'https://css.test';
const FAINT = '#a8643a';
const T = '<div class="w"><p id="t" class="a b">text</p></div>';
const LINK = '<link rel="stylesheet" href="/s.css">';
const doc = (body: string, head = LINK) =>
  `<!doctype html><html lang="en"><head><title>t</title>${head}</head><body>${body}</body></html>`;

let browser: Browser;
let context: BrowserContext;
let files: Record<string, string> = {};

beforeAll(async () => {
  browser = await chromium.launch();
  context = await browser.newContext();
  await context.route('**/*', (route) => {
    const url = route.request().url();
    const body = files[url.startsWith(ORIGIN) ? url.slice(ORIGIN.length) : url];
    return body === undefined
      ? route.abort()
      : route.fulfill({
          body: Buffer.from(body),
          contentType: `text/${url.endsWith('.css') ? 'css' : 'html'}; charset=utf-8`,
        });
  });
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
}, 60_000);
afterAll(async () => {
  await browser.close();
});

async function on<R>(
  site: Record<string, string>,
  fn: (page: Page, causesOf: Awaited<ReturnType<typeof watchColours>>) => Promise<R>,
): Promise<R> {
  files = site;
  const page = await context.newPage();
  try {
    const causesOf = await watchColours(page); // before the page loads, or it gives no positions
    await page.goto(`${ORIGIN}/`);
    return await fn(page, causesOf);
  } finally {
    await page.close();
  }
}
const causeOf = (site: Record<string, string>) =>
  on(site, async (_page, causesOf) => (await causesOf(['#t'])).get('#t'));

/** The sheet with the found value swapped, counting positions as the browser does. */
function swap(text: string, cause: Extract<ColourCause, { sheet: string }>, value: string) {
  const bom = text.startsWith('\uFEFF') ? 1 : 0;
  const starts = [bom, ...[...text.matchAll(/\r\n|\n|\r|\f/g)].map((m) => m.index + m[0].length)];
  const from = (starts[cause.range.startLine] ?? 0) + cause.range.startColumn;
  const to = (starts[cause.range.endLine] ?? 0) + cause.range.endColumn;
  const declaration = text.slice(from, to);
  expect(declaration).toMatch(/^color\s*:/i);
  const at = from + declaration.indexOf(cause.value, declaration.indexOf(':'));
  return text.slice(0, at) + value + text.slice(at + cause.value.length);
}

describe('watchColours', { timeout: 60_000 }, () => {
  it.each<[string, string, string?, string?]>([
    ['a plain colour', `.a{color:${FAINT}}`],
    ['an inherited colour', `body{color:#000}.w{color:${FAINT}}`],
    ['a variable', `:root{--c:${FAINT}}.a{color:var(--c)}`],
    ['a variable with a fallback', `.a{color:var(--none, ${FAINT})}`],
    ['an inherited variable', `:root{--c:${FAINT}}.w{color:var(--c)}`],
    ['the more specific rule', `.w .a{color:${FAINT}}.b{color:#000}`],
    ['the later of two equal rules', `.a{color:#000}.b{color:${FAINT}}`],
    ['the later of two in one rule', `.a{color:#000;color:${FAINT}}`],
    ['the valid one of two', `.a{color:${FAINT};color:nonsense}`],
    ['not a commented-out copy', `.a{/* color:${FAINT}; */ color:${FAINT}}`],
    ['a value with a comment in it', `.a{color:/*x*/${FAINT}}`],
    ['minified code', `p{margin:0}.a{background-color:#fff;color:${FAINT}}`],
    ['CRLF lines and emoji', `/* café 🫖 */\r\np{margin:0}\r\n/* 🫖 */ .a { color : ${FAINT} ; }`],
    ['a byte order mark', `\uFEFF.a{color:${FAINT}}`],
    ['a nested rule', `.w{& .a{color:${FAINT}}}`],
    ['a rule outside a layer', `.a{color:${FAINT}}@layer x{.w .a{color:#000}}`],
    ['an imported sheet', '@import "/i.css";', T, `.a{color:${FAINT}}`],
    [
      'the parent, when a link inherits',
      `a{color:inherit}.w{color:${FAINT}}`,
      '<div class="w"><a id="t" href="#x">t</a></div>',
    ],
  ])('FR-18: finds %s', async (_name, css, body = T, imported) => {
    const site: Record<string, string> = {
      '/': doc(body),
      '/s.css': css,
      ...(imported === undefined ? {} : { '/i.css': imported }),
    };
    const cause = await causeOf(site);
    if (!cause || !('sheet' in cause)) throw new Error(`no line found: ${JSON.stringify(cause)}`);
    const path = cause.sheet.slice(ORIGIN.length);

    const colour = await on({ ...site, [path]: swap(site[path] ?? '', cause, '#123456') }, (page) =>
      page.evaluate("getComputedStyle(document.querySelector('#t')).color"),
    );

    expect(colour).toBe('rgb(18, 52, 86)');
  });

  it('FR-18: says when the colour comes from a parent, since others may share it', async () => {
    expect(await causeOf({ '/': doc(T), '/s.css': `.w{color:${FAINT}}` })).toMatchObject({
      inherited: true,
    });
    expect(await causeOf({ '/': doc(T), '/s.css': `.a{color:${FAINT}}` })).toMatchObject({
      inherited: false,
    });
  });

  it.each<[string, string, string, string?, string?]>([
    ['important', '!important', `.a{color:${FAINT}!important}.w .a{color:#000}`],
    ['conditional', '@media', `@media (min-width:1px){.a{color:${FAINT}}}`],
    ['conditional', '@supports', `@supports (color:red){.a{color:${FAINT}}}`],
    [
      'conditional',
      '@container',
      `.w{container-type:inline-size}@container (min-width:1px){.a{color:${FAINT}}}`,
    ],
    [
      'conditional',
      'a media link',
      `.a{color:${FAINT}}`,
      T,
      '<link rel="stylesheet" media="(min-width:1px)" href="/s.css">',
    ],
    ['inline_style', 'an inline style', '', `<p id="t" style="color:${FAINT}">t</p>`],
    [
      'inline_style',
      'a colour set by script',
      '',
      `${T}<script>document.getElementById("t").style.color="${FAINT}"</script>`,
    ],
    [
      'not_found',
      'a rule added by script',
      'p{margin:0}',
      `${T}<script>document.styleSheets[0].insertRule(".w .a{color:${FAINT}}",0)</script>`,
    ],
    ['style_tag', 'a style tag', '', T, `<style>.a{color:${FAINT}}</style>`],
    [
      'other_site',
      'another site’s sheet',
      '',
      T,
      '<link rel="stylesheet" href="https://cdn.test/x.css">',
    ],
    ['see_through', 'a faded parent', `.a{color:${FAINT}}.w{opacity:.8}`],
    ['see_through', 'a see-through colour', '.a{color:rgb(168 100 58 / 80%)}'],
    ['not_found', 'no colour at all', 'p{margin:0}'],
  ])('FR-18: only reports (%s) for %s', async (stop, _name, css, body = T, head = LINK) => {
    const site = {
      '/': doc(body, head),
      '/s.css': css,
      'https://cdn.test/x.css': `.a{color:${FAINT}}`,
    };
    expect(await causeOf(site)).toEqual({ stop });
  });

  it.each([
    ['a byte order mark', `\uFEFF.a{color:${FAINT}}`],
    ['CRLF lines and emoji', `/* 🫖 */\r\n/* 🫖 */ .a { color : ${FAINT} ; }`],
    ['old Mac line ends', `p{margin:0}\r.a{color:${FAINT}}`],
    ['a form feed', `p{margin:0}\f.a{color:${FAINT}}`],
    ['comments and strings', `.b{content:"}/*"}.a{/* ; */color:/*x*/${FAINT}}`],
    ['a variable', `:root{--c:${FAINT}}.a{color:var(--c)}`],
    ['a space before a comma', `:root{--c:${FAINT}}.a{color:var( --c , red )}`],
  ])('FR-18: the style sheet guard edits the line the browser found: %s', async (_name, css) => {
    const site = { '/': doc(T), '/s.css': css };
    const cause = await causeOf(site);
    if (!cause || !('sheet' in cause)) throw new Error(`no line found: ${JSON.stringify(cause)}`);

    const fixed = applyColour(css, cause, '#123456');

    expect(fixed).not.toBeNull();
    const colour = await on({ ...site, '/s.css': fixed ?? '' }, (page) =>
      page.evaluate("getComputedStyle(document.querySelector('#t')).color"),
    );
    expect(colour).toBe('rgb(18, 52, 86)');
  });

  it('FR-18: a scan adds the line to each weak contrast issue, only when asked', async () => {
    files = {
      '/': doc('<main><h1>Shop</h1><p class="price">£24</p><p class="price">£28</p></main>'),
      '/s.css': 'body{background:#f6f1e8}\n.price{color:#a8643a}',
    };
    const faint = async (causes: boolean) =>
      (await scanPageContent(context, `${ORIGIN}/`, causes ? { causes } : {})).reported.filter(
        (r) => r.engine_rule === 'color-contrast',
      );

    const asked = await faint(true);
    expect(asked).toHaveLength(2);
    expect(asked[0]?.cause).toMatchObject({
      sheet: `${ORIGIN}/s.css`,
      value: '#a8643a',
      inherited: false,
      range: { startLine: 1 },
    });
    expect(asked[1]?.cause).toEqual(asked[0]?.cause); // one line, one cause
    expect((await faint(false)).map((r) => 'cause' in r)).toEqual([false, false]);
  });
});
