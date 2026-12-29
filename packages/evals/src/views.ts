// The small screen, large text, touch and dark theme cases (FR-37): small pages, each labelled by hand
// before the check was written. `problems` must be reported and `check` left for a person. Nothing else
// may be said about a page.
export type ViewCase = {
  id: string;
  why: string;
  html: string;
  /** [rule, selector] */
  problems: [string, string][];
  check: [string, string][];
};

const page = (body: string, css = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Shop</title><style>*{box-sizing:border-box}body{margin:8px;font:16px/1.5 sans-serif;background:#fff;color:#222}${css}</style></head><body><main id="main">${body}</main></body></html>`;
type Labels = { problems?: [string, string][]; check?: [string, string][] };
const make = (id: string, why: string, labels: Labels, body: string, css?: string): ViewCase => ({
  id,
  why,
  html: page(body, css),
  problems: labels.problems ?? [],
  check: labels.check ?? [],
});
const good = (id: string, why: string, body: string, css?: string) => make(id, why, {}, body, css);

const STORY =
  'We started with one kiln and a borrowed wheel. Today four of us throw, glaze and fire every piece in the same small room by the river.';
const PIXEL =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='600' height='200'%3E%3Crect width='600' height='200' fill='%23999'/%3E%3C/svg%3E";
const DARK = '@media (prefers-color-scheme:dark)';

export const VIEW_CASES: ViewCase[] = [
  // Sideways scrolling
  good(
    'plain',
    'Words and a link that wrap.',
    `<p>${STORY}</p><p>₹1,500 a person, <a href="#a">all in</a></p>`,
  ),
  good(
    'fitting-picture',
    'The picture shrinks to the screen.',
    `<p>${STORY}</p><img id="i" src="${PIXEL}" alt="Kiln" width="600" height="200">`,
    'img{max-width:100%;height:auto}',
  ),
  good(
    'scrolling-table',
    'A wide table scrolls inside its own box.',
    '<div id="box" tabindex="0"><table id="t"><tr><td>Mug</td><td>₹850</td></tr></table></div>',
    '#box{overflow-x:auto}#t{width:700px}',
  ),
  good(
    'off-canvas-menu',
    'A closed menu waits outside the screen.',
    `<nav id="menu"><a href="#a">Mugs</a></nav><p>${STORY}</p>`,
    'html,body{overflow-x:hidden}#menu{position:absolute;left:100%;width:260px}',
  ),
  good(
    'columns-stack',
    'Two columns become one on a phone.',
    `<div id="g"><p>${STORY}</p><p>${STORY}</p></div>`,
    '#g{display:grid;grid-template-columns:1fr 1fr;gap:20px}@media (max-width:600px){#g{grid-template-columns:1fr}}',
  ),
  make(
    'fixed-box',
    'A box of words is always 600 pixels wide.',
    { problems: [['page-scrolls-sideways', '#wide']] },
    `<div id="wide"><p>${STORY}</p></div>`,
    '#wide{width:600px}',
  ),
  make(
    'wide-form',
    'A search field never gets narrower.',
    { problems: [['page-scrolls-sideways', '#q']] },
    '<label for="q">Search</label><br><input id="q" type="search">',
    '#q{width:480px}',
  ),
  make(
    'long-word',
    'One long word cannot break.',
    { problems: [['page-scrolls-sideways', '#w']] },
    `<p id="w">Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft</p>`,
  ),
  make(
    'no-wrap',
    'A price line may not wrap.',
    { problems: [['page-scrolls-sideways', '#p']] },
    '<p id="p">₹1,500 a person, all clay, glazes and firing included</p>',
    '#p{white-space:nowrap}',
  ),
  make(
    'wide-table',
    'A table wider than the screen. Tables may need the width.',
    { check: [['wide-content', '#t']] },
    '<table id="t"><tr><td>Mug</td><td>₹850</td></tr></table>',
    '#t{width:700px}',
  ),
  make(
    'wide-chart',
    'A chart keeps its size, as on the sample shop.',
    { check: [['wide-content', '#c']] },
    `<p>${STORY}</p><img id="c" src="${PIXEL}" alt="Sales by month">`,
  ),
  make(
    'chart-in-column',
    'A chart stretches the column it is in.',
    { check: [['wide-content', '#c']] },
    `<div id="g"><div><img id="c" src="${PIXEL}" alt="Sales by month"></div></div>`,
    '#g{display:grid;grid-template-columns:1fr}',
  ),
  make(
    'code-sample',
    'Code keeps its line breaks, so it may need the width.',
    { check: [['wide-content', '#code']] },
    '<pre id="code">const price = mugs.filter((m) => m.glaze === "blue").map((m) => m.price);</pre>',
  ),

  // Words cut off
  good(
    'screen-reader-words',
    'Words meant only for screen readers are hidden on purpose.',
    `<p>${STORY} <span id="s">Opens in a new tab</span></p>`,
    '#s{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}',
  ),
  good(
    'growing-box',
    'A box with a smallest height grows with its words.',
    `<div id="b"><p>${STORY}</p></div>`,
    '#b{min-height:60px;overflow:hidden;background:#eee}',
  ),
  good(
    'tight-line',
    'The box is a hair shorter than the line, and no letter is lost.',
    '<p id="p">Mugs and jars</p>',
    '#p{height:1.375em;overflow:hidden}',
  ),
  good(
    'logo-words',
    'The words are swapped for a picture on every screen.',
    '<a id="logo" href="#a">Fern and Clay</a>',
    '#logo{display:block;width:120px;height:40px;overflow:hidden;text-indent:-9999px;background:#363}',
  ),
  make(
    'fixed-height',
    'The box fits its words on a wide screen, and hides half of them on a phone.',
    { problems: [['words-cut-off', '#card']] },
    `<p id="card">${STORY}</p>`,
    '#card{height:52px;overflow:hidden}',
  ),
  make(
    'page-hides-overflow',
    'The page stops sideways scrolling by hiding what does not fit.',
    { problems: [['words-cut-off', '#p']] },
    '<p id="p">₹1,500 a person, all clay, glazes and firing included</p>',
    'html,body{overflow-x:hidden}#p{white-space:nowrap}',
  ),
  make(
    'cut-when-zoomed',
    'At 200% the menu bar is one line high, and its words need two.',
    { problems: [['words-cut-off', '#bar']] },
    '<p id="bar">Mugs, plates, bowls, jars, vases, tiles, lamps, planters, workshops, gift cards and repairs</p>',
    '#bar{height:26px;overflow:hidden}@media (max-width:400px){#bar{height:auto}}',
  ),
  make(
    'ellipsis',
    'A title is shortened with dots on a phone.',
    { check: [['words-shortened', '#t']] },
    `<h2 id="t">Stoneware mug in pale blue glaze, 350 ml</h2>`,
    '#t{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
  ),
  make(
    'clamped',
    'A summary shows two lines everywhere.',
    { check: [['words-shortened', '#s']] },
    `<p id="s">${STORY} ${STORY} ${STORY}</p>`,
    '#s{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
  ),
  make(
    'read-more',
    'A button next to the words shows the rest.',
    { check: [['words-shortened', '#s']] },
    `<div><p id="s">${STORY}</p><button id="m" aria-expanded="false">Read more</button></div>`,
    '#s{height:52px;overflow:hidden}#m{min-height:32px}',
  ),
  make(
    'slides',
    'A row of cards shows fewer at a time on a phone.',
    { check: [['words-shortened', '#row']] },
    '<div id="row"><p>Stoneware mug</p><p>Dinner plate</p><p>Terracotta jar</p></div>',
    '#row{display:flex;overflow:hidden}#row p{flex:0 0 200px;margin:0}',
  ),
  make(
    'text-only',
    'A button fits its words until only the text is made bigger.',
    { check: [['words-shortened', '#b']] },
    '<a id="b" href="#a">Add to basket</a>',
    '#b{display:block;width:160px;height:28px;overflow:hidden}',
  ),

  // Touch targets
  good(
    'spaced-targets',
    'Two small buttons with plenty of room around them.',
    '<button id="a" aria-label="Less">-</button><button id="b" aria-label="More">+</button>',
    'button{width:16px;height:16px;padding:0;margin:20px}',
  ),
  good(
    'link-in-words',
    'A link inside a sentence may be as small as its line.',
    `<p>${STORY} <a href="#a">Visit</a> <a href="#b">us</a>.</p>`,
  ),
  make(
    'tiny-targets',
    'Two tiny buttons touch each other.',
    {
      problems: [
        ['target-size', '#a'],
        ['target-size', '#b'],
      ],
    },
    '<div id="d"><button id="a" aria-label="Less">-</button><button id="b" aria-label="More">+</button></div>',
    '#d{display:flex}button{width:16px;height:16px;padding:0;border:0}',
  ),

  // Dark theme
  good(
    'dark-fine',
    'The dark theme has its own readable colours.',
    `<p>${STORY}</p>`,
    `${DARK}{body{background:#161616;color:#eee}}`,
  ),
  good(
    'faint-in-both',
    'Faint in both themes. That is one problem, and the scan already has it.',
    '<p id="p">₹850</p>',
    `#p{color:#999}${DARK}{#p{color:#aaa}}`,
  ),
  make(
    'dark-faint',
    'The price keeps its light theme colour on a dark page.',
    { problems: [['color-contrast-dark', '#p']] },
    '<p id="p">₹850</p>',
    `#p{color:#333}${DARK}{body{background:#161616;color:#eee}}`,
  ),
  make(
    'dark-by-script',
    'A script reads the device’s theme when the page loads.',
    { problems: [['color-contrast-dark', '#p']] },
    '<p id="p">₹850</p><script>if(matchMedia("(prefers-color-scheme:dark)").matches)document.body.style.background="#161616"</script>',
    '#p{color:#333}',
  ),
  make(
    'dark-picture',
    'In the dark theme the words sit on a blend of colours.',
    { check: [['color-contrast-dark', '#p']] },
    '<p id="p">₹850</p>',
    `${DARK}{#p{color:#eee;background:linear-gradient(#111,#999)}}`,
  ),
];

/** A second round, labelled after the check worked on the first and before it saw these. */
export const UNSEEN_VIEW_CASES: ViewCase[] = [
  good(
    'flex-wrap',
    'Cards wrap onto new lines.',
    `<div id="r"><p>${STORY}</p><p>Mug, ₹850</p><p>Jar, €24</p></div>`,
    '#r{display:flex;flex-wrap:wrap;gap:12px}#r p{flex:1 1 240px}',
  ),
  good(
    'image-slider',
    'A row of pictures scrolls in its own box.',
    `<div id="s" tabindex="0"><img src="${PIXEL}" alt="Kiln"><img src="${PIXEL}" alt="Wheel"></div>`,
    '#s{display:flex;overflow-x:auto}',
  ),
  good(
    'closed-panel',
    'A closed panel has no height, and its words are not shown yet.',
    `<button id="b" aria-expanded="false">Delivery</button><div id="p"><p>${STORY}</p></div>`,
    '#b{min-height:32px}#p{max-height:0;overflow:hidden}',
  ),
  good(
    'rounded-badge',
    'A round badge clips its corners, not its number.',
    '<p>Basket <span id="n">3</span></p>',
    '#n{display:inline-block;width:28px;height:28px;line-height:28px;border-radius:14px;overflow:hidden;text-align:center;background:#eee}@media (min-width:0){#n{width:3em;height:2em;line-height:2em}}',
  ),
  good(
    'sticky-header',
    'A fixed bar is as wide as the screen.',
    `<header id="h">Fern and Clay</header><p>${STORY}</p>`,
    '#h{position:fixed;top:0;left:0;right:0;background:#fff}main{padding-top:60px}',
  ),
  good(
    'dark-variables',
    'Colours are variables, and both sets are readable.',
    '<p id="p">€24</p>',
    `:root{--ink:#222;--paper:#fff}${DARK}{:root{--ink:#ddd;--paper:#111}}#p,body{color:var(--ink);background:var(--paper)}`,
  ),
  make(
    'stretched-column',
    'One wide form stretches its column, and the picture and button in it.',
    { problems: [['page-scrolls-sideways', '#f']] },
    `<div id="g"><div><form id="f"><label for="q">Name</label> <input id="q" size="10"></form><img id="i" src="${PIXEL}" alt="Kiln"><button id="b" type="button">Call us about a workshop</button></div></div>`,
    '#g{display:grid;grid-template-columns:1fr}#f{min-width:520px}img{max-width:100%;height:auto}#b{display:block;width:100%;min-height:32px}',
  ),
  good(
    'label-for-screen-readers-on-phones',
    'On a phone the button shows only its picture, and keeps its words for screen readers.',
    '<button id="b"><span aria-hidden="true">★</span> <span id="s">Save this mug</span></button>',
    '#b{min-height:32px;min-width:32px}@media (max-width:400px){#s{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}}',
  ),
  make(
    'min-width-page',
    'The whole page may not get narrower than 900 pixels.',
    { problems: [['page-scrolls-sideways', '#main']] },
    `<p>${STORY}</p>`,
    '#main{min-width:900px}',
  ),
  make(
    'long-address',
    'An email address cannot break.',
    { problems: [['page-scrolls-sideways', '#e']] },
    '<p>Write to <a id="e" href="#a">workshopsandprivateevents@fernandclaypottery.example</a></p>',
  ),
  make(
    'video',
    'An embedded video keeps its size.',
    { check: [['wide-content', '#v']] },
    '<video id="v" width="640" height="360" controls></video>',
  ),
  make(
    'hero-cut',
    'The words of a banner need more height on a phone.',
    { problems: [['words-cut-off', '#hero']] },
    `<div id="hero"><h1>Handmade pottery from a small studio by the river</h1><p>${STORY}</p></div>`,
    '#hero{height:220px;overflow:hidden}',
  ),
  make(
    'tiny-icons',
    'Three small icon links in a row.',
    {
      problems: [
        ['target-size', '#x'],
        ['target-size', '#y'],
        ['target-size', '#z'],
      ],
    },
    '<nav id="n"><a id="x" href="#a" aria-label="Search"></a><a id="y" href="#b" aria-label="Basket"></a><a id="z" href="#c" aria-label="Account"></a></nav>',
    '#n{display:flex}#n a{width:18px;height:18px;background:#363}',
  ),
  make(
    'dark-link',
    'Links keep the browser’s blue on a dark page.',
    { problems: [['color-contrast-dark', '#l']] },
    `<p>${STORY}</p><p><a id="l" href="#a">Visit us</a></p>`,
    `#l{color:#00e}${DARK}{body{background:#161616;color:#eee}}`,
  ),
];

/** From the first pilot (D-113): a box inside the page scrolls, not the page itself. */
export const PILOT_VIEW_CASES: ViewCase[] = [
  make(
    'article-scrolls',
    'The article scrolls sideways in its own box, so every line needs a slide across.',
    { problems: [['page-scrolls-sideways', '#a']] },
    `<div id="a"><div id="in"><h2>Our kiln</h2><p>${STORY}</p><p>${STORY}</p></div></div>`,
    '#a{overflow-y:auto}#in{width:420px}',
  ),
  good(
    'card-row',
    'A row of cards slides across. The next card peeks in, and each card fits.',
    `<div id="r" tabindex="0"><p>${STORY}</p><p>${STORY}</p><p>${STORY}</p></div>`,
    '#r{display:flex;gap:12px;overflow-x:auto}#r p{flex:0 0 240px;margin:0}',
  ),
  good(
    'table-of-words',
    'A wide table with long words in it scrolls in its own box, as tables may.',
    `<div id="b" tabindex="0"><table id="t"><tr><td>${STORY}</td><td>${STORY}</td></tr></table></div>`,
    '#b{overflow-x:auto}#t{width:900px}',
  ),
  good(
    'code-box',
    'Code scrolls in its own box.',
    '<pre id="c" tabindex="0">const price = mugs.filter((m) => m.glaze === "blue").map((m) => m.price);\nconst total = price.reduce((a, b) => a + b, 0) + delivery + wrapping + tax;</pre>',
    '#c{overflow-x:auto}',
  ),
  good(
    'article-fits',
    'The article has a scroll box too, but its words fit.',
    `<div id="a"><p>${STORY}</p></div>`,
    '#a{overflow-y:auto}',
  ),
];
