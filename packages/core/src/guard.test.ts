// Patch guard (v1.0 §9.3, addendum A.2): pure code, security critical. Compares parsed trees, not
// lines, so a change is accepted only if it is exactly an allowed attribute edit for the rule.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import hostile from './__fixtures__/hostile-html.json' with { type: 'json' };
import { applyEditOps } from './edit-ops.ts';
import { guard, type GuardReason } from './guard.ts';

const page = readFileSync(new URL('./__fixtures__/page.html', import.meta.url), 'utf8');
const hash = (s: string) => `sha256:${createHash('sha256').update(s).digest('hex')}`;

const check = (ruleId: string, after: string, before = page) =>
  guard({ ruleId, baseHash: hash(before), files: [{ path: 'index.html', before, after }] });
const edit = (from: string, to: string) => {
  if (!page.includes(from)) throw new Error(`fixture lacks ${from}`);
  return page.replace(from, to);
};
const rejects = (result: ReturnType<typeof guard>, reason: GuardReason) => {
  expect(result.ok).toBe(false);
  expect(result.reasons).toContain(reason);
};

const HERO = '<img src="hero.jpg">';
const withAlt = (alt: string) => edit(HERO, `<img src="hero.jpg" alt="${alt}">`);

describe('guard accepts allowed edits', () => {
  it.each([
    ['image-alt', withAlt('Founder holding the product')],
    ['image-alt', edit('<img src="logo.png" alt="">', '<img src="logo.png" alt="Shop logo">')],
    ['image-alt', withAlt('')],
    ['html-has-lang', edit('<html>', '<html lang="en-GB">')],
    [
      'label',
      edit('<input type="search" name="q">', '<input type="search" name="q" aria-label="Search">'),
    ],
    [
      'label',
      edit(
        '<input type="search" name="q">',
        '<input type="search" name="q" aria-labelledby="search-label">',
      ),
    ],
    ['label', edit('<label>Email</label>', '<label for="email">Email</label>')],
  ])('%s: %#', (ruleId, after) => {
    expect(check(ruleId, after)).toEqual({ ok: true, reasons: [] });
  });

  it('ignores parse errors the page already had', () => {
    const broken = page.replace('</main>', '</p></main>'); // stray end tag: a pre-existing parse error
    const after = broken.replace(HERO, '<img src="hero.jpg" alt="Hero">');
    expect(check('image-alt', after, broken)).toEqual({ ok: true, reasons: [] });
  });
});

