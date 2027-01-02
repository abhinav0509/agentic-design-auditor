// The keyboard check (FR-36, docs/plans/keyboard-check.md): Tab and Shift+Tab only, on a page of its own.
import { KEYBOARD_CASES, PILOT_KEYBOARD_CASES } from '@beacon/evals';
import { chromium, type Browser, type BrowserContext } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkKeyboard } from './keyboard.ts';
import { guardContext } from './url-safety.ts';

const URL_ = 'https://keys.test/';
let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
}, 60_000);
afterAll(async () => {
  await browser.close();
});

/** Checks one page. `sent` is every request the site got after the page itself. */
async function check(html: string) {
  const context: BrowserContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const sent: string[] = [];
  let wholeViews = 0;
  context.on('page', (p) => {
    const take = p.screenshot.bind(p);
    p.screenshot = (o) => {
      if (!o?.clip) wholeViews++;
      return take(o);
    };
  });
  await context.route('**/*', (route) => {
    const r = route.request();
    if (r.url() !== URL_ || r.method() !== 'GET') sent.push(`${r.method()} ${r.url()}`);
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
  });
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
  try {
    const result = await checkKeyboard(context, URL_);
    return { ...result, sent, wholeViews, open: context.pages().length };
  } finally {
    await context.close();
  }
}
const doc = (body: string) =>
  `<!doctype html><html lang="en"><head><title>t</title></head><body>${body}</body></html>`;
const named = (xs: { engine_rule: string; target: string }[]) =>
  xs.map((x) => [x.engine_rule, x.target]);

describe.concurrent('keyboard safety', { timeout: 60_000 }, () => {
  it.each([
    [
      'submits a form',
      '<form id="f" method="post" action="/buy"><input id="a" onfocus="f.submit()"></form>',
    ],
    [
      'posts in the background',
      "<input id=\"a\" onfocus=\"fetch('/save',{method:'POST',body:'x'})\">",
    ],
    ['sends a beacon', '<input id="a" onfocus="navigator.sendBeacon(\'/seen\',\'x\')">'],
    ['sends by loading a picture', '<input id="a" onfocus="new Image().src=\'/track?x=1\'">'],
    ['goes to another page', '<input id="a" onfocus="location.href=\'/away\'">'],
    ['opens a window', '<input id="a" onfocus="window.open(\'/popup\')">'],
    ['saves when focus leaves', '<input id="a" onblur="fetch(\'/save\',{method:\'PUT\'})">'],
  ])('FR-36: nothing reaches the site when a page %s on focus', async (_name, body) => {
    const r = await check(doc(`${body}<button id="b">Next</button>`));
    expect(r.sent).toEqual([]);
    expect(r.blocked).toBe(true);
    expect(r.open).toBe(0);
    expect(r.stops.map((s) => s.target)).toEqual(['#a', '#b']); // the walk goes on
  });

  it('FR-36: an empty window opened on focus is closed again', async () => {
    const r = await check(
      doc('<input id="a" onfocus="window.open()"><button id="b">Next</button>'),
    );
    expect(r.open).toBe(0);
    expect(r.blocked).toBe(true);
    expect(r.stops.map((s) => s.target)).toEqual(['#a', '#b']);
  });

  it('FR-36: never presses a button, follows a link or types', async () => {
    const r = await check(
      doc(
        `<a id="a" href="/away">Go</a><button id="b">Buy</button><input id="c"><p id="log"></p>
<script>for (const t of ['click','input','change','submit']) document.addEventListener(t,()=>fetch('/'+t),true);
document.addEventListener('keydown',e=>{if(e.key!=='Tab'&&e.key!=='Shift')fetch('/key')},true)</script>`,
      ),
    );
    expect(r.sent).toEqual([]);
    expect(r.blocked).toBe(false);
    expect(r.stops).toHaveLength(3);
  });

  it('FR-36: a page that replaces itself ends the walk, and the result says it is not complete', async () => {
    const r = await check(
      doc('<input id="a" onfocus="location.href=\'about:blank\'"><button>B</button>'),
    );
    expect(r.complete).toBe(false);
  });

  it.each([
    ['first', '#grab', '<button id="grab">Pay</button><button>Help</button><button>Home</button>'],
    ['last', '#grab', '<button>Help</button><button id="grab">Pay</button>'],
  ])(
    'FR-36: a control that pulls the focus back a moment later is a trap (%s)',
    async (_, target, buttons) => {
      const html = doc(
        `${buttons}<script>grab.onblur=()=>setTimeout(()=>{grab.focus()},30)</script>`,
      );
      const r = await check(html);
      expect(named(r.reported)).toContainEqual(['keyboard-trap', target]);
      expect(r.complete).toBe(false);
    },
  );

  it('FR-36: stops after 100 stops, says so, and blames no control it did not get to', async () => {
    const many = Array.from(
      { length: 130 },
      (_, i) => `<button id="b${String(i)}">x</button>`,
    ).join(' ');
    const r = await check(doc(`${many}<div role="button" id="late">Late</div>`));
    expect(r.stops).toHaveLength(100);
    expect(r.complete).toBe(false);
    expect(named(r.reported)).toEqual([]);
  });

  it('FR-36, D-124: a mark seen beside its control needs no picture of the whole view', async () => {
    const r = await check(doc('<button>A</button> <a href="#x">B</a> <input type="checkbox">'));
    expect(r.stops).toHaveLength(3);
    expect(named(r.reported)).toEqual([]);
    // The same few as a page with one control: none of them is for a control.
    expect(r.wholeViews).toBe((await check(doc('<button>A</button>'))).wholeViews);
  });

  it('FR-36, D-124: a mark drawn far from its control still counts, and none at all is still a problem', async () => {
    const far = doc(
      '<style>button{outline:0}#far{position:fixed;right:0;bottom:0;width:200px;height:90px}#a:focus~#far{background:#000}</style><button id="a">A</button><button id="b">B</button><div id="far"></div>',
    );
    expect(named((await check(far)).reported)).toEqual([['focus-not-visible', '#b']]);
  });

  // Many sites fade a part in as it comes into view. Judged too early, every control there has no mark.
  const fadesIn = (css: string) =>
    doc(
      `<style>section{opacity:0}${css}</style><button id="a">A</button><section><button id="b">B</button></section>
<script>b.addEventListener('focus',()=>setTimeout(()=>{let o=0;const s=document.querySelector('section');const t=setInterval(()=>{o+=.1;s.style.opacity=Math.min(1,o);if(o>=1)clearInterval(t)},30)},450),{once:true})</script>`,
    );
  it('FR-36, D-124: a control that fades into view is judged once it is there', async () => {
    const r = await check(fadesIn(''));
    expect({ problems: named(r.reported), check: named(r.undecided) }).toEqual({
      problems: [],
      check: [],
    });
  });
  it('FR-36, D-124: a control that fades into view with no mark is still a problem', async () => {
    const r = await check(fadesIn('#b{outline:0}'));
    expect(named(r.reported)).toEqual([['focus-not-visible', '#b']]);
  });

  it('FR-36, D-124: a control under an opening screen is judged once the screen has gone', async () => {
    // It lets clicks through, as many do, so nothing but the picture shows that it is there.
    const r = await check(
      doc(`<button id="a">A</button><button id="b">B</button><div id="intro" style="position:fixed;inset:0;background:#222;color:#fff;pointer-events:none">0</div>
<script>const t=setInterval(()=>{intro.textContent=Number(intro.textContent)+1},50);setTimeout(()=>{clearInterval(t);intro.remove()},3000)</script>`),
    );
    expect({ problems: named(r.reported), check: named(r.undecided) }).toEqual({
      problems: [],
      check: [],
    });
  });

  it('FR-36: gives the path as a picture and as words', async () => {
    const r = await check(doc('<a id="a" href="#x">Our mugs</a> <button id="b">Buy  now</button>'));
    expect(r.stops).toEqual([
      { target: '#a', kind: 'link', name: 'Our mugs' },
      { target: '#b', kind: 'button', name: 'Buy now' },
    ]);
    expect(
      Buffer.from(r.picture ?? [])
        .subarray(1, 4)
        .toString(),
    ).toBe('PNG');
    expect(r.complete).toBe(true);
  });
});

