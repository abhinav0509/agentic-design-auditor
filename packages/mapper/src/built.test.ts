// Finding the source line on a site built from components (FR-46, D-115). The pages in fixtures/next-site
// were rendered by Next.js from an invented site; each element carries its true line in data-loc, which
// is taken out before the mapper sees the page.
import { parse, type DefaultTreeAdapterMap } from 'parse5';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mapBuilt } from './built.ts';

const ROOT = join(import.meta.dirname, '../../../fixtures/next-site');
const SITE = 'https://site.test';
const CODE = Object.fromEntries(
  readdirSync(join(ROOT, 'code'), { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.\w+$/.test(f))
    .map((f) => [f, readFileSync(join(ROOT, 'code', f), 'utf8')]),
);

/** The page without its markers, and the true line of each element by where its tag starts. */
function unmark(marked: string) {
  const truth = new Map<number, string | null>();
  let html = '';
  let from = 0;
  for (const m of marked.matchAll(/<[a-z][^>]*>/gi)) {
    html += marked.slice(from, m.index);
    const loc = / data-loc="([^"]*)"/.exec(m[0]);
    truth.set(html.length, loc?.[1] ?? null);
    html += loc ? m[0].replace(loc[0], '') : m[0];
    from = m.index + m[0].length;
  }
  return { html: html + marked.slice(from), truth };
}
type Node = DefaultTreeAdapterMap['node'];
function offsets(html: string): number[] {
  const walk = (n: Node): number[] => [
    ...('tagName' in n &&
    n.sourceCodeLocation &&
    !['head', 'meta', 'link', 'title'].includes(n.tagName)
      ? [n.sourceCodeLocation.startOffset]
      : []),
    ...('childNodes' in n ? n.childNodes.flatMap(walk) : []),
  ];
  return walk(parse(html, { sourceCodeLocationInfo: true }));
}

/** A one-page site: what the first `<mark>`-ed element maps to, as `file:line` or the reason. */
function one(files: Record<string, string>, body: string, tag: string, nth = 0) {
  const html = `<!DOCTYPE html><html><body>${body}</body></html>`;
  const at = [...html.matchAll(new RegExp(`<${tag}\\b`, 'g'))][nth]?.index ?? -1;
  const m = mapBuilt({
    files: {
      'app/layout.jsx':
        'export default function L({ children }) { return <html><body>{children}</body></html>; }',
      ...files,
    },
    pageUrl: SITE,
    html,
    at,
  });
  return m.mapped ? { line: `${m.file}:${String(m.line)}`, fixed: m.fixed } : m.reason;
}
const page = (jsx: string, before = '') => ({
  'app/page.jsx': `${before}\nexport default function P() {\nreturn ${jsx};\n}`,
});

describe('a site built with Next.js', () => {
  it.each([
    ['home', '/', 40],
    ['contact', '/contact', 29],
    ['kiln', '/work/kiln', 27],
    ['fern', '/work/fern', 27],
    ['hard', '/hard', 27],
  ])(
    'FR-46: %s: every element maps to its true line, and look-alikes to none',
    (name, path, own) => {
      const { html, truth } = unmark(readFileSync(join(ROOT, 'pages', `${name}.html`), 'utf8'));
      let right = 0;
      const wrong: unknown[] = [];
      for (const at of offsets(html)) {
        const m = mapBuilt({ files: CODE, pageUrl: `${SITE}${path}`, html, at });
        const said = m.mapped ? `${m.file}:${String(m.at)}` : null;
        if (said !== (truth.get(at) ?? null))
          wrong.push([html.slice(at, at + 60), said, truth.get(at)]);
        else if (said) right++;
      }
      expect(wrong).toEqual([]);
      expect(right).toBe(own);
    },
  );

  it('FR-46: two lines that could both have drawn it are left alone', () => {
    const jsx = '<main>{a ? <img src="/x.png" /> : <img src="/x.png" />}</main>';
    expect(one(page(jsx), '<main><img src="/x.png"></main>', 'img')).toBe('ambiguous');
  });

  it('FR-46: a page that may show "not found" instead still maps', () => {
    const files = {
      'app/page.jsx':
        'import { notFound } from "next/navigation";\nexport default function P({ x }) {\nif (!x) return notFound();\nreturn <main><img src="/x.png" /></main>;\n}',
    };
    expect(one(files, '<main><img src="/x.png"></main>', 'img')).toEqual({
      line: 'app/page.jsx:4',
      fixed: true,
    });
  });

  it('FR-46: a page the code does not explain is left alone, and so is an address with no page', () => {
    expect(one(page('<main><p /></main>'), '<main><img src="/x.png"></main>', 'img')).toBe(
      'no_match',
    );
    expect(one({}, '<main></main>', 'main')).toBe('no_file');
  });

  it('FR-46: code that cannot be read is left alone, and code that calls itself ends', () => {
    expect(
      one({ 'app/page.jsx': 'export default function P( {' }, '<p></p>', 'p'),
    ).not.toHaveProperty('line');
    const files = page('<main><T /></main>', 'function T() { return <ul><T /></ul>; }');
    expect(one(files, '<main><ul></ul></main>', 'ul')).not.toBeUndefined();
  });

  it.each([
    ['one picture with its address in the code', '<img src="/x.png" />', '', true],
    ['a picture whose address comes from data', '<img src={data.src} />', '', false],
    [
      'a fixed address through a component',
      '<Pic s="/x.png" />',
      'const Pic = ({ s }) => <img src={s} />;',
      true,
    ],
    [
      'a component used for two pictures',
      '<><Pic s="/x.png" /><Pic s="/y.png" /></>',
      'const Pic = ({ s }) => <img src={s} />;',
      false,
    ],
  ])('FR-46: %s, one text fits: %s', (_name, jsx, before, fixed) => {
    const imgs = '<img src="/x.png">' + (jsx.includes('/y.png') ? '<img src="/y.png">' : '');
    expect(one(page(`<main>${jsx}</main>`, before), `<main>${imgs}</main>`, 'img')).toMatchObject({
      fixed,
    });
  });

  it('FR-46: a button drawn once takes one text; one drawn from a list, or on many pages, does not', () => {
    const button = '<main><button><svg></svg></button></main>';
    expect(one(page('<main><button><svg /></button></main>'), button, 'button')).toMatchObject({
      fixed: true,
    });
    const list = page('<main>{items.map((i) => <button key={i}><svg /></button>)}</main>');
    expect(one(list, button, 'button')).toMatchObject({ fixed: false });
    const html = `<!DOCTYPE html><html><body>${button}</body></html>`;
    const m = mapBuilt({
      files: {
        'app/layout.jsx':
          'export default function L({ children }) { return <html><body>{children}</body></html>; }',
        'app/work/[slug]/page.jsx':
          'export default function W() { return <main><button><svg /></button></main>; }',
      },
      pageUrl: `${SITE}/work/kiln`,
      html,
      at: html.indexOf('<button'),
    });
    expect(m).toMatchObject({ mapped: true, fixed: false });
  });
});