describe('guard rejects, one reason code each', () => {
  it('UNKNOWN_RULE: a rule outside the verified set', () => {
    rejects(check('color-contrast', withAlt('x')), 'UNKNOWN_RULE');
  });

  it('BASE_MISMATCH: before does not match the base hash', () => {
    const result = guard({
      ruleId: 'image-alt',
      baseHash: hash('something else'),
      files: [{ path: 'index.html', before: page, after: withAlt('x') }],
    });
    rejects(result, 'BASE_MISMATCH');
  });

  it('MULTI_FILE: more than one file', () => {
    const file = { path: 'index.html', before: page, after: withAlt('x') };
    rejects(
      guard({
        ruleId: 'image-alt',
        baseHash: hash(page),
        files: [file, { ...file, path: 'b.html' }],
      }),
      'MULTI_FILE',
    );
  });

  it.each(['../etc/passwd', '/abs/index.html', 'a/../../b.html', 'C:\\x.html', ''])(
    'PATH_INVALID: %j',
    (path) => {
      const result = guard({
        ruleId: 'image-alt',
        baseHash: hash(page),
        files: [{ path, before: page, after: withAlt('x') }],
      });
      rejects(result, 'PATH_INVALID');
    },
  );

  it('EMPTY_PATCH: nothing changed', () => {
    rejects(check('image-alt', page), 'EMPTY_PATCH');
  });

  it.each([
    '<script>alert(1)</script>',
    '<iframe src="https://evil.example"></iframe>',
    '<style>body{display:none}</style>',
  ])('FORBIDDEN_ELEMENT: adds %s', (snippet) => {
    rejects(check('image-alt', edit('</main>', `${snippet}</main>`)), 'FORBIDDEN_ELEMENT');
  });

  it('STRUCTURE_CHANGED: removes an element', () => {
    rejects(check('image-alt', edit('<img src="logo.png" alt="">\n', '')), 'STRUCTURE_CHANGED');
  });

  it('STRUCTURE_CHANGED: reorders elements', () => {
    const swapped = edit(
      '<img src="hero.jpg">\n<img src="logo.png" alt="">',
      '<img src="logo.png" alt="">\n<img src="hero.jpg">',
    );
    rejects(check('image-alt', swapped), 'STRUCTURE_CHANGED');
  });

  it('TEXT_CHANGED: edits visible text', () => {
    rejects(check('image-alt', edit('<h1>Welcome</h1>', '<h1>Welcome!</h1>')), 'TEXT_CHANGED');
  });

  it.each([
    ['image-alt', edit(HERO, '<img src="evil.jpg">')],
    ['image-alt', edit('<html>', '<html lang="en">')],
    ['html-has-lang', withAlt('x')],
    ['html-has-lang', edit('<body>', '<body lang="en">')],
    ['label', withAlt('x')],
    ['label', edit(HERO, '<img src="hero.jpg" aria-label="x">')],
    ['image-alt', edit(HERO, '<img src="hero.jpg" style="display:none">')],
  ])('ATTRIBUTE_NOT_ALLOWED: %s %#', (ruleId, after) => {
    rejects(check(ruleId, after), 'ATTRIBUTE_NOT_ALLOWED');
  });

  it('EVENT_HANDLER: adds an on* attribute', () => {
    rejects(
      check('image-alt', edit(HERO, '<img src="hero.jpg" alt="x" onerror="alert(1)">')),
      'EVENT_HANDLER',
    );
  });

  it.each([
    ['image-alt', withAlt('&lt;b&gt;bold&lt;/b&gt;')],
    ['image-alt', withAlt('javascript:alert(1)')],
    ['image-alt', withAlt('see https://evil.example')],
    ['image-alt', withAlt('data:text/html,hi')],
    ['image-alt', withAlt('Sale \u202Eitem')],
    ['image-alt', withAlt('bell\u0007')],
    ['image-alt', withAlt('a'.repeat(251))],
    [
      'label',
      edit(
        '<input type="search" name="q">',
        `<input type="search" name="q" aria-label="${'a'.repeat(121)}">`,
      ),
    ],
    ['html-has-lang', edit('<html>', '<html lang="english language">')],
    [
      'label',
      edit('<input type="search" name="q">', '<input type="search" name="q" id="1bad id">'),
    ],
  ])('VALUE_UNSAFE: %s %#', (ruleId, after) => {
    rejects(check(ruleId, after), 'VALUE_UNSAFE');
  });

  it('DUPLICATE_ID: adds an id that already exists', () => {
    rejects(
      check(
        'label',
        edit('<input type="search" name="q">', '<input type="search" name="q" id="email">'),
      ),
      'DUPLICATE_ID',
    );
  });

  it.each([
    edit('<input type="search" name="q">', '<input type="search" name="q" aria-labelledby="nope">'),
    edit('<label>Email</label>', '<label for="missing">Email</label>'),
  ])('DANGLING_REFERENCE: %#', (after) => {
    rejects(check('label', after), 'DANGLING_REFERENCE');
  });

  it('INVALID_HTML: introduces a new parse error', () => {
    rejects(check('image-alt', edit(HERO, '<img src="hero.jpg" alt="x"">')), 'INVALID_HTML');
  });

  it('PATCH_TOO_LARGE: more than 30 changed lines', () => {
    const many = Array.from({ length: 31 }, (_, i) => `<img src="${String(i)}.png">`).join('\n');
    const before = page.replace('</main>', `${many}\n</main>`);
    const after = before.replace(/<img src="(\d+)\.png">/g, '<img src="$1.png" alt="x">');
    rejects(check('image-alt', after, before), 'PATCH_TOO_LARGE');
  });

  it('reports every reason, sorted and without duplicates', () => {
    const after = edit('</main>', '<script>1</script><script>2</script></main>').replace(
      HERO,
      '<img src="hero.jpg" onerror="x">',
    );
    const { reasons } = check('image-alt', after);
    expect(reasons).toEqual([...new Set(reasons)].sort());
    expect(reasons).toEqual(expect.arrayContaining(['EVENT_HANDLER', 'FORBIDDEN_ELEMENT']));
  });
});

