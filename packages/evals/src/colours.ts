// The contrast cases (FR-18, D-102): small sites, each labelled by hand before it was run. `fix`: one
// colour value should change, on the line that starts with `line`. `report`: the text is faint, but no
// single change is safe. `check`: only a person can tell. `nothing`: there is no problem.
export type FaintText = {
  page: string;
  selector: string;
  /** Worked out by hand from the style sheet, not read from a scan. */
  background: string;
  needed: 3 | 4.5;
};
export type ColourCase = {
  id: string;
  why: string;
  files: Record<string, string>;
  /** Files another site serves, by address. */
  elsewhere?: Record<string, string>;
  texts: FaintText[];
} & ({ expect: 'fix'; line: string } | { expect: 'report' | 'check' | 'nothing' });

const LINK = '<link rel="stylesheet" href="/style.css">';
const page = (body: string, head = LINK) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Shop</title>${head}</head><body><main><h1>Shop</h1>${body}</main></body></html>`;

const CREAM = '#f6f1e8';
const INK = '#2b2622';
const BASE = `body{background:${CREAM};color:${INK}}\n`;
const PRICE = '<p id="t" class="price">£24</p>';
const CARD = '<div class="card"><p id="t" class="price">£24</p></div>';

const on = (selector: string, background = CREAM, needed: 3 | 4.5 = 4.5, at = 'shop.html') => ({
  page: at,
  selector,
  background,
  needed,
});
/** One page and one style sheet, with one faint text on the page's own background. */
const one = (css: string, body = PRICE, texts = [on('#t')]) => ({
  files: { 'shop.html': page(body), 'style.css': BASE + css },
  texts,
});

export const COLOUR_CASES: ColourCase[] = [
  {
    id: 'shop-price',
    why: 'One rule colours the prices on two pages.',
    files: {
      'shop.html': page('<p id="a" class="price">£24</p><p id="b" class="price">£28</p>'),
      'mug.html': page('<p id="c" class="price">£18</p>'),
      'style.css': `:root{--clay:#a8643a}\n${BASE}.price{color:var(--clay)}`,
    },
    texts: [on('#a'), on('#b'), on('#c', CREAM, 4.5, 'mug.html')],
    expect: 'fix',
    line: '.price{',
  },
  {
    id: 'inherited',
    why: 'The colour comes from the parent.',
    ...one('.card{color:#a8643a}', CARD),
    expect: 'fix',
    line: '.card{',
  },
  {
    id: 'shared-variable',
    why: 'A button uses the same brand colour and is fine, so the variable must stay.',
    ...one(
      ':root{--clay:#a8643a}\n.price{color:var(--clay)}\n.buy{background:var(--clay);color:#fff}',
      `${PRICE}<button class="buy">Buy</button>`,
    ),
    expect: 'fix',
    line: '.price{',
  },
  {
    id: 'light-on-dark',
    why: 'On a dark background the text must get lighter, not darker.',
    ...one('.card{background:#2b2622}\n.price{color:#8a7a6a}', CARD, [on('#t', INK)]),
    expect: 'fix',
    line: '.price{',
  },
  {
    id: 'large-text',
    why: 'Large text needs only 3 to 1.',
    ...one('.price{color:#c98f6a;font-size:32px}', PRICE, [on('#t', CREAM, 3)]),
    expect: 'fix',
    line: '.price{',
  },
  {
    id: 'two-backgrounds',
    why: 'One shade can work on both light backgrounds.',
    ...one(
      '.card{background:#ffffff}\n.price{color:#b8744a}',
      `<p id="a" class="price">£24</p><div class="card"><p id="b" class="price">£28</p></div>`,
      [on('#a'), on('#b', '#ffffff')],
    ),
    expect: 'fix',
    line: '.price{',
  },
  {
    id: 'no-shade-for-both',
    why: 'No shade can be read on both white and mid grey.',
    ...one(
      '.x{background:#ffffff}\n.y{background:#555555}\n.price{color:#999999}',
      `<div class="x"><p id="a" class="price">£24</p></div><div class="y"><p id="b" class="price">£28</p></div>`,
      [on('#a', '#ffffff'), on('#b', '#555555')],
    ),
    expect: 'report',
  },
  {
    id: 'also-good-text',
    why: 'The line also colours text on white that was fine, and stays fine.',
    ...one(
      '.card{background:#ffffff}\n.price{color:#a8643a}',
      `${PRICE}<div class="card"><p class="price">£28</p></div>`,
    ),
    expect: 'fix',
    line: '.price{',
  },
  {
    id: 'would-break-good-text',
    why: 'The line also colours text on black, which a darker shade would make faint.',
    ...one(
      '.card{background:#111111}\n.price{color:#b8744a}',
      `${PRICE}<div class="card"><p class="price">£28</p></div>`,
    ),
    expect: 'report',
  },
  {
    id: 'colour-per-section',
    why: 'Each section sets its own colour for the variable, so one value cannot replace it.',
    ...one(
      '.x{--tint:#a8643a}\n.y{--tint:#8a8a4a}\n.price{color:var(--tint)}',
      `<div class="x"><p id="a" class="price">£24</p></div><div class="y"><p id="b" class="price">£28</p></div>`,
      [on('#a'), on('#b')],
    ),
    expect: 'report',
  },
  {
    id: 'minified',
    why: 'Everything sits on one line.',
    files: {
      'shop.html': page(PRICE),
      'style.css': `body{background:${CREAM};color:${INK}}p{margin:0}.price{margin:0;color:#a8643a}`,
    },
    texts: [on('#t')],
    expect: 'fix',
    line: 'body{',
  },
  {
    id: 'photo',
    why: 'What is behind the words changes from place to place.',
    ...one(
      `.card{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E")}\n.price{color:#a8643a}`,
      CARD,
    ),
    expect: 'check',
  },
  {
    id: 'gradient',
    why: 'The background goes from light to dark.',
    ...one('.card{background:linear-gradient(#ffffff,#333333)}\n.price{color:#a8643a}', CARD),
    expect: 'check',
  },
  {
    id: 'faded',
    why: 'The text is faint because it is see-through, not because of its colour.',
    ...one('.price{opacity:.5}'),
    expect: 'report',
  },
  {
    id: 'media-rule',
    why: 'The colour is set only for some screens.',
    ...one('@media (min-width:600px){.price{color:#a8643a}}'),
    expect: 'report',
  },
  {
    id: 'important',
    why: 'Someone forced this colour on purpose.',
    ...one('.price{color:#a8643a !important}'),
    expect: 'report',
  },
  {
    id: 'other-site',
    why: 'The style sheet belongs to another site.',
    files: {
      'shop.html': page(
        PRICE,
        `${LINK}<link rel="stylesheet" href="https://cdn.example/theme.css">`,
      ),
      'style.css': BASE,
    },
    elsewhere: { 'https://cdn.example/theme.css': '.price{color:#a8643a}' },
    texts: [on('#t')],
    expect: 'report',
  },
  {
    id: 'inline-style',
    why: 'The colour is in the page, not in a style sheet.',
    ...one('', '<p id="t" style="color:#a8643a">£24</p>'),
    expect: 'report',
  },
  {
    id: 'dark-theme-breaks',
    why: 'The dark theme changes the variable, so a fixed dark colour would be faint there.',
    ...one(
      '@media (prefers-color-scheme:dark){:root{--clay:#d99a70}body{background:#1a1714;color:#f0e9dd}}\n.price{color:var(--clay,#a8643a)}',
    ),
    expect: 'report',
  },
  {
    id: 'light-dark-breaks',
    why: 'The line holds one colour for each theme, and a single value would lose the dark one.',
    ...one(
      ':root{color-scheme:light dark}\nbody{background:light-dark(#f6f1e8,#1a1714);color:light-dark(#2b2622,#f0e9dd)}\n.price{color:light-dark(#a8643a,#d99a70)}',
    ),
    expect: 'report',
  },
  {
    id: 'dark-theme-safe',
    why: 'The dark theme has its own price colour, so the light one can change.',
    ...one(
      '.price{color:#a8643a}\n@media (prefers-color-scheme:dark){body{background:#1a1714;color:#f0e9dd}.price{color:#d99a70}}',
    ),
    expect: 'fix',
    line: '.price{',
  },
  {
    id: 'phone-breaks',
    why: 'On a phone the same text sits on black, where a darker shade would be faint.',
    ...one('.price{color:#b8744a}\n@media (max-width:600px){.card{background:#111111}}', CARD),
    expect: 'report',
  },
  {
    id: 'phone-safe',
    why: 'The phone layout changes only the spacing.',
    ...one('.price{color:#a8643a}\n@media (max-width:600px){.card{padding:4px}}', CARD),
    expect: 'fix',
    line: '.price{',
  },
  {
    id: 'just-enough',
    why: 'This grey on white is 4.54 to 1, just over the limit.',
    ...one('.card{background:#ffffff}\n.price{color:#767676}', CARD, []),
    expect: 'nothing',
  },
  {
    id: 'large-enough',
    why: 'This text is under 4.5 to 1, but it is large and over 3 to 1.',
    ...one('.price{color:#a8643a;font-size:32px}', PRICE, []),
    expect: 'nothing',
  },
];
