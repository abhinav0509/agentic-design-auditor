// The URL-only report as one static, accessible HTML page (FR-17, FR-29, D-044). No script runs on
// it. Page content (snippets, URLs, axe help text) is untrusted and only ever appears as text.
import type { ColourChange, Report } from './build.ts';
import type { ChangeKind, Changes } from './changes.ts';
import { FONTS, MARK, TOKENS } from './theme.ts';

export type RenderOptions = {
  siteUrl: string;
  scannedAt: string;
  expiresAt: string;
  /** Where the page loads a crop from; the route checks the crop belongs to the link's run. */
  cropUrl: (ref: string) => string;
  /** The reviewer page (D-055): forms post to `${actionBase}/approve/<id>` and so on. */
  review?: { actionBase: string; notice?: string };
  /** Who prepared the report for the reader, shown at the top (D-076). */
  sender?: string;
};

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const day = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(iso));

const plural = (n: number, one: string, many = `${one}s`) => `${String(n)} ${n === 1 ? one : many}`;

/** The site as a reader names it: its host, and its folder when it lives under one (D-072). */
const host = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname.replace(/\/[^/]*$/, '')}`;
  } catch {
    return url;
  }
};

/** A page as a reader names it: "Home page" for the site's own address, else its path. */
const pagePath = (url: string, siteUrl: string) => {
  try {
    const path = new URL(url).pathname.slice(new URL(siteUrl).pathname.length);
    return path === '' || path === 'index.html' ? 'Home page' : path;
  } catch {
    return url;
  }
};

/** A link only for http(s) addresses; anything else is shown as text. */
const pageLink = (url: string) => linked(url, url);
const linked = (url: string, words: string) =>
  /^https?:\/\//i.test(url) ? `<a href="${esc(url)}">${esc(words)}</a>` : esc(words);

const IMPACT_LABEL: Record<string, string> = {
  critical: 'Critical',
  serious: 'Serious',
  moderate: 'Moderate',
  minor: 'Minor',
};

// The condition report (D-088): warm paper, and every finding a white sheet at a numbered
// yellow stop. Paper, sheet, ink and Tenji yellow are the only values.
const CSS = `
${TOKENS}
*{box-sizing:border-box}
html{background:var(--wall)}
body{margin:0;background:var(--wall);color:var(--on-wall);font:17px/1.6 "Atkinson Hyperlegible Next",system-ui,sans-serif;font-variant-numeric:tabular-nums}
::selection{background:var(--yellow);color:var(--ink)}
a{color:inherit;text-decoration-color:var(--yellow);text-decoration-thickness:2px;text-underline-offset:3px}
.card a{color:var(--ink)}
:focus-visible{outline:3px solid var(--ink);outline-offset:3px;border-radius:2px}
.wrap{max-width:880px;margin:0 auto;padding:0 24px}
header.top{border-bottom:1px solid var(--wall-line)}
header.top .wrap{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}
header.top p{margin:0;padding:18px 0;display:flex;align-items:center;gap:10px;font-weight:700;letter-spacing:.01em}
header.top p.sender{font-weight:400;color:var(--on-wall-2)}
header.top svg{flex:none}
main.wrap{padding-top:64px;padding-bottom:32px}
h1,h2{font-family:var(--headline);font-weight:600;letter-spacing:-.01em}
h1{font-size:clamp(2.2rem,5.4vw,3.5rem);line-height:1.04;margin:0 0 16px;text-wrap:balance;overflow-wrap:anywhere;color:var(--ink)}
h2{font-size:1.8rem;line-height:1.15;margin:72px 0 10px;color:var(--ink)}
h3{font-size:1.25rem;line-height:1.3;font-weight:700;margin:0;text-wrap:balance}
main>section>h3{color:var(--ink);font-size:1.1rem;margin:28px 0 6px}
.meta,.note,.small{color:var(--on-wall-2)}
.card .small,.card .note{color:var(--ink-2)}
.note{max-width:62ch}
.meta{margin:0}
html{scroll-behavior:smooth}
.lede{font-size:1.2rem;line-height:1.55;max-width:58ch;color:var(--on-wall);margin:20px 0 0}
.route{list-style:none;margin:36px 0 0;padding:0;border-top:1px solid var(--wall-line)}
.route a{display:grid;grid-template-columns:44px 1fr auto;gap:16px;align-items:center;padding:14px 12px 14px 0;border-bottom:1px solid var(--wall-line);color:var(--on-wall);text-decoration:none;transition:background-color 160ms var(--out),padding 160ms var(--out)}
.route a:hover{background:#ebe7dc;padding-left:8px}
.route .stop{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:1.1rem;background:var(--yellow);color:var(--ink)}
.route .found .stop{background:transparent;color:var(--ink);box-shadow:inset 0 0 0 2px var(--yellow)}
.route .what{font-weight:700;font-size:1.05rem}
.route .page{display:block;font-weight:400;font-size:.9rem;color:var(--on-wall-2)}
.route .state{font-size:.85rem;font-weight:700;color:var(--on-wall-2);white-space:nowrap}
.route .ready .state{color:var(--ink)}
.route .ready .state::before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--yellow);margin-right:7px;vertical-align:1px}
.issues{list-style:none;margin:20px 0 0;padding:0;display:grid;gap:20px;counter-reset:stop}
.card{position:relative;background:var(--label);color:var(--ink);border-radius:4px;padding:28px 32px 28px 96px;box-shadow:0 0 0 1px var(--line),0 12px 28px -22px rgba(27,26,23,.35);counter-increment:stop;scroll-margin-top:24px}
.issues>.card[data-stop]::before{content:attr(data-stop) / ""}
.issues>.card.same::before{content:none}
.card:has(h3:target){animation:arrive 1100ms var(--out)}
@keyframes arrive{from{box-shadow:0 0 0 6px var(--yellow),0 12px 28px -22px rgba(27,26,23,.35)}to{box-shadow:0 0 0 1px var(--line),0 12px 28px -22px rgba(27,26,23,.35)}}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}.card:has(h3:target){animation:none;outline:3px solid var(--ink);outline-offset:4px}.route a{transition:none}}
.issues>.card::before{content:counter(stop) / "";position:absolute;left:28px;top:24px;width:48px;height:48px;border-radius:50%;background:var(--yellow);color:var(--ink);display:grid;place-items:center;font-weight:800;font-size:1.3rem}
.card>p{max-width:64ch}
.card img{display:block;max-width:100%;height:auto;margin:14px 0;border:1px solid var(--line);border-radius:2px}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0;padding:0;list-style:none}
.chip{display:inline-flex;align-items:center;gap:7px;font-size:.85rem;font-weight:700;padding:3px 11px;border-radius:99px;border:1.5px solid var(--ink-2);color:var(--ink)}
.chip::before{content:"";width:8px;height:8px;border-radius:50%;border:2px solid currentColor;flex:none}
.chip.critical,.chip.serious{border-color:var(--crit);color:var(--crit)}
.chip.critical::before,.chip.serious::before{background:currentColor}
.chip.moderate::before{border-radius:1px}
.announced{border-collapse:collapse;margin:18px 0;width:100%;background:var(--tint);border:1px solid #e6d7a8;border-radius:4px}
.announced caption{text-align:left;font-size:.9rem;font-weight:700;color:var(--ink-2);padding:0 0 6px}
.announced th,.announced td{padding:10px 14px;text-align:left;vertical-align:top;border-top:1px solid #e6d7a8}
.announced th{width:7.5rem;font-weight:700;color:var(--ink-2)}
.announced td code{font:inherit;font-size:1.05rem}
code{font:.9em/1.5 "Atkinson Hyperlegible Mono",ui-monospace,monospace}
code.snippet{display:block;white-space:pre-wrap;overflow-wrap:anywhere;font-size:.85rem;background:#f1eee5;border:1px solid var(--line);border-radius:3px;padding:10px 12px;margin-top:6px}
pre.diff{overflow-x:auto;background:#f1eee5;border:1px solid var(--line);border-radius:3px;padding:10px 12px;font-size:.85rem}
pre.diff code{font-size:inherit}
.suggestion{margin:14px 0 0;padding:12px 14px;border-radius:3px;background:var(--tint);border:1px solid #e6d7a8}
.suggestion-label{font-weight:700}
q{font-style:normal}
details{margin-top:14px}
summary{cursor:pointer;font-weight:700;color:var(--ink)}
summary::marker{color:var(--ink-2)}
.where{margin:16px 0 0}.where img{display:block;max-width:100%;height:auto;border:1px solid var(--line);border-radius:2px}.where figcaption{font-size:.85rem;color:var(--ink-2);margin-top:6px}
.shots img{margin:0;width:100%}.shots{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:0 16px}
.elements{margin:12px 0 0;padding-left:20px;display:grid;gap:18px}
.elements img{display:block;max-width:100%;height:auto;margin:8px 0;border:1px solid var(--line)}
.card h3{overflow-wrap:anywhere}
.left{margin:8px 0 0;padding-left:20px;display:grid;gap:10px;max-width:64ch;overflow-wrap:anywhere}
.pairs{list-style:none;margin:14px 0 0;padding:0;display:grid;gap:10px}.pairs li{display:flex;gap:14px;align-items:center}
.swatch{flex:none;width:56px;height:44px;border:1px solid var(--line);border-radius:3px;display:grid;place-items:center}.swatch span{width:28px;height:6px}
.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
.actions form,.export{margin:0}
.export{margin:16px 0 8px}
.button{font:inherit;font-weight:700;border-radius:99px;padding:9px 20px;cursor:pointer;border:2px solid var(--ink);transition:transform 160ms var(--out)}
.button:active{transform:scale(.97)}
.button.primary{background:var(--ink);color:var(--label)}
.button.secondary{background:transparent;color:var(--ink)}
.export .button.secondary{color:var(--ink);border-color:var(--ink)}
.export .button.primary{background:var(--yellow);border-color:var(--yellow);color:var(--ink)}
.export .small{color:var(--on-wall-2)}
.edit{margin-top:16px}
.edit fieldset{border:1px solid var(--line);border-radius:4px;padding:12px 16px;margin:0 0 12px}
.edit legend{font-weight:700;padding:0 4px}
.edit input:not([type=radio]){display:block;font:inherit;color:var(--ink);background:#fff;width:100%;max-width:32rem;padding:8px 12px;margin:4px 0 12px;border:1.5px solid var(--ink-2);border-radius:3px}
.edit input[type=radio]{margin:6px 8px 6px 0;accent-color:var(--ink)}
.notice{padding:12px 16px;border-radius:4px;background:var(--label);color:var(--ink);border:2px solid var(--yellow);font-weight:700}
.reviewer-note{margin:0 0 16px;font-size:.9rem;color:var(--on-wall-2)}
ul.ask{list-style:none;margin:20px 0 0;padding:0;display:grid;gap:20px}ul.ask>.card{padding:28px 32px}
ol.outline{list-style:none;margin:14px 0 0;padding:0}ol.outline li{margin:8px 0;overflow-wrap:anywhere}
ol.outline .l2{margin-left:1.25em}ol.outline .l3{margin-left:2.5em}ol.outline .l4{margin-left:3.75em}ol.outline .l5{margin-left:5em}ol.outline .l6{margin-left:6.25em}
ul.plain{padding-left:20px;color:var(--on-wall-2)}
ul.plain li{margin:4px 0}
.changes{display:grid;gap:24px;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))}.changes h3{margin:0 0 8px}.changes ul{list-style:none;padding:0;margin:0}.changes .page{display:block}
.do{background:var(--tint);border:1px solid #e6d7a8;border-radius:4px;padding:14px 16px;margin:16px 0}.do p{margin:0}.do .snippet{white-space:pre-wrap;margin-top:10px}
/* The first example (FR-49): a photograph on the sheet, and what changes for the person. */
.specimen{margin:32px 0 0;display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);background:var(--label);border-radius:4px;box-shadow:0 0 0 1px var(--line),0 12px 28px -22px rgba(27,26,23,.35);overflow:hidden}
.specimen .plate{display:grid;gap:12px;align-content:center;justify-items:center;background:#e9e4d8;padding:20px;min-width:0}
.specimen img{display:block;max-width:100%;max-height:300px;width:auto;height:auto;border-radius:2px;box-shadow:0 0 0 1px rgba(27,26,23,.18)}
.specimen figcaption{padding:26px 28px;display:flex;flex-direction:column;justify-content:center;gap:16px;min-width:0}
.specimen figcaption p{margin:0}
.specimen .name{display:flex;gap:12px;align-items:center;font-weight:700}
.specimen .stop{flex:none;width:36px;height:36px;border-radius:50%;display:grid;place-items:center;font-weight:800;background:var(--yellow);color:var(--ink)}
.specimen dl{margin:0}.specimen dt{font-size:.9rem;color:var(--ink-2)}.specimen dd{margin:0 0 14px;font-size:1.15rem;line-height:1.4;overflow-wrap:anywhere}
.specimen dd.after{margin:0;font-size:1.45rem;line-height:1.25;font-weight:800;letter-spacing:-.01em}
/* A fix sits beside its picture, so a dozen can be read down the page. */
.passed::before{content:"✓ " / "";font-weight:800;color:var(--ink)}.failed{font-weight:700}
.card .passed,.card .failed{margin:4px 0 0}
@media (min-width:641px){.card.beside{display:grid;grid-template-columns:220px minmax(0,1fr);gap:0 28px;align-items:start}.card.beside>div:only-child{grid-column:1/-1}.card.beside .where{margin:4px 0 0}.card.beside .where img{margin:0;max-height:260px;width:auto}.card.beside .announced{margin:14px 0 0}.card.beside .announced th{width:5.5rem}}
.issues>.card.same{margin-top:-20px;border-top:1px solid var(--line);border-radius:0}
footer{border-top:1px solid var(--wall-line);padding:24px 0 48px;color:var(--on-wall-2);font-size:.9rem}
.choice .edit{margin:10px 0 18px}
details.tree{margin-top:4px}details.tree summary{font-size:.85rem;font-weight:400;color:var(--ink-2)}
.issues>.rest{margin-top:-20px;min-width:0}.rest>details{margin:0}.rest .issues{margin:0}.rest .issues>.card:first-child{margin-top:0}
.rest>details>summary{padding:16px 18px;background:var(--label);color:var(--ink);box-shadow:0 0 0 1px var(--line)}
/* Only where the browser can show folded content without its button; elsewhere the button stays. */
@supports selector(::details-content){@media print,(min-width:641px){.rest>details>summary{display:none}.rest>details::details-content{content-visibility:visible;block-size:auto}}}
@media (max-width:640px){.specimen{grid-template-columns:minmax(0,1fr);margin-top:24px}.specimen .plate{padding:14px}.specimen img{max-height:220px}.specimen figcaption{padding:20px 18px 22px}.card{padding:20px 18px 22px}.issues>.card::before{position:static;width:36px;height:36px;font-size:1.05rem;margin-bottom:10px}main.wrap{padding-top:40px}.route a{grid-template-columns:36px 1fr;gap:12px}.route .stop{width:34px;height:34px}.route .state{grid-column:2}.lede{font-size:1.1rem}}
@page{margin:16mm 14mm}
@media print{.card.beside details{display:none}html,body{font-size:15px;background:#fff;color:#000}h1,h2,main>section>h3{color:#000}.meta,.note,.small,ul.plain,footer,.lede,.route a,.route .page,.route .state,header.top p.sender{color:#333}
header.top,.route,.route a,footer{border-color:#999}.route .stop{border:1px solid #000}.card,.specimen{box-shadow:none;border:1px solid #999}.card.beside,.specimen,figure,table,.do,.pairs li,.route li{break-inside:avoid}h2,h3,.note,.chips{break-after:avoid}main.wrap{padding-top:24px}h2{margin-top:36px}.wrap{max-width:none;padding:0}details>*:not(summary){display:block}}
`;

/** The first screenshot of a kind of issue, shown open so a reader sees where it is (D-074). */
function where(
  instances: Report['groups'][number]['instances'],
  cropUrl: (ref: string) => string,
): string {
  const first = instances.find((e) => e.crop);
  return first?.crop
    ? `<figure class="where"><img src="${esc(cropUrl(first.crop))}" alt="Screenshot of the page, with the flagged element outlined in yellow" loading="lazy"><figcaption>On ${pageLink(first.pageUrl)}, outlined in yellow.${first.view ? ` ${esc(first.view)}.` : ''}</figcaption></figure>`
    : '';
}

/** A fix for the code, as the route names it (D-079). A rejected or replaced fix is no fix. */
const FIX_STATE: Record<string, string> = {
  pending: 'Waiting for you',
  approved: 'Approved',
  applied: 'In a pull request',
  merged: 'Merged',
};

const MAX_PAIRS = 6;

/** The shade to use instead (FR-44). */
function shadeOf(shade: Report['groups'][number]['shades'][number] | undefined): string {
  if (!shade) return '';
  const { use, shared, background } = shade;
  if (background !== undefined)
    return `<br>Keep the text, and make the background <code>${esc(background)}</code>.`;
  if (use === null) return '<br>No shade of this colour works here. Change the background.';
  return `<br>Use <code>${esc(use)}</code>.${shared ? '' : ' No one shade works on every background it sits on.'}`;
}

const CHANGE: Record<ChangeKind, string> = {
  gone: 'No longer found',
  fewer: 'Fewer than before',
  new: 'New since then',
  more: 'More than before',
  same: 'Still there',
};
/** What a later scan found next to the one before it (FR-48). It never says why a problem went. */
function changesSection({ since, pages, sameChecks, problems }: Changes): string {
  const kinds = [...new Set(problems.map((p) => p.kind))];
  const count = (p: Changes['problems'][number]) =>
    p.kind === 'same'
      ? plural(p.now, 'element')
      : p.kind === 'gone' || p.kind === 'new'
        ? plural(Math.max(p.before, p.now), 'element')
        : `${String(p.before)} before, ${String(p.now)} now`;
  return `<section aria-labelledby="changes">
<h2 id="changes">Since the last scan on ${day(since)}</h2>
<p>${plural(pages, 'page')} ${pages === 1 ? 'was' : 'were'} opened both times. This compares only ${pages === 1 ? 'that page' : 'those pages'}.${sameChecks || !kinds.includes('new') ? '' : ' Tenji has changed since the last scan, so something new here may only be new to Tenji.'}</p>
${
  problems.length
    ? `<div class="card changes">${kinds
        .map(
          (k) =>
            `<div><h3>${CHANGE[k]}</h3><ul class="plain">${problems
              .filter((p) => p.kind === k)
              .map((p) => `<li>${esc(p.title)}<span class="page">${count(p)}</span></li>`)
              .join('')}</ul></div>`,
        )
        .join('')}</div>`
    : '<p>The checks found no problems on them, then or now.</p>'
}
</section>`;
}

/** What to change (FR-44): worked out, so it never says it was tested. */
function todoOf(todo: Report['groups'][number]['todo']): string {
  if (!todo) return '';
  return `<div class="do"><p><strong>What to do:</strong> ${esc(todo.action)}</p>
${todo.steps.length ? `<ul class="plain">${todo.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
${todo.code ? `<code class="snippet">${esc(todo.code)}</code>` : ''}</div>`;
}

/** The pairs of colours behind weak contrast (D-085), drawn as swatches and named in words. */
function colorPairs(
  pairs: Report['groups'][number]['colors'],
  shades: Report['groups'][number]['shades'],
): string {
  if (!pairs.length) return '';
  const rest = pairs.length - MAX_PAIRS;
  const list = (some: typeof pairs, from: number, label: string) =>
    `<ul class="pairs" aria-label="${label}">${some
      .map(
        (p, i) =>
          `<li><span class="swatch" aria-hidden="true" style="background:${esc(p.background)}"><span style="background:${esc(p.text)}"></span></span><span><code>${esc(p.text)}</code> on <code>${esc(p.background)}</code><br>${plural(p.count, 'element')}, at ${String(p.ratio)} to 1. It needs ${String(p.needed)} to 1.${shadeOf(shades[from + i])}</span></li>`,
      )
      .join('')}</ul>`;
  return `${list(pairs.slice(0, MAX_PAIRS), 0, 'The colours')}${
    rest > 0
      ? `<details><summary>And ${plural(rest, 'other pair')} of colours</summary>${list(pairs.slice(MAX_PAIRS), MAX_PAIRS, 'The other colours')}</details>`
      : ''
  }`;
}

function group(
  g: Report['groups'][number],
  i: number,
  cropUrl: (ref: string) => string,
  fix: { href: string; made: number; total: number; at?: number } | null,
  unwritten: boolean,
  left: Report['left'],
): string {
  const refs =
    g.kind === 'best-practice'
      ? '<li class="chip">Best practice, not a WCAG requirement</li>'
      : g.refs.map((r) => `<li class="chip">${esc(r)}</li>`).join('');
  const different = g.elements.length;
  const elements = g.elements
    .map(
      (e) => `<li>
<p class="small">On ${e.pages.map(pageLink).join(', ')}, element <code>${esc(e.selector)}</code>${e.view ? `. ${esc(e.view)}` : ''}</p>
${e.crop ? `<img src="${esc(cropUrl(e.crop))}" alt="Screenshot of the page, with the flagged element outlined in yellow" loading="lazy">` : ''}
<code class="snippet">${esc(e.html)}</code>
</li>`,
    )
    .join('\n');
  // An issue with a fix above points to it, so the reader meets each screenshot once (D-076).
  const shown = fix?.at
    ? `<p class="small">The fix at stop ${String(fix.at)} solves this too. <a href="${fix.href}">See that fix<span class="visually-hidden"> for: ${esc(g.title)}</span></a>.</p>`
    : fix
      ? `<p class="small">${fix.made < fix.total ? `${String(fix.made)} of ${String(fix.total)} fixes are ready.` : 'Tenji has a fix ready for this.'} <a href="${fix.href}">See it at stop ${String(i + 1)}<span class="visually-hidden">: ${esc(g.title)}</span></a>.</p>`
      : where(g.instances, cropUrl);
  return `<li class="card" data-stop="${String(i + 1)}">
<h3 id="g${String(i)}">${esc(g.title)}</h3>
<ul class="chips" aria-label="Severity and references">
<li class="chip ${esc(g.impact)}">${esc(IMPACT_LABEL[g.impact] ?? g.impact)}</li>${refs}
</ul>
${g.why ? `<p>${esc(g.why)}</p>` : ''}
${todoOf(g.todo)}
<p class="small">${plural(g.count, 'element')} flagged${different < g.count ? `, ${String(different)} of them different. The rest repeat on other pages, so one change may fix several` : ''}.${
    g.fixable && !fix && !unwritten && !left.length
      ? ' With access to the site’s code, Tenji can propose a tested fix.'
      : ''
  }</p>
${colorPairs(g.colors, g.shades)}
${shown}
${
  left.length
    ? `<p>${left.length === 1 ? 'This one needs' : 'These need'} a person:</p>
${left.length > 3 ? `<details><summary>Show the ${String(left.length)} elements and why<span class="visually-hidden"> for ${esc(g.title)}</span></summary>` : ''}
<ul class="left">${left.map((l) => `<li>On ${pageLink(l.pageUrl)}, element <code>${esc(l.selector)}</code><br>${esc(l.why)}</li>`).join('')}</ul>${left.length > 3 ? '</details>' : ''}`
    : ''
}
<details>
<summary>Show ${different === 1 ? 'the element' : `the ${String(different)}${different < g.count ? ' different' : ''} elements`}<span class="visually-hidden"> for ${esc(g.title)}</span></summary>
<ol class="elements">
${elements}
</ol>
</details>
</li>`;
}

const ROLE_WORDS: Record<string, string> = {
  img: 'image',
  textbox: 'edit text',
  combobox: 'pop-up button',
  checkbox: 'checkbox',
  radio: 'radio button',
  button: 'button',
  link: 'link',
  heading: 'heading',
};

/**
 * The accessibility tree (`- img "Potter at the wheel"`) as a screen reader says it: “Potter at the
 * wheel”, image (D-076). Anything it does not recognise is shown as it is.
 */
export function spoken(tree: string): string {
  const said = tree
    .split('\n')
    .map((line) => /^\s*- (\w+)(?: "(.*)")?:?\s*$/.exec(line))
    .filter((m) => m !== null)
    .map(([, role = '', name]) => {
      const word = ROLE_WORDS[role] ?? role;
      return name
        ? `“${name}”, ${word}`
        : `${word.charAt(0).toUpperCase()}${word.slice(1)}, with no name`;
    });
  return said.length ? said.join('; ') : tree;
}

/** What a screen reader says once the fix is in; decoration is skipped, which is not an empty name. */
const spokenAfter = (a: { before: string; after: string }) =>
  a.after.trim() === '' && /^\s*- img\b/.test(a.before)
    ? 'Skipped, as decoration'
    : spoken(a.after);

const announcedTable = (a: {
  before: string;
  after: string;
}) => `<table class="announced"><caption>What a screen reader announces</caption>
<tr><th scope="row">Before</th><td>${esc(spoken(a.before))}</td></tr>
<tr><th scope="row">After</th><td>${esc(spokenAfter(a))}</td></tr>
</table>`;
const treeOf = (a: { before: string; after: string }) =>
  `<code class="snippet">${esc(a.before)}</code><code class="snippet">${esc(a.after)}</code>`;

/** The text before and after a colour change, with both colour codes and contrasts (FR-18). */
function colourPictures(
  c: ColourChange,
  afterCrop: string | null,
  cropUrl: (ref: string) => string,
): string {
  const on = `on <code>${esc(c.before.background)}</code>`;
  const shot = (ref: string | null, alt: string, caption: string) =>
    `<figure class="where">${ref ? `<img src="${esc(cropUrl(ref))}" alt="${alt}" loading="lazy">` : ''}<figcaption>${caption}</figcaption></figure>`;
  return `<div class="shots">${shot(c.beforeCrop, 'Part of the page with the text as it is now', `Before: <code>${esc(c.before.text)}</code> ${on}, ${String(c.before.ratio)} to 1`)}${shot(afterCrop, 'The same part of the page with the new text colour', `After: <code>${esc(c.after)}</code> ${on}, ${String(c.ratio)} to 1`)}</div>`;
}

/**
 * The fixes Beacon would make, from the URL alone (FR-29, D-056): each made and checked on a copy of
 * the live page. Applying them needs the site's code, which is the next step, not this report.
 */
function previewsSection(
  previews: Report['previews'],
  siteUrl: string,
  cropUrl: (ref: string) => string,
  stopOf: (rule: string) => number,
): string {
  const cards = previews.map(
    (
      p,
      i,
      all,
    ) => `<li class="card${p.colour ? '' : ' beside'}${i > 0 && all[i - 1]?.rule !== undefined && stopOf(all[i - 1]?.rule ?? '') === stopOf(p.rule) ? ' same' : ''}" data-stop="${stopOf(p.rule) > 0 ? String(stopOf(p.rule)) : '•'}">
${p.colour ? colourPictures(p.colour, p.crop, cropUrl) : p.crop ? `<figure class="where"><img src="${esc(cropUrl(p.crop))}" alt="Screenshot of the page, with the element this fix changes outlined in yellow" loading="lazy"></figure>` : ''}
<div>
<h3 id="p${String(i)}">${esc(p.title)}</h3>
<p class="small${p.verified ? ' passed' : ' failed'}">${p.verified ? 'Checked on a copy of the live page' : 'Did not pass the check'}: ${linked(p.pageUrl, pagePath(p.pageUrl, siteUrl))}</p>
<p>${esc(p.rationale)}</p>
${p.announced ? announcedTable(p.announced) : ''}
<details>
<summary>Show the code<span class="visually-hidden"> for ${esc(p.title)}</span></summary>
<p class="small">${p.colour ? 'The style sheet now:' : 'The element now:'}</p>
<code class="snippet">${esc(p.before)}</code>
<p class="small">With the fix:</p>
<code class="snippet">${esc(p.after)}</code>
${p.announced ? `<p class="small">The accessibility tree, before and after:</p>\n${treeOf(p.announced)}` : ''}
</details>
</div>
</li>`,
  );
  // On a phone, the rest of a kind folds after its first fix (FR-51). Wide screens and paper show all.
  const items: string[] = [];
  for (let from = 0; from < cards.length;) {
    const stop = stopOf(previews[from]?.rule ?? '');
    let to = from + 1;
    while (to < cards.length && stopOf(previews[to]?.rule ?? '') === stop) to++;
    const [first = '', ...rest] = cards.slice(from, to);
    items.push(first);
    if (rest.length > 1)
      items.push(`<li class="rest"><details>
<summary>Show ${String(rest.length)} more fixes of this kind<span class="visually-hidden">, like: ${esc(previews[from]?.title ?? '')}</span></summary>
<ol class="issues">
${rest.join('\n')}
</ol>
</details></li>`);
    else items.push(...rest);
    from = to;
  }
  return `<section aria-labelledby="previews">
<h2 id="previews">Fixes Tenji would make</h2>
<p class="note">Tenji made each fix on a copy of this page and checked it: the issue should be gone and nothing new may appear. Applying them to the site needs access to the site’s code. Tenji then turns them into reviewed changes for your developers.</p>
<ol class="issues">
${items.join('\n')}
</ol>
</section>`;
}

/**
 * Questions the agent could not settle on its own (addendum 1.3, D-064). On the reviewer page each
 * has a plain form: pick an option or type an answer; Beacon then tries the fix again with it.
 */
function questionsSection(
  questions: Report['questions'],
  review?: RenderOptions['review'],
): string {
  const form = (q: Report['questions'][number]) =>
    `<form method="post" action="${esc(`${review?.actionBase ?? ''}/answer/${q.id}`)}" class="edit">
<fieldset>
<legend>${esc(q.question.text)}</legend>
${q.question.options
  .map(
    (o, i) =>
      `<div><input type="radio" id="answer-${esc(q.id)}-${String(i)}" name="choice" value="${esc(o)}"><label for="answer-${esc(q.id)}-${String(i)}">${esc(o)}</label></div>`,
  )
  .join('\n')}
<label for="answer-${esc(q.id)}">${q.question.options.length ? 'Or answer in your own words' : 'Your answer'}</label>
<input id="answer-${esc(q.id)}" name="answer" maxlength="500">
</fieldset>
<button type="submit" class="button secondary">Send answer<span class="visually-hidden">: ${esc(q.title)}</span></button>
</form>`;
  const items = questions
    .map(
      (q) => `<li class="card" data-stop="?">
<h3>${esc(q.title)}</h3>
<ul class="chips" aria-label="Status"><li class="chip">Waiting for an answer</li></ul>
<p class="small">On ${pageLink(q.pageUrl)}, in <code>${esc(q.file)}</code>.</p>
<p>${esc(q.rationale)}</p>
${review ? form(q) : `<p><strong>${esc(q.question.text)}</strong></p>`}
</li>`,
    )
    .join('\n');
  return `<section aria-labelledby="questions">
<h2 id="questions">Questions from Tenji</h2>
<p class="note">Tenji asks instead of guessing. With an answer it tries the fix again, and the new fix still waits for approval.</p>
<ol class="issues">
${items}
</ol>
</section>`;
}

/** The fixes Beacon proposes (FR-10, D-054): what changes for a screen reader, the diff, the status. */
function fixesSection(
  fixes: Report['fixes'],
  cropUrl: (ref: string) => string,
  stopOf: (rule: string) => number,
  review?: RenderOptions['review'],
): string {
  // Reviewer controls (D-055): plain forms, no script. Only the reviewer page passes `review`.
  const act = (path: string, label: string, title: string, kind: 'primary' | 'secondary') =>
    `<form method="post" action="${esc(`${review?.actionBase ?? ''}/${path}`)}"><button type="submit" class="button ${kind}">${label}<span class="visually-hidden">: ${esc(title)}</span></button></form>`;
  // FR-24 (D-061): change the value and approve; the server re-runs the guard, verifier and risk.
  const editForm = (id: string, e: { name: string; value: string }, title: string) =>
    `<form method="post" action="${esc(`${review?.actionBase ?? ''}/edit/${id}`)}" class="edit">
<label for="edit-${esc(id)}">New <code>${esc(e.name)}</code> value</label>
<input id="edit-${esc(id)}" name="value" value="${esc(e.value)}" maxlength="1000" required>
<button type="submit" class="button secondary">Save and approve<span class="visually-hidden">: ${esc(title)}</span></button>
</form>`;
  // FR-11: the reason goes into the permanent log of decisions, so the box says so (D-111).
  const rejectForm = (id: string, title: string) =>
    `<form method="post" action="${esc(`${review?.actionBase ?? ''}/reject/${id}`)}" class="edit">
<label for="why-${esc(id)}">Why reject this fix? (optional)</label>
<input id="why-${esc(id)}" name="reason" maxlength="500" autocomplete="off" aria-describedby="why-hint-${esc(id)}">
<p class="small" id="why-hint-${esc(id)}">This goes in the log of decisions, which cannot be deleted. Leave out names and private details.</p>
<button type="submit" class="button secondary">Reject<span class="visually-hidden">: ${esc(title)}</span></button>
</form>`;
  // FR-18: a reviewer may type another colour; it goes through the same checks before it is approved.
  const colourForm = (id: string, value: string, title: string) =>
    `<form method="post" action="${esc(`${review?.actionBase ?? ''}/edit/${id}`)}" class="edit">
<label for="edit-${esc(id)}">Or type another colour</label>
<input id="edit-${esc(id)}" name="value" value="${esc(value)}" pattern="#[0-9a-fA-F]{6}" maxlength="7" autocomplete="off" spellcheck="false" aria-describedby="hint-${esc(id)}" required>
<p class="small" id="hint-${esc(id)}">A code such as #a05d33. Tenji checks it the same way before approving it.</p>
<button type="submit" class="button secondary">Check and use my colour<span class="visually-hidden">: ${esc(title)}</span></button>
</form>`;
  const items = fixes
    .map((f, i, all) => {
      const same = i > 0 && stopOf(all[i - 1]?.rule ?? '') === stopOf(f.rule);
      const announced = f.announced
        ? `${announcedTable(f.announced)}
<details class="tree"><summary>The accessibility tree, for developers</summary>
${treeOf(f.announced)}</details>`
        : '';
      const beside = !f.colour && f.crop !== null;
      return `<li class="card${beside ? ' beside' : ''}${same ? ' same' : ''}" id="f${String(i)}" data-stop="${stopOf(f.rule) > 0 ? String(stopOf(f.rule)) : '•'}">
${
  beside && f.crop
    ? `<figure class="where"><img src="${esc(cropUrl(f.crop))}" alt="Screenshot of the page, with the element this fix changes outlined in yellow" loading="lazy"></figure>`
    : ''
}
<div>
<h3 id="fix${String(i)}">${esc(f.title)}</h3>
<ul class="chips" aria-label="Status and risk"><li class="chip">${esc(f.statusLabel)}</li>${f.riskLabel ? `<li class="chip">${esc(f.riskLabel)}</li>` : ''}</ul>
<p class="small">On ${pageLink(f.pageUrl)}, in <code>${esc(f.file)}</code>.${
        f.pr ? ` <a href="${esc(f.pr.url)}">View pull request #${String(f.pr.number)}</a>` : ''
      }</p>
${f.colour ? colourPictures(f.colour, f.crop, cropUrl) : ''}
${announced}
<p>${esc(f.rationale)}</p>
${
  review && f.status === 'pending'
    ? `<div class="actions">${act(`approve/${f.id}`, f.colour ? 'Use this colour' : 'Approve', f.title, 'primary')}</div>${f.edit ? editForm(f.id, f.edit, f.title) : ''}${f.colour ? colourForm(f.id, f.colour.after, f.title) : ''}<details class="choice"><summary>Reject it<span class="visually-hidden">: ${esc(f.title)}</span></summary>${rejectForm(f.id, f.title)}</details>`
    : review && f.pr && (f.status === 'applied' || f.status === 'merged')
      ? `<div class="actions">${act(`undo/${f.id}`, 'Undo this fix', f.title, 'secondary')}</div>`
      : ''
}
${
  f.diff
    ? `<details><summary>Show the change<span class="visually-hidden"> for ${esc(f.title)}</span></summary>
<pre class="diff" tabindex="0" aria-label="The change to ${esc(f.file)}"><code>${esc(f.diff)}</code></pre></details>`
    : ''
}
</div>
</li>`;
    })
    .join('\n');
  return `<section aria-labelledby="fixes">
<h2 id="fixes">Fixes Tenji proposes</h2>
<p class="note">Tenji tests each fix in a copy of the site before proposing it: the issue must be gone and nothing new may appear. A person approves each fix before it reaches the code.</p>
${exportForm(fixes, review)}
<ol class="issues">
${items}
</ol>
</section>`;
}

/**
 * On the reviewer page: approve every waiting fix at once, and one button for a pull request with
 * every approved fix. While fixes still wait, the page says so, so one review ends in one PR.
 */
function exportForm(fixes: Report['fixes'], review?: RenderOptions['review']): string {
  if (!review) return '';
  const approved = fixes.filter((f) => f.status === 'approved').length;
  const waiting = fixes.filter((f) => f.status === 'pending').length;
  // FR-12: only low-risk fixes may be approved in bulk; medium and high risk are decided one by one.
  const lowWaiting = fixes.filter((f) => f.status === 'pending' && f.risk === 'low').length;
  const approveAll = lowWaiting
    ? `<form method="post" action="${esc(`${review.actionBase}/approve-all`)}"><button type="submit" class="button secondary">${lowWaiting === 1 ? 'Approve the low-risk fix' : `Approve all ${String(lowWaiting)} low-risk fixes`}</button></form>`
    : '';
  const pr = approved
    ? `<form method="post" action="${esc(`${review.actionBase}/export`)}"><button type="submit" class="button primary">Open a pull request with ${plural(approved, 'approved fix', 'approved fixes')}</button></form>`
    : '';
  const wait =
    approved && waiting
      ? `<p class="small">${waiting === 1 ? '1 fix is still waiting. Decide it' : `${String(waiting)} fixes are still waiting. Decide them`} first to keep everything in one pull request.</p>`
      : '';
  return approveAll || pr
    ? `<div class="export"><div class="actions">${approveAll}${pr}</div>${wait}</div>`
    : '';
}

/** The agent's likely issues (D-048): each needs a human, and every suggestion is untested. */
function reviewSection(
  review: NonNullable<Report['review']>,
  cropUrl: (ref: string) => string,
): string {
  const items = review.flags
    .map(
      (f) => `<li class="card">
<h3>${esc(f.title)}</h3>
<ul class="chips" aria-label="Status"><li class="chip">Needs a human to confirm</li></ul>
<p class="small">On ${pageLink(f.pageUrl)}. ${esc(f.label)} now: <q>${esc(f.current)}</q></p>
${f.crop ? `<img src="${esc(cropUrl(f.crop))}" alt="Screenshot of the image on the page" loading="lazy">` : ''}
<p>${esc(f.reason)}</p>
<p class="suggestion"><span class="suggestion-label">Suggestion, not tested on your site:</span> ${esc(f.suggestion)}</p>
</li>`,
    )
    .join('\n');
  const notReviewed = review.notReviewed.length
    ? `<p class="small">The agent review did not finish on ${plural(review.notReviewed.length, 'page')}: ${review.notReviewed.map(pageLink).join(', ')}.</p>`
    : '';
  return `<section aria-labelledby="likely">
<h2 id="likely">Likely issues the agent noticed</h2>
<p class="note">An AI agent looked at images and links that automated rules cannot judge, on ${plural(review.reviewedPages, 'page')}. Each item needs a human to confirm it, and each suggestion is untested on your site.</p>
${
  review.flags.length
    ? `<ol class="issues">\n${items}\n</ol>`
    : '<p>The agent flagged nothing on the pages it reviewed.</p>'
}
${notReviewed}
</section>`;
}

/** What the checks could not decide (FR-17, D-094): questions, unnumbered, so none reads as a problem. */
function undecidedSection(undecided: Report['undecided']): string {
  const items = undecided
    .map(
      (u) => `<li class="card">
<h3>${esc(u.title)}</h3>
<p>${esc(u.why)}</p>
<details>
<summary>Show ${u.elements.length === 1 ? 'the element' : `the ${String(u.elements.length)} elements`}<span class="visually-hidden"> for ${esc(u.title)}</span></summary>
<ol class="elements">
${u.elements
  .map(
    (e) => `<li>
<p class="small">On ${e.pages.map(pageLink).join(', ')}, element <code>${esc(e.selector)}</code></p>
${e.reason ? `<p class="small">From the check: ${esc(e.reason)}</p>` : ''}
<code class="snippet">${esc(e.html)}</code>
</li>`,
  )
  .join('\n')}
</ol>
</details>
</li>`,
    )
    .join('\n');
  return `<section aria-labelledby="undecided">
<h2 id="undecided">A person should check these</h2>
<p class="note">The automated checks could not decide about these. They are not counted as problems. Someone needs to look at each one.</p>
<ul class="ask">
${items}
</ul>
</section>`;
}

/** The Tab key's path (FR-36): a picture for those who can see it, and the same path in words. */
function keyboardSection(paths: Report['keyboard'], cropUrl: RenderOptions['cropUrl']): string {
  const items = paths
    .map((p) => {
      const count = plural(p.stops.length, 'stop');
      const on = `<span class="visually-hidden"> on ${esc(p.pageUrl)}</span>`;
      const picture = p.picture
        ? `<img src="${esc(cropUrl(p.picture))}" alt="The page with each stop numbered in order. The list below says the same in words." loading="lazy">`
        : '';
      const words = `<ol class="path">
${p.stops.map((s) => `<li>${esc(s.kind)}, ${s.name ? `“${esc(s.name)}”` : 'with no name'}${s.notes.length ? `. <strong>${esc(s.notes.join('. '))}</strong>` : ''}</li>`).join('\n')}
</ol>`;
      const fold = (summary: string, inside: string) =>
        `<details>\n<summary>${summary}${on}</summary>\n${inside}\n</details>`;
      const quiet = p.complete && !p.blocked && p.stops.every((s) => s.notes.length === 0);
      return `<li class="card">
<h3>${pageLink(p.pageUrl)}</h3>
${p.stops.length === 0 ? '<p>The Tab key stops nowhere on this page.</p>' : ''}
${p.complete ? '' : '<p>Tenji stopped before the end of this page, so the rest was not checked.</p>'}
${p.blocked ? '<p>When the focus moved, the page tried to send something or open another page. Tenji stopped it, so the path may differ for a real visitor.</p>' : ''}
${p.stops.length === 0 ? picture : quiet ? fold(`${count}, nothing flagged`, `${picture}\n${words}`) : `${picture}\n${fold(`Show the ${count} in words`, words)}`}
</li>`;
    })
    .join('\n');
  return `<section aria-labelledby="keyboard">
<h2 id="keyboard">Moving through the pages with a keyboard</h2>
<p class="note">Some people cannot use a mouse. Tenji pressed only the Tab key, forwards and back, and numbered each place the focus stopped.</p>
<ul class="ask">
${items}
</ul>
</section>`;
}

/** Each page's headings (FR-40): only for a person to read, since code cannot tell the right level. */
function headingsSection(pages: Report['headings']): string {
  const items = pages
    .map(({ pageUrl, headings }) => {
      const jumps = headings.filter((h) => h.skipped).length;
      const outline = headings
        .map(({ level, text, skipped }) => {
          const words = text ? esc(text) : '<em>No words</em>';
          const jump = skipped
            ? ` <strong>Skips ${skipped[0] === skipped[1] ? `level ${String(skipped[0])}` : `levels ${String(skipped[0])} to ${String(skipped[1])}`}</strong>`
            : '';
          return `<li class="l${String(Math.min(level, 6))}"><span class="small">Level ${String(level)}</span> ${words}${jump}</li>`;
        })
        .join('\n');
      return `<li class="card">
<h3>${pageLink(pageUrl)}</h3>
${
  headings.length
    ? `<details${jumps ? ' open' : ''}>
<summary>${plural(headings.length, 'heading')}, ${jumps ? `levels skipped in ${plural(jumps, 'place')}` : 'no level skipped'}<span class="visually-hidden"> on ${esc(pageUrl)}</span></summary>
<ol class="outline">
${outline}
</ol>
${headings.length === 200 ? '<p>Only the first 200 headings are shown.</p>' : ''}
</details>`
    : '<p>This page has no headings.</p>'
}
</li>`;
    })
    .join('\n');
  return `<section aria-labelledby="headings">
<h2 id="headings">The headings on each page</h2>
<p class="note">Many screen reader users move through a page by its headings. This is the list they get. When a level is skipped, a person should decide if a heading is missing or has the wrong level.</p>
<ul class="ask">
${items}
</ul>
</section>`;
}

/**
 * One real barrier from the reader's own site, before the list (FR-49). A fix that passed its check and
 * changes what is said is the best example, then a changed colour, then a barrier with no fix yet.
 */
function specimen(
  report: Report,
  previews: Report['previews'],
  cropUrl: RenderOptions['cropUrl'],
  stopOf: (rule: string) => number,
): string {
  const frame = (o: {
    rule: string;
    pictures: string;
    words: string;
    href: string;
    link: string;
  }) => {
    const n = stopOf(o.rule);
    const title = report.groups[n - 1]?.title ?? '';
    return `<figure class="specimen">
<div class="plate">${o.pictures}</div>
<figcaption>
<p class="name"><span class="stop" aria-hidden="true">${String(n)}</span>${esc(title)}</p>
${o.words}
<p><a href="${o.href}">${o.link}</a></p>
</figcaption>
</figure>`;
  };
  const shot = (ref: string, alt: string) => `<img src="${esc(cropUrl(ref))}" alt="${alt}">`;
  const checked = (test: (p: Report['previews'][number]) => boolean) =>
    previews.findIndex((p) => p.verified && p.crop && stopOf(p.rule) > 0 && test(p));

  // Of the most serious kind, the words that tell a listener most: a photo says more than a basket icon.
  const hears = (p: Report['previews'][number]) => !p.colour && !!p.announced?.after.trim();
  const kind = previews[checked(hears)]?.rule;
  const told = (p: Report['previews'][number]) => {
    const words = p.announced ? spokenAfter(p.announced).length : 0;
    return p.rule === kind && words <= 110 ? words : 0;
  };
  const most = Math.max(...previews.map((p) => (hears(p) && p.verified && p.crop ? told(p) : 0)));
  const heard = checked((p) => hears(p) && p.rule === kind && (most === 0 || told(p) === most));
  const h = previews[heard];
  if (h?.crop && h.announced)
    return frame({
      rule: h.rule,
      pictures: shot(h.crop, 'Part of the page, with the element outlined in yellow'),
      words: `<dl><dt>A screen reader says now</dt><dd>${esc(spoken(h.announced.before))}</dd>
<dt>With Tenji’s fix</dt><dd class="after">${esc(spokenAfter(h.announced))}</dd></dl>`,
      href: `#p${String(heard)}`,
      link: 'See this fix',
    });

  const seen = checked((p) => !!p.colour?.beforeCrop);
  const c = previews[seen];
  if (c?.crop && c.colour?.beforeCrop)
    return frame({
      rule: c.rule,
      pictures:
        shot(c.colour.beforeCrop, 'The text as it is now') +
        shot(c.crop, 'The same text with the new colour'),
      words: `<dl><dt>The contrast now</dt><dd>${String(c.colour.before.ratio)} to 1. It needs ${String(c.colour.before.needed)} to 1.</dd>
<dt>With Tenji’s fix</dt><dd class="after">${String(c.colour.ratio)} to 1</dd></dl>`,
      href: `#p${String(seen)}`,
      link: 'See this fix',
    });

  const at = report.groups.findIndex((g) => g.instances.some((e) => e.crop));
  const g = report.groups[at];
  const ref = g?.instances.find((e) => e.crop)?.crop;
  if (!g || !ref) return '';
  return frame({
    rule: g.rule,
    pictures: shot(ref, 'Part of the page, with the element outlined in yellow'),
    words: g.why ? `<p>${esc(g.why)}</p>` : '',
    href: `#g${String(at)}`,
    link: 'See what to change',
  });
}

/** Fixes the AI service failed to write (FR-35): said plainly, so it never reads as "no fixes". */
function unwrittenNote(report: Report): string {
  const n = report.unwritten.length;
  if (n === 0) return '';
  const some = report.previews.length + report.fixes.length + report.questions.length > 0;
  return `<p class="notice">${
    some
      ? `Tenji could not write ${plural(n, 'other fix', 'other fixes')} this time.`
      : 'Tenji found the problems below, but could not write fixes for them this time.'
  } The problems are real. Only the fixes are missing.</p>`;
}

export function renderReport(report: Report, options: RenderOptions): string {
  const site = host(options.siteUrl);
  // A long address fills the first screen, so the line below the headline carries it (FR-49).
  const long = site.length > 28;
  const t = report.totals;
  const flagged = report.groups.reduce((n, g) => n + g.count, 0);
  // One stop number per kind of issue, used by the route, its fix and the issue itself (D-076).
  const stopOf = (rule: string) => report.groups.findIndex((g) => g.rule === rule) + 1;
  // Fixes in route order, so their stop numbers count up like the route's (D-079).
  const fixes = [...report.fixes].sort(
    (a, b) => (stopOf(a.rule) || Infinity) - (stopOf(b.rule) || Infinity),
  );
  const previews = [...report.previews].sort(
    (a, b) => (stopOf(a.rule) || Infinity) - (stopOf(b.rule) || Infinity),
  );
  const leftOf = (rule: string) => report.left.filter((l) => l.rule === rule);
  /**
   * A link or button with no name is solved by the fix for the picture inside it. Gives that fix, or -1
   * unless every element of the kind holds a picture with a checked description.
   * shortcut: not for fixes to the code, which do not keep the element they started from
   */
  const pictureFixFor = (rule: string): number => {
    if (rule !== 'link-name' && rule !== 'button-name') return -1;
    const holding = (html: string) =>
      /aria-hidden|role=/.test(html)
        ? -1
        : previews.findIndex((p) => {
            const src = /<img\b[^>]*?\ssrc="([^"]+)"/.exec(p.before)?.[1];
            return (
              p.verified && !!src && /\salt="[^"]+"/.test(p.after) && html.includes(`src="${src}"`)
            );
          });
    const found = (report.groups.find((g) => g.rule === rule)?.instances ?? []).map((e) =>
      holding(e.html),
    );
    return found.includes(-1) ? -1 : (found[0] ?? -1);
  };
  /** Where an issue's fix is and what state it is in: a checked preview, or a fix for the code. */
  const fixOf = (
    rule: string,
  ): { href: string; state: string; made: number; total: number; at?: number } | null => {
    const preview = previews.findIndex((p) => p.rule === rule && p.verified);
    if (preview >= 0) {
      // Whatever was tried and has no working fix counts, so a partly fixed problem never reads as done.
      const tried = previews.filter((p) => p.rule === rule);
      const made = tried.filter((p) => p.verified).length;
      const total =
        tried.length + leftOf(rule).length + report.unwritten.filter((r) => r === rule).length;
      const state = made < total ? `${String(made)} of ${String(total)} fixes ready` : 'Fix ready';
      return { href: `#p${String(preview)}`, state, made, total };
    }
    const i = fixes.findIndex((f) => f.rule === rule && Object.hasOwn(FIX_STATE, f.status));
    const fix = fixes[i];
    if (fix)
      return { href: `#f${String(i)}`, state: FIX_STATE[fix.status] ?? '', made: 1, total: 1 };
    const named = pictureFixFor(rule);
    const at = stopOf(previews[named]?.rule ?? '');
    return at > 0
      ? { href: `#p${String(named)}`, state: `Fixed at stop ${String(at)}`, made: 1, total: 1, at }
      : null;
  };
  const issues =
    report.groups.length === 0
      ? '<p>No issues were flagged on the scanned pages. That does not mean the pages have no barriers: see what this report does not cover.</p>'
      : `<ol class="issues">\n${report.groups.map((g, i) => group(g, i, options.cropUrl, fixOf(g.rule), report.unwritten.includes(g.rule), leftOf(g.rule))).join('\n')}\n</ol>`;
  const ready = report.groups.filter((g) => fixOf(g.rule)).length;
  const made = previews.filter((p) => p.verified).length + fixes.length;
  // Problems Tenji could fix but has not yet: the code is what it needs (FR-32, D-090).
  const more = report.groups.filter(
    (g) =>
      g.fixable && !fixOf(g.rule) && !report.unwritten.includes(g.rule) && !leftOf(g.rule).length,
  ).length;
  const route = report.groups.length
    ? `<ol class="route" aria-label="Every kind of issue, in order">${report.groups
        .map((g, i) => {
          const fix = fixOf(g.rule);
          const pages = [...new Set(g.instances.map((e) => e.pageUrl))];
          const where =
            pages.length === 1
              ? pagePath(pages[0] ?? '', options.siteUrl)
              : `${String(pages.length)} pages`;
          return `<li class="${fix ? 'ready' : 'found'}"><a href="${fix?.href ?? `#g${String(i)}`}"><span class="stop" aria-hidden="true">${String(i + 1)}</span><span class="what">${esc(g.title)}<span class="page">${esc(where)}${g.count > 1 ? `, ${plural(g.count, 'element')}` : ''}</span></span><span class="state">${fix?.state ?? (leftOf(g.rule).length ? 'Needs a person' : 'Found')}</span></a></li>`;
        })
        .join('')}</ol>`
    : '';
  const notScanned =
    report.notScanned.length === 0
      ? ''
      : `<h3>Pages not scanned</h3>
<ul class="plain">${report.notScanned.map((p) => `<li>${pageLink(p.url)}: ${esc(p.reason)}</li>`).join('')}</ul>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Accessibility report for ${esc(site)}</title>
<style>${FONTS}${CSS}.visually-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}</style>
</head>
<body>
<header class="top"><div class="wrap"><p>${MARK}Tenji</p>${options.sender ? `<p class="sender">Prepared by ${esc(options.sender)}</p>` : ''}</div></header>
<main class="wrap">
${
  options.review
    ? '<p class="reviewer-note">Reviewer view. Nothing changes until you press a button.</p>'
    : ''
}
<h1>${
    t.issues === 0
      ? `Automated checks found nothing on ${esc(site)}`
      : `${plural(report.groups.length, 'thing')} on ${long ? 'this site' : esc(site)} that can stop people using it`
  }</h1>
${options.review?.notice ? `<p class="notice" role="status">${esc(options.review.notice)}</p>` : ''}
<p class="meta">${long && t.issues > 0 ? `${esc(site)}<br>` : ''}Scanned ${day(options.scannedAt)}, ${plural(t.pagesScanned, 'page')}. This link expires on ${day(options.expiresAt)}.</p>

<section aria-label="Summary" class="opening">
<p class="lede">Tenji opened ${plural(t.pagesScanned, 'page')} of the site and ran automated checks on each${report.review ? ' and an AI reviewer' : ''}.${
    flagged > report.groups.length
      ? ` The checks flagged ${String(flagged)} elements, which come down to the ${plural(report.groups.length, 'problem')} below.`
      : ''
  }${
    ready === 0
      ? ''
      : ready === report.groups.length && !report.left.length && !report.unwritten.length
        ? report.groups.length === 1
          ? ' It has already made the fix on a copy of the page and checked that it works.'
          : ' It has already made a fix for every problem below, on a copy of the page, and checked that each one works.'
        : ` It has already made ${plural(made, 'fix', 'fixes')}, each on a copy of the page, and checked that ${made === 1 ? 'it works' : 'each one works'}.`
  }${
    report.left.length === 0
      ? ''
      : ` ${String(report.left.length)}${ready ? ' more' : ''} ${report.left.length === 1 ? 'needs' : 'need'} a person, and this report says which.`
  }${
    more === 0 || options.review
      ? ''
      : ready === 0
        ? ` With access to the site’s code, Tenji can make ${more === 1 ? 'a fix for it' : `fixes for ${String(more)} of them`}.`
        : ` With access to the site’s code, Tenji can make ${more === 1 ? 'a fix' : 'fixes'} for ${plural(more, 'more problem')}.`
  }</p>${
    report.review
      ? `\n<p>An AI agent also noticed ${plural(report.review.flags.length, 'likely issue')} for a human to confirm.</p>`
      : ''
  }
${unwrittenNote(report)}
${specimen(report, previews, options.cropUrl, stopOf)}
${route}
<p class="note">${esc(report.coverage.summary)}</p>
</section>

${previews.length ? previewsSection(previews, options.siteUrl, options.cropUrl, stopOf) : ''}

${report.questions.length ? questionsSection(report.questions, options.review) : ''}

${fixes.length ? fixesSection(fixes, options.cropUrl, stopOf, options.review) : ''}

${report.changes ? changesSection(report.changes) : ''}

<section aria-labelledby="found">
<h2 id="found">What the checks found</h2>
${issues}
</section>

${report.keyboard.length ? keyboardSection(report.keyboard, options.cropUrl) : ''}

${report.headings.length ? headingsSection(report.headings) : ''}

${report.undecided.length ? undecidedSection(report.undecided) : ''}

${report.review ? reviewSection(report.review, options.cropUrl) : ''}

${
  more === 0 || options.review
    ? ''
    : `<section aria-labelledby="next">
<h2 id="next">Fixing the rest</h2>
<p>Tenji can make and test a fix for ${more === 1 ? 'one more problem' : `${String(more)} more problems`} once it can read the site’s code. It sends the fixes to your developers as a pull request, and nothing changes until someone approves it.</p>
<p><a href="/">Connect the site’s code to Tenji</a></p>
</section>
`
}
<section aria-labelledby="coverage">
<h2 id="coverage">What this report covers</h2>
<h3>Checked</h3>
<ul class="plain">${report.coverage.checked.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
<h3>Not checked</h3>
<ul class="plain">${report.coverage.notChecked.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
${notScanned}
</section>
</main>
<footer><div class="wrap">Tenji reports what automated checks found. It is not a legal audit and does not replace testing with disabled people.</div></footer>
</body>
</html>
`;
}