describe('FR-34: the two name rules (D-092)', () => {
  const LINK = '<a href="/" aria-label="Home page">Fern</a>';
  const WORDS =
    '<h1><span aria-label="Let\'s talk"><span aria-hidden="true">Let\'s</span> <span aria-hidden="true">talk</span></span></h1>';
  const ICON = '<span class="stars" aria-label="4.8 out of 5"></span>';
  const doc = (body: string) => `<!doctype html><html lang="en"><body>\n${body}\n</body></html>`;
  const name = (rule: string, before: string, after: string) =>
    check(rule, doc(after), doc(before));

  it.each([
    ['label-content-name-mismatch', LINK, '<a href="/">Fern</a>'],
    ['label-content-name-mismatch', LINK, '<a href="/" aria-label="Fern home page">Fern</a>'],
    ['aria-prohibited-attr', WORDS, "<h1><span><span>Let's</span> <span>talk</span></span></h1>"],
    [
      'aria-prohibited-attr',
      ICON,
      '<span class="stars" aria-label="4.8 out of 5" role="img"></span>',
    ],
    ['aria-prohibited-attr', ICON, '<span class="stars"></span>'],
  ])('accepts %s: %#', (rule, before, after) => {
    expect(name(rule, before, after)).toEqual({ ok: true, reasons: [] });
  });

  it('a hidden element stays hidden: aria-hidden can only be removed', () => {
    const r = name('aria-prohibited-attr', ICON, ICON.replace('<span', '<span aria-hidden="true"'));
    rejects(r, 'ATTRIBUTE_NOT_ALLOWED');
  });

  it('a role can only be added, and only as an image', () => {
    const button = '<span role="button" aria-label="Close"></span>';
    rejects(
      name('aria-prohibited-attr', button, button.replace('role="button"', 'role="img"')),
      'ATTRIBUTE_NOT_ALLOWED',
    );
    rejects(
      name('aria-prohibited-attr', ICON, ICON.replace('<span', '<span role="button"')),
      'VALUE_UNSAFE',
    );
  });

  it('only the name attributes change', () => {
    rejects(
      name('label-content-name-mismatch', LINK, LINK.replace('href="/"', 'href="/x"')),
      'ATTRIBUTE_NOT_ALLOWED',
    );
    rejects(
      name('label-content-name-mismatch', LINK, LINK.replace('<a', '<a role="img"')),
      'ATTRIBUTE_NOT_ALLOWED',
    );
  });
});

describe('guard fuzzing', () => {
  const lines = page.split('\n');

  it('property: inserting any hostile snippet at any line is rejected', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...hostile),
        fc.integer({ min: 0, max: lines.length - 1 }),
        fc.constantFrom('image-alt', 'html-has-lang', 'label'),
        (snippet, line, ruleId) => {
          const after = [...lines.slice(0, line), snippet, ...lines.slice(line)].join('\n');
          expect(check(ruleId, after).ok).toBe(false);
        },
      ),
    );
  });

  it('property: an alt edit through applyEditOps can only ever fail on its value', () => {
    const allowedFailures = new Set<GuardReason>(['VALUE_UNSAFE']);
    fc.assert(
      fc.property(
        fc.string({ unit: 'binary' }).filter((s) => !/[\0\r]/.test(s)),
        (value) => {
          const after = applyEditOps(page, [
            { op: 'set_attr', at: page.indexOf(HERO), name: 'alt', value },
          ]);
          const { reasons } = check('image-alt', after);
          for (const r of reasons) expect(allowedFailures).toContain(r);
        },
      ),
    );
  });
});

