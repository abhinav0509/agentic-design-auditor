// The keyboard cases (FR-36): small pages, each labelled by hand before the check was written.
// `problems` must be reported, and `check` left for a person. Nothing else may be said about a page.
export type KeyboardCase = {
  id: string;
  why: string;
  html: string;
  /** [rule, selector] */
  problems: [string, string][];
  check: [string, string][];
};

const page = (body: string, css = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shop</title><style>body{font:16px sans-serif}${css}</style></head><body>${body}</body></html>`;
const good = (id: string, why: string, body: string, css?: string): KeyboardCase => ({
  id,
  why,
  html: page(body, css),
  problems: [],
  check: [],
});
const bad = (
  id: string,
  why: string,
  problem: [string, string],
  body: string,
  css?: string,
): KeyboardCase => ({ ...good(id, why, body, css), problems: [problem] });
const unsure = (
  id: string,
  why: string,
  check: [string, string],
  body: string,
  css?: string,
): KeyboardCase => ({ ...good(id, why, body, css), check: [check] });

const NAV = '<nav><a id="home" href="#home">Home</a> <a id="shop" href="#shop">Shop</a></nav>';
const END = '<p><button id="end">Send</button></p>';

export const KEYBOARD_CASES: KeyboardCase[] = [
  good(
    'plain',
    'Links, fields and buttons with the browser’s own focus mark.',
    `${NAV}<p><label>Name <input id="n"></label> <select id="s" aria-label="Size"><option>S</select></p>${END}`,
  ),
  good(
    'skip-link',
    'The skip link is off screen until it gets focus.',
    `<a id="skip" href="#main">Skip</a>${NAV}<main id="main">${END}</main>`,
    '#skip{position:absolute;left:-999px}#skip:focus{left:8px}',
  ),
  good(
    'parent-mark',
    'The mark is drawn around the field’s box, not the field.',
    `${NAV}<p id="box"><input id="n" type="checkbox" aria-label="Gift"></p>`,
    '#n{outline:0}#box:focus-within{background:#ffd54a}',
  ),
  good(
    'hidden-checkbox',
    'The real checkbox is hidden, and its label shows the mark.',
    '<p><input id="n" type="checkbox"><label for="n">Gift wrap</label></p>',
    '#n{position:absolute;opacity:0}#n:focus+label{outline:3px solid #000}',
  ),
  good(
    'radio-group',
    'A group of radio buttons is one stop. Arrow keys do the rest.',
    `<p><label><input id="a" type="radio" name="r">S</label> <label><input id="b" type="radio" name="r">M</label></p>${END}`,
  ),
  good(
    'tabs',
    'Only the open tab is a stop. Arrow keys reach the others.',
    `<div role="tablist"><button id="t1" role="tab" aria-selected="true">One</button><button id="t2" role="tab" tabindex="-1" aria-selected="false">Two</button></div>${END}`,
  ),
  good(
    'date-field',
    'A date has several stops inside one field.',
    `<p><label>When <input id="d" type="datetime-local"></label></p>${END}`,
  ),
  good(
    'disabled',
    'A control that is switched off is not a stop.',
    `${NAV}<button id="off" disabled>Pay</button><div id="off2" role="button" aria-disabled="true">Pay later</div>${END}`,
  ),
  good(
    'hidden-menu',
    'A closed menu is hidden, so nobody expects to reach it.',
    `${NAV}<div hidden><button id="h">Hidden</button></div><div style="visibility:hidden"><div id="h2" role="button">Also hidden</div></div>${END}`,
  ),
  good(
    'card',
    'A click anywhere on the card does what its link does.',
    '<div id="card"><h2>Mug</h2><a id="mug" href="#mug">See the mug</a></div><script>card.addEventListener("click",()=>{})</script>',
  ),
  good(
    'page-listener',
    'The page listens for every click, as many tools do.',
    `${NAV}<div id="app"><p>Hello</p>${END}</div><script>document.addEventListener("click",()=>{});document.body.addEventListener("click",()=>{});app.addEventListener("click",()=>{})</script>`,
  ),
  good(
    'two-columns',
    'Focus goes down one column, then to the top of the next.',
    '<div id="cols"><div><p><a id="a" href="#a">A</a></p><p><a id="b" href="#b">B</a></p></div><div><p><a id="c" href="#c">C</a></p><p><a id="d" href="#d">D</a></p></div></div>',
    '#cols{display:grid;grid-template-columns:1fr 1fr}',
  ),
  good(
    'smooth-scroll',
    'The page glides to each stop, so the mark arrives late.',
    `<a id="top" href="#top">Top</a><div style="height:3000px"></div>${END}`,
    'html{scroll-behavior:smooth}',
  ),
  good(
    'duplicate-link',
    'The picture repeats the link next to it, and is hidden from everyone who tabs.',
    '<a id="pic" href="#mug" tabindex="-1" aria-hidden="true">Picture</a> <a id="mug" href="#mug">Mug</a>',
  ),
  good(
    'web-component',
    'The controls are inside a web component.',
    `<shop-menu id="host"></shop-menu>${END}<script>host.attachShadow({mode:"open"}).innerHTML="<button>One</button> <button>Two</button>"</script>`,
  ),

  bad(
    'stuck-field',
    'The field swallows the Tab key.',
    ['keyboard-trap', '#code'],
    `${NAV}<input id="code" aria-label="Code">${END}<script>code.onkeydown=e=>{if(e.key==="Tab")e.preventDefault()}</script>`,
  ),
  bad(
    'no-mark',
    'The page removes the focus mark from one button.',
    ['focus-not-visible', '#end'],
    `${NAV}${END}`,
    '#end{outline:0}',
  ),
  bad(
    'off-screen',
    'Focus goes to a link nobody can see.',
    ['focus-not-visible', '#lost'],
    `<a id="lost" href="#x">Old menu</a>${NAV}`,
    '#lost{position:absolute;left:-999px}',
  ),
  bad(
    'covered',
    'A bar covers the button when it gets focus.',
    ['focus-not-visible', '#end'],
    `${NAV}<div id="bar"></div><div id="under">${END}</div>`,
    '#bar{position:fixed;inset:40px 0 0;background:#eee;z-index:2}',
  ),
  bad(
    'fake-button',
    'It says it is a button, but Tab never stops on it.',
    ['control-not-reachable', '#buy'],
    `${NAV}<div id="buy" role="button">Buy</div>${END}`,
  ),
  bad(
    'fake-checkbox',
    'A drawn checkbox that only a mouse can tick.',
    ['control-not-reachable', '#gift'],
    `${NAV}<span id="gift" role="checkbox" aria-checked="false">Gift wrap</span>${END}`,
  ),

  unsure(
    'loop',
    'Focus goes round two buttons. An open dialog does this on purpose.',
    ['keyboard-loop', '#yes'],
    `${NAV}<div role="dialog" aria-label="Cookies"><button id="yes">Yes</button><button id="no">No</button></div>${END}<script>no.onkeydown=e=>{if(e.key==="Tab"&&!e.shiftKey){e.preventDefault();yes.focus()}};yes.onkeydown=e=>{if(e.key==="Tab"&&e.shiftKey){e.preventDefault();no.focus()}}</script>`,
  ),
  unsure(
    'code-editor',
    'A code editor uses Tab to indent. It may explain another way out.',
    ['keyboard-loop', '#code'],
    `${NAV}<textarea id="code" aria-label="Code"></textarea>${END}<script>code.onkeydown=e=>{if(e.key==="Tab")e.preventDefault()}</script>`,
  ),
  unsure(
    'caret-only',
    'The only sign of focus in the field is the blinking cursor.',
    ['focus-hard-to-see', '#n'],
    `${NAV}<input id="n" aria-label="Name">${END}`,
    '#n{outline:0;border:1px solid #555}',
  ),
  unsure(
    'subtle-mark',
    'The button gets very slightly darker.',
    ['focus-hard-to-see', '#end'],
    `${NAV}${END}`,
    '#end{outline:0;border:0;background:#dddddd}#end:focus{background:#d6d6d6}',
  ),
  unsure(
    'click-only',
    'It reacts to a click, but nothing says it is a control.',
    ['click-only', '#more'],
    `${NAV}<div id="more">Show more</div>${END}<script>more.addEventListener("click",()=>{})</script>`,
  ),
  unsure(
    'skipped-button',
    'Someone took a real button out of the Tab order.',
    ['control-skipped', '#x'],
    `${NAV}<button id="x" tabindex="-1">Clear</button>${END}`,
  ),
  unsure(
    'own-order',
    'The page sets its own order with tabindex.',
    ['focus-order', '#b'],
    '<p><button id="a" tabindex="2">First</button></p><p><button id="b" tabindex="1">Second</button></p>',
  ),
  unsure(
    'jumps-back',
    'The last stop is drawn above the others.',
    ['focus-order', '#last'],
    '<div id="page"><p><a id="a" href="#a">A</a></p><p><a id="b" href="#b">B</a></p><p id="up"><a id="last" href="#c">Last</a></p></div>',
    '#page{display:flex;flex-direction:column}#up{order:-1}',
  ),
];
