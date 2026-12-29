// Link names and picture descriptions that say little (FR-45, D-114): code can point, a person decides.
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scanPageContent } from './scanner.ts';
import { guardContext } from './url-safety.ts';

const PAGE = 'https://words.test/';
const PIXEL =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='2'/%3E";
let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
}, 60_000);
afterAll(async () => {
  await browser.close();
});

async function scan(body: string) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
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
    const { undecided } = await scanPageContent(context, PAGE);
    return undecided
      .filter((u) => ['link-name-code', 'alt-says-little'].includes(u.engine_rule))
      .map((u) => [u.engine_rule, /id="(\w+)"/.exec(u.html)?.[1]]);
  } finally {
    await context.close();
  }
}
const img = (id: string, alt: string, more = 'width="400" height="200"') =>
  `<img id="${id}" alt="${alt}" src="${PIXEL}" ${more}>`;

describe.concurrent('words that say little', { timeout: 60_000 }, () => {
  it('FR-45: a link named by a long code is left for a person', async () => {
    const got = await scan(
      '<a id="a" href="/x">6982ca9769567da277f71be0-dcelolxzql.example.com/</a> <a id="b" href="/y">Order 20260114</a> <a id="c" href="https://fern.example">fern.example</a> <a id="d" href="mailto:a1b2c3d4e5f6g7h8@x.example">a1b2c3d4e5f6g7h8@x.example</a>',
    );
    expect(got).toEqual([['link-name-code', 'a']]);
  });

  it.each([
    ['a file name', img('p', 'IMG_2041.jpg')],
    ['one empty word', img('p', 'Image')],
    ['only the heading', `<h2>Kiln map</h2>${img('p', 'Kiln map')}`],
  ])('FR-45: a big picture described by %s is left for a person', async (_name, body) => {
    expect(await scan(body)).toEqual([['alt-says-little', 'p']]);
  });

  it('FR-45: three pictures told apart only by a number are left for a person', async () => {
    const got = await scan(img('a', 'Kiln 1') + img('b', 'Kiln 2') + img('c', 'Kiln 3'));
    expect(got).toEqual(['a', 'b', 'c'].map((id) => ['alt-says-little', id]));
  });

  it('FR-45: says nothing about pictures with a real description, decoration, or a card’s own picture', async () => {
    const got = await scan(
      `${img('a', 'Blue mug on a wooden shelf')}${img('b', '')}<a href="/m">${img('c', 'Blue mug')}<h2>Blue mug</h2></a>` +
        `${img('d', 'Kiln 1')}${img('e', 'Kiln 2')}${img('f', 'Shop', 'width="60" height="40"')}` +
        `<div style="display:none">${img('g', 'Image')}</div>`,
    );
    expect(got).toEqual([]);
  });
});