describe('FR-38: links and buttons with no name (D-106)', () => {
  const doc = (body: string) => `<!doctype html><html lang="en"><body>\n${body}\n</body></html>`;
  const name = (rule: string, before: string, after: string) =>
    check(rule, doc(after), doc(before));
  const SVG = '<svg width="24" height="24"><path d="M3 3h18v18H3z"/></svg>';
  const ICON = `<a href="https://www.instagram.com/fern">${SVG}</a>`;
  const PICTURE = '<a href="/basket"><img src="b.png" alt=""></a>';
  const BUTTON = `<button type="button">${SVG}</button>`;
  const labelled = (s: string, label: string) => s.replace('>', ` aria-label="${label}">`);

  it.each([
    ['link-name', ICON, labelled(ICON, 'Fern on Instagram')],
    ['link-name', PICTURE, PICTURE.replace('alt=""', 'alt="Basket"')],
    ['button-name', BUTTON, labelled(BUTTON, 'Menu')],
    ['link-name', labelled(ICON, ''), labelled(ICON, 'Instagram')],
    [
      'button-name',
      '<button><span aria-hidden="true">Menu</span></button>',
      '<button aria-label="Menu"><span aria-hidden="true">Menu</span></button>',
    ],
  ])('accepts %s: %#', (rule, before, after) => {
    expect(name(rule, before, after)).toEqual({ ok: true, reasons: [] });
  });

  it.each([
    ['where the link goes', ICON.replace('/fern', '/evil'), 'ATTRIBUTE_NOT_ALLOWED'],
    ['a role', ICON.replace('<a', '<a role="button"'), 'ATTRIBUTE_NOT_ALLOWED'],
    ['a title', ICON.replace('<a', '<a title="Instagram"'), 'ATTRIBUTE_NOT_ALLOWED'],
    ['words', ICON.replace('</a>', 'Instagram</a>'), 'TEXT_CHANGED'],
  ] as const)('never changes %s', (_what, after, reason) => {
    rejects(name('link-name', ICON, after), reason);
  });

  it.each(['link', 'Button', ' icon ', 'image', 'www.instagram.com', 'icon-search.svg', '/basket'])(
    'refuses %j as a name: it says nothing, or is an address or a file name',
    (label) => {
      rejects(name('link-name', ICON, labelled(ICON, label)), 'VALUE_UNSAFE');
      rejects(
        name('link-name', PICTURE, PICTURE.replace('alt=""', `alt="${label}"`)),
        'VALUE_UNSAFE',
      );
    },
  );

  it('an empty alt names nothing', () => {
    const noAlt = PICTURE.replace(' alt=""', '');
    rejects(name('link-name', noAlt, PICTURE), 'VALUE_UNSAFE');
  });

  it('only a link or button with no name of its own is touched', () => {
    const words = '<a href="/x">Our mugs</a>';
    rejects(name('link-name', words, labelled(words, 'Free delivery')), 'OUTSIDE_POSITION');
    const named = labelled(ICON, 'Instagram');
    rejects(name('link-name', named, labelled(ICON, 'Facebook')), 'OUTSIDE_POSITION');
    const titled = ICON.replace('<a', '<a title="Instagram"');
    rejects(name('link-name', titled, labelled(titled, 'Facebook')), 'OUTSIDE_POSITION');
  });

  it('only a picture inside such a link or button is touched', () => {
    const loose = '<img src="b.png" alt="">';
    rejects(name('link-name', loose, '<img src="b.png" alt="Basket">'), 'OUTSIDE_POSITION');
    const beside = '<a href="/x"><img src="b.png" alt=""> Our mugs</a>';
    rejects(
      name('link-name', beside, beside.replace('alt=""', 'alt="Basket"')),
      'OUTSIDE_POSITION',
    );
    rejects(
      name('button-name', PICTURE, PICTURE.replace('alt=""', 'alt="Basket"')),
      'OUTSIDE_POSITION',
    );
  });

  it('changes one thing at a time', () => {
    const two = `${ICON}\n${ICON}`;
    const both = `${labelled(ICON, 'Instagram')}\n${labelled(ICON, 'Instagram')}`;
    rejects(name('link-name', two, both), 'OUTSIDE_POSITION');
  });
});