it('FR-36, D-124: a control repeated on the next page is pictured once, unless its mark changed', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const body = '<button id="a">Menu</button> <button id="b">Help</button>';
  const pages: Record<string, string> = {
    [URL_]: doc(body),
    [`${URL_}same`]: doc(body),
    [`${URL_}changed`]: doc(`<style>#b{outline:0}</style>${body}`),
  };
  let pictures = 0;
  context.on('page', (p) => {
    const take = p.screenshot.bind(p);
    p.screenshot = (o) => {
      if (o?.clip && !o.fullPage) pictures++;
      return take(o);
    };
  });
  await context.route('**/*', (r) =>
    r.fulfill({ contentType: 'text/html', body: pages[r.request().url()] ?? '' }),
  );
  await guardContext(context, () => Promise.resolve(['93.184.215.14']));
  try {
    await checkKeyboard(context, URL_);
    expect(pictures).toBe(4);
    const same = await checkKeyboard(context, `${URL_}same`);
    expect(pictures).toBe(4);
    expect(same.stops).toHaveLength(2);
    const changed = await checkKeyboard(context, `${URL_}changed`);
    expect(named(changed.reported)).toEqual([['focus-not-visible', '#b']]);
  } finally {
    await context.close();
  }
}, 60_000);

describe.concurrent('keyboard cases', { timeout: 60_000 }, () => {
  it.each([...KEYBOARD_CASES, ...PILOT_KEYBOARD_CASES].map((c) => [c.id, c] as const))(
    'FR-36: %s',
    async (_id, c) => {
      const r = await check(c.html);
      expect({ problems: named(r.reported), check: named(r.undecided) }).toEqual({
        problems: c.problems,
        check: c.check,
      });
      expect(r.sent).toEqual([]);
    },
  );
});