describe('FR-39: a vague link joined to its heading (D-108)', () => {
  const doc = (body: string) => `<!doctype html><html lang="en"><body>\n${body}\n</body></html>`;
  const CARD = '<h2>Glazing</h2>\n<p>Start here.</p>\n<a href="/g">Read more</a>';
  const JOINED =
    '<h2 id="glazing">Glazing</h2>\n<p>Start here.</p>\n<a href="/g" id="glazing-link" aria-labelledby="glazing-link glazing">Read more</a>';
  const join = (after: string, before = CARD) => check('vague-link', doc(after), doc(before));

  it('FR-39: accepts new ids and a name made of the link and the heading', () => {
    expect(join(JOINED)).toEqual({ ok: true, reasons: [] });
  });

  it('FR-39: accepts ids that were already there', () => {
    const before = CARD.replace('<h2>', '<h2 id="h">').replace('<a ', '<a id="l" ');
    const after = before.replace('id="l"', 'id="l" aria-labelledby="l h"');
    expect(join(after, before)).toEqual({ ok: true, reasons: [] });
  });

  it.each<[string, string, GuardReason]>([
    ['the heading first, so the words on screen come second', JOINED.replace('"glazing-link glazing"', '"glazing glazing-link"'), 'OUTSIDE_POSITION'],
    ['the heading alone', JOINED.replace('"glazing-link glazing"', '"glazing"'), 'OUTSIDE_POSITION'],
    ['a third id', JOINED.replace('"glazing-link glazing"', '"glazing-link glazing glazing"'), 'OUTSIDE_POSITION'],
    ['an id that is not there', JOINED.replace('"glazing-link glazing"', '"glazing-link gone"'), 'DANGLING_REFERENCE'],
    ['a paragraph in place of the heading', JOINED.replace('<h2 id="glazing">', '<h2>').replace('<p>', '<p id="glazing">'), 'ATTRIBUTE_NOT_ALLOWED'],
    ['ids and no name', CARD.replace('<h2>', '<h2 id="glazing">'), 'OUTSIDE_POSITION'],
    ['new words', JOINED.replace('Read more', 'Read all'), 'TEXT_CHANGED'],
    ['another address', JOINED.replace('/g', '/evil'), 'ATTRIBUTE_NOT_ALLOWED'],
    ['a written name', CARD.replace('<a ', '<a aria-label="Glazing" '), 'ATTRIBUTE_NOT_ALLOWED'],
  ])('FR-39: refuses %s', (_why, after, reason) => {
    rejects(join(after), reason);
  }); // prettier-ignore

  it('FR-39: refuses to change an id that is there, a name that is there, or a second link', () => {
    const own = CARD.replace('<h2>', '<h2 id="old">');
    rejects(join(JOINED, own), 'ATTRIBUTE_NOT_ALLOWED');
    const named = CARD.replace('<a ', '<a aria-label="Read more about glazing" ');
    rejects(join(JOINED.replace('<a ', '<a aria-label="Read more about glazing" '), named), 'OUTSIDE_POSITION');
    const two = `${CARD}\n<a href="/w">Read more</a>`;
    rejects(join(`${JOINED}\n<a href="/w" id="w" aria-labelledby="w glazing">Read more</a>`, two), 'OUTSIDE_POSITION');
  }); // prettier-ignore
});
