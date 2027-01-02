// The live demo as a conservation studio (D-087): the element Tenji is repairing lies on a dark
// bench under a raking light, with its numbered callout; beside it, the register of pages and
// repairs. Each view is one `frame`; while a run is going the server streams a new frame whenever
// the work changes (D-086), and CSS shows only the newest one.
import { causeOf, plainOf, spoken } from '@beacon/report';

/** How many problems these rule hits make: one per cause, as the report counts them (D-089). */
export const causesOf = (rules: string[]): number => new Set(rules.map(causeOf)).size;

export type DemoPage = {
  url: string;
  problems: number;
  title: string | null;
  error: string | null;
};
export type DemoFix = {
  title: string;
  verified: boolean;
  created_at: Date;
  rationale: string;
  announced_before: string | null;
  announced_after: string | null;
  crop: string | null;
  rule_id: string;
};
export type DemoBench = { crop: string | null; rule_id: string; page_url: string };
export type DemoIssue = { rule_id: string; impact: string };
export type DemoView = {
  phase: 'idle' | 'starting' | 'scanning' | 'fixing' | 'done';
  /** Seconds since the run started. */
  elapsed: number;
  siteUrl: string;
  pages: DemoPage[];
  fixes: DemoFix[];
  /** The elements being repaired now, newest first. */
  bench: DemoBench[];
  issues: DemoIssue[];
  /** Fixes the AI service failed to write (FR-35). */
  unwritten: number;
  /** The page being checked now, when the list of pages is known (D-124). */
  checking: { url: string; n: number; of: number } | null;
  now: Date;
};

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const plural = (n: number, one: string) => `${String(n)} ${n === 1 ? one : `${one}s`}`;
const IMPACTS = ['critical', 'serious', 'moderate', 'minor'];
const severity = (impact: string) => {
  const i = IMPACTS.indexOf(impact);
  return i === -1 ? IMPACTS.length : i;
};

/** Stop numbers as the report gives them: worst impact first, then the most elements (D-079). */
export function stopsOf(issues: DemoIssue[]): Map<string, number> {
  const groups = new Map<string, { impact: string; count: number }>();
  for (const i of issues) {
    const cause = causeOf(i.rule_id);
    const g = groups.get(cause) ?? { impact: i.impact, count: 0 };
    g.count++;
    if (severity(i.impact) < severity(g.impact)) g.impact = i.impact;
    groups.set(cause, g);
  }
  const order = [...groups.entries()].sort(
    ([a, x], [b, y]) =>
      severity(x.impact) - severity(y.impact) || y.count - x.count || (a < b ? -1 : 1),
  );
  return new Map(order.map(([cause], i) => [cause, i + 1]));
}

const titleOf = (rule: string) => plainOf(causeOf(rule))?.title ?? rule;

/** A page by the name a visitor knows: its title before the site name, else its path. */
export function pageLabel(
  url: string,
  siteUrl: string,
  title: string | null,
): { name: string; path: string } {
  const path = new URL(url).pathname.slice(new URL(siteUrl).pathname.length);
  const home = path === '' || path === 'index.html';
  const named = (title ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .split(/\s+[|·–—-]\s+/)[0]
    ?.trim();
  return { name: home ? 'Home page' : named || path, path: home ? '' : path };
}

const STAGES = ['Examining the pages', 'Repairing, and testing each repair', 'Report ready'];

function stages(v: DemoView): string {
  const at = v.phase === 'done' ? 3 : v.phase === 'fixing' ? 1 : 0;
  return `<ol class="stages" aria-label="Progress">${STAGES.map((name, i) => {
    const state = i < at ? 'done' : i === at ? 'now' : 'next';
    const word = state === 'done' ? 'Done' : state === 'now' ? 'Now' : 'Next';
    return `<li class="${state}"${state === 'now' ? ' aria-current="step"' : ''}><span class="word">${word}</span>${name}</li>`;
  }).join('')}</ol>`;
}

const TICK =
  '<svg class="mark" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="currentColor"/><path d="M4.5 8.2l2.3 2.3 4.7-5" fill="none" stroke="#0b0b0a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const RING =
  '<svg class="mark" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const pin = (n: number | undefined, size = '') =>
  n === undefined ? '' : `<span class="pin${size}" aria-hidden="true">${String(n)}</span>`;

/** The first sentences of Tenji's note, enough to show how it decided. */
function noteOf(rationale: string): string {
  const sentences = rationale.match(/[^.!?]+[.!?]+/g) ?? [rationale];
  let note = '';
  for (const s of sentences) {
    if (note.length + s.length > 240 && note) break;
    note += s;
  }
  return note.trim();
}

const heardAfter = (f: DemoFix) =>
  f.announced_after !== null &&
  f.announced_after.trim() === '' &&
  /^\s*- img\b/.test(f.announced_before ?? '')
    ? 'Skipped, as decoration'
    : spoken(f.announced_after ?? '');

function treatment(
  f: DemoFix,
  stops: Map<string, number>,
  fresh: boolean,
  cropUrl: (ref: string) => string,
  plate: boolean,
): string {
  const heard =
    f.announced_before !== null && f.announced_after !== null
      ? `<dl class="heard"><div><dt>Before treatment</dt><dd>${esc(spoken(f.announced_before))}</dd></div><div class="after"><dt>After treatment</dt><dd>${esc(heardAfter(f))}</dd></div></dl>`
      : '';
  return `<article class="treatment${fresh ? ' new' : ''}">
${plate && f.crop ? `<div class="plate small"><img src="${esc(cropUrl(f.crop))}" alt=""></div>` : ''}
<header>${pin(stops.get(causeOf(f.rule_id)), ' sm')}<h3>${esc(f.title)}</h3></header>
<p class="note"><span class="label">Tenji’s note</span>${esc(noteOf(f.rationale))}</p>
${heard}
<p class="verdict${f.verified ? ' ok' : ''}">${f.verified ? TICK : RING}${f.verified ? 'Tested on a copy of the page' : 'Did not pass its test, so it is not offered'}</p>
</article>`;
}

/** "Checking page 3 of 10: shop.html", or '' when that is not known. */
const checkingOf = (v: DemoView): string =>
  v.checking
    ? `Checking page ${String(v.checking.n)} of ${String(v.checking.of)}: ${pageLabel(v.checking.url, v.siteUrl, null).name}`
    : '';

function pagesLog(v: DemoView): string {
  if (!v.pages.length) return '<p class="quiet">Pages appear here as Tenji opens them.</p>';
  return `<ol class="log pages">${v.pages
    .map((p) => {
      const { name, path } = pageLabel(p.url, v.siteUrl, p.title);
      const dots = Math.min(p.problems, 12);
      return `<li><span class="what">${esc(name)}${path ? `<small>${esc(path)}</small>` : ''}</span><span class="dots" aria-hidden="true">${'<i></i>'.repeat(dots)}</span><span class="n">${p.error ? 'Could not open this page' : p.problems === 0 ? 'No problems' : plural(p.problems, 'problem')}</span></li>`;
    })
    .join('')}</ol>`;
}

function fixesLog(v: DemoView, stops: Map<string, number>, fresh: (f: DemoFix) => boolean): string {
  if (!v.fixes.length)
    return `<p class="quiet">${v.phase === 'done' ? (v.unwritten ? 'Tenji could not write repairs this time. The problems are still in the report.' : 'No repairs this time.') : 'Repairs appear here as each one passes its test.'}</p>`;
  const row = (f: DemoFix) =>
    `<li class="${f.verified ? 'ok' : 'no'}${fresh(f) ? ' new' : ''}">${f.verified ? TICK : RING}<span class="what">${esc(f.title)}<small>${f.verified ? 'Tested on a copy of the page' : 'Did not pass its test, so it is not offered'}</small></span></li>`;
  const newest = [...v.fixes].reverse();
  const shown = v.phase === 'done' ? newest.slice(0, 5) : newest;
  const rest = v.phase === 'done' ? newest.slice(5) : [];
  return `<ol class="log fixes">${shown.map(row).join('')}</ol>${
    rest.length
      ? `<details class="more"><summary>Show ${String(rest.length)} more</summary><ol class="log fixes">${rest.map(row).join('')}</ol></details>`
      : ''
  }`;
}

/** One line for a finished run: what was checked, found and proven. */
export function sumOf(v: DemoView): string {
  const problems = causesOf(v.issues.map((i) => i.rule_id));
  const tested = v.fixes.filter((f) => f.verified).length;
  const found = `Checked ${plural(v.pages.length, 'page')} and found ${plural(problems, 'problem')}.`;
  if (v.unwritten && !v.fixes.length)
    return `${found} Tenji could not write fixes this time. The report shows every problem it found.`;
  const missing = v.unwritten ? ` ${String(v.unwritten)} more could not be written this time.` : '';
  return `${found} ${String(tested)} ${tested === 1 ? 'fix' : 'fixes'} tested on a copy of the page; the report explains the rest.${missing}`;
}

const clock = (elapsed: number) => {
  const s = Math.max(0, Math.floor(elapsed));
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`;
};

/** What changed since the last frame decides whether a new one is sent (D-086). */
export const keyOf = (v: DemoView) =>
  JSON.stringify([
    v.phase,
    v.checking?.url,
    v.pages.map((p) => [p.url, p.problems, p.error]),
    v.fixes.map((f) => [f.title, f.verified]),
    v.bench.map((b) => b.crop),
  ]);

export type FrameOptions = {
  cropUrl: (ref: string) => string;
  /** The buttons under a finished check. */
  actions: string;
  /** True while the page is streaming; false for the last frame. */
  live: boolean;
  previous?: DemoView;
  /** What the empty bench says before any check. */
  invite?: string;
};

/** One complete view of the studio. */
export function frameOf(v: DemoView, o: FrameOptions): string {
  const stops = stopsOf(v.issues);
  const seen = new Set((o.previous?.fixes ?? []).map((f) => f.title));
  const fresh = (f: DemoFix) => o.previous !== undefined && !seen.has(f.title);
  const latest = v.fixes.at(-1);
  const problems = causesOf(v.issues.map((i) => i.rule_id));
  const tested = v.fixes.filter((f) => f.verified).length;
  const style = `--from:${String(Math.floor(v.elapsed))}`;

  if (v.phase === 'done' || v.phase === 'idle') {
    const featured =
      [...v.fixes].reverse().find((f) => f.verified && f.rule_id === 'image-alt' && f.crop) ??
      [...v.fixes].reverse().find((f) => f.verified);
    const bench =
      v.phase === 'idle'
        ? `<div class="plate empty idle"><span class="lamp" aria-hidden="true"></span><div class="invite"><p>${esc(o.invite ?? 'The shop is on the bench. Start the check and watch Tenji examine it, page by page.')}</p><div class="row">${o.actions}</div></div></div>`
        : `<p class="sum">${esc(sumOf(v))}</p>${featured ? treatment(featured, stops, false, o.cropUrl, true) : ''}`;
    return `<div class="frame ${v.phase}">
<div class="room">
<div class="bench">${bench}${v.phase === 'idle' ? '' : `<div class="row">${o.actions}</div>`}</div>
${v.phase === 'done' ? `<div class="register"><section aria-labelledby="w-pages"><h3 id="w-pages">Pages</h3>${pagesLog(v)}</section><section aria-labelledby="w-fixes"><h3 id="w-fixes">Repairs</h3>${fixesLog(v, stops, () => false)}</section></div>` : ''}
</div>
</div>`;
  }

  const onBench = v.bench[0];
  const shot = onBench?.crop ?? (v.phase === 'fixing' ? latest?.crop : null) ?? null;
  const benchRule = onBench?.rule_id ?? latest?.rule_id;
  const benchPage = onBench ? v.pages.find((p) => p.url === onBench.page_url) : undefined;
  const changed = o.previous !== undefined && o.previous.bench[0]?.crop !== onBench?.crop;
  // The last picture stays under the new one while it loads, so the plate never goes dark.
  const was = o.previous?.bench[0]?.crop;
  const specimen = shot
    ? `<figure class="specimen${changed ? ' new' : ''}">
<div class="plate">${changed && was ? `<img class="was" src="${esc(o.cropUrl(was))}" alt="">` : ''}<img src="${esc(o.cropUrl(shot))}" alt=""><span class="lamp" style="${style}" aria-hidden="true"></span>${pin(benchRule ? stops.get(causeOf(benchRule)) : undefined)}</div>
<figcaption><strong>${esc(benchRule ? titleOf(benchRule) : '')}</strong><span>${benchPage ? `${esc(pageLabel(benchPage.url, v.siteUrl, benchPage.title).name)}, ` : ''}${v.phase === 'fixing' ? 'on the bench now' : 'just found'}</span></figcaption>
</figure>`
    : `<div class="plate empty"><span class="lamp" style="${style}" aria-hidden="true"></span><p>${v.phase === 'starting' ? 'Opening the first page' : 'Opening each page in a real browser and running the checks'}</p></div>`;
  const others =
    v.bench.length > 1
      ? `<p class="also">${plural(v.bench.length - 1, 'more repair')} being written at the same time</p>`
      : '';
  const summary = [
    v.phase === 'fixing'
      ? 'Tenji is writing and testing repairs.'
      : 'Tenji is examining the pages.',
    v.checking ? `${checkingOf(v)}.` : '',
    `${plural(v.pages.length, 'page')} examined, ${plural(problems, 'problem')} found, ${plural(tested, 'repair')} tested.`,
    latest && fresh(latest)
      ? `Just repaired: ${latest.title}.${latest.announced_before !== null && latest.announced_after !== null ? ` A screen reader said ${spoken(latest.announced_before)}; now it says ${heardAfter(latest)}.` : ''}`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  return `<div class="frame live">
<p class="sr">${esc(summary)}</p>
<div class="room"${o.live ? ' aria-hidden="true"' : ''}>
<div class="bench">${specimen}${others}${latest ? treatment(latest, stops, fresh(latest), o.cropUrl, false) : '<p class="quiet waiting">Each repair is tried on a copy of the page before it is shown here.</p>'}${o.live ? '' : `<div class="keep"><p class="small">This page stopped following the check. It is still running.</p>${o.actions}</div>`}</div>
<div class="register">
<p class="clock"><span class="t" style="${style}"><span>${clock(v.elapsed)}</span></span><span class="unit">since the check began. It usually takes about five to seven minutes, and longer for heavy pages.${v.checking ? `<strong>${esc(checkingOf(v))}</strong>` : ''}</span></p>
${stages(v)}
<section><h3>Pages</h3>${pagesLog(v)}</section>
<section><h3>Repairs</h3>${fixesLog(v, stops, fresh)}</section>
</div>
</div>
</div>`;
}

// The studio: near-black, warm white, one yellow light (D-087).
export const STUDIO_CSS = `
.studio{margin-top:36px}
.studio-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:8px 20px;padding-bottom:18px;border-bottom:1px solid var(--rule)}
.studio-head h2{font-size:1.05rem;font-weight:700;margin:0;letter-spacing:0}
.studio-head h2 a{color:var(--bone);text-decoration-color:var(--rule-2)}
.studio-head .state{margin:0}
.reel>.frame:has(~ .frame){display:none}
.room{display:grid;grid-template-columns:minmax(0,7fr) minmax(0,5fr);gap:48px;padding-top:28px}
.frame.idle .room{grid-template-columns:1fr}
.label{display:block;font-size:.8rem;font-weight:700;color:var(--bone-2);margin:0 0 4px}
.plate{position:relative;border-radius:6px;background:#050505;box-shadow:0 0 0 1px var(--rule),0 30px 60px -30px rgba(0,0,0,.9);isolation:isolate}
.plate{aspect-ratio:16/10;display:grid;place-items:center;padding:18px;background:var(--bench)}
.plate .lamp{border-radius:6px}
.plate img{max-width:100%;max-height:100%;width:auto;height:auto;min-height:0;border-radius:3px;box-shadow:0 0 0 1px rgba(0,0,0,.4),0 14px 30px -14px rgba(0,0,0,.9);display:block;filter:brightness(.86) contrast(1.04)}
.plate.small{aspect-ratio:16/8}
.lamp{position:absolute;inset:0;pointer-events:none;z-index:1;background:linear-gradient(100deg,transparent 0 38%,rgba(242,182,48,.05) 44%,rgba(255,214,120,.30) 49.5%,rgba(255,246,220,.55) 50%,rgba(242,182,48,.12) 53%,transparent 60% 100%);background-size:280% 100%;mix-blend-mode:screen;animation:rake 4.2s cubic-bezier(.45,0,.55,1) infinite;animation-delay:calc(var(--from,0) * -1s)}
@keyframes rake{from{background-position:110% 0}to{background-position:-10% 0}}
.plate.empty{aspect-ratio:16/10;display:grid;place-items:center;padding:40px;background:var(--bench);text-align:center}
.plate.empty p{position:relative;z-index:2;max-width:34ch;margin:0;color:var(--bone);font-size:1.1rem}
.plate.empty .lamp{opacity:.35}
.plate.empty.idle{aspect-ratio:auto;min-height:300px}
.invite{position:relative;z-index:2;display:grid;justify-items:center;gap:20px}
.frame .invite .row{margin:0;justify-content:center}
.pin{position:absolute;z-index:2;left:-12px;top:-12px;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:var(--yellow);color:var(--ink);font-weight:800;font-size:1.1rem;box-shadow:0 0 0 4px var(--night),0 6px 14px -4px rgba(0,0,0,.6)}
.pin.sm{position:static;flex:none;width:34px;height:34px;font-size:.95rem;box-shadow:none}
.pin.xs{position:static;flex:none;width:24px;height:24px;font-size:.78rem;box-shadow:none;margin-top:1px}
.pin.xs:empty{background:transparent;box-shadow:inset 0 0 0 1.5px var(--rule-2)}
.specimen{margin:0}
.specimen figcaption{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;margin-top:14px}
.specimen figcaption .label{width:100%;margin:0}
.specimen figcaption strong{font-size:1.25rem;line-height:1.3}
.specimen figcaption span:last-child:not(.label){color:var(--bone-2)}
.also{margin:10px 0 0;font-size:.9rem;color:var(--bone-2)}
.treatment{margin-top:28px;padding:24px 26px;border-radius:6px;background:var(--bench);box-shadow:0 0 0 1px var(--rule)}
.treatment .plate{margin-bottom:22px}
.treatment header{display:flex;gap:14px;align-items:flex-start;margin-bottom:14px}
.treatment h3{font-size:1.2rem;line-height:1.3;margin:0;font-weight:800}
.treatment .note{margin:0 0 18px;color:var(--bone);max-width:62ch}
.heard{margin:0 0 16px;display:grid;gap:1px;background:var(--rule);border-radius:4px;overflow:hidden;box-shadow:0 0 0 1px var(--rule)}
.heard>div{display:grid;grid-template-columns:150px 1fr;gap:16px;padding:12px 16px;background:#11110f}
.heard dt{font-weight:700;color:var(--bone-2);font-size:.9rem;padding-top:2px}
.heard dd{margin:0;font-size:1.05rem}
.heard .after dd{color:#fff;font-weight:700}
.heard .after dt{color:var(--yellow)}
.verdict{display:inline-flex;align-items:center;gap:8px;margin:0;font-weight:700;font-size:.9rem;color:var(--bone-2)}
.verdict.ok{color:var(--bone)}
.quiet{color:var(--bone-2);margin:0}
.waiting{margin-top:28px;padding-top:18px;border-top:1px solid var(--rule)}
.sum{font-family:var(--headline);font-size:clamp(1.45rem,2.7vw,1.9rem);line-height:1.2;font-weight:600;max-width:36ch;margin:0 0 28px;color:#fff;text-wrap:pretty}
.frame.done .treatment{margin-top:0}
.frame .row{margin-top:28px}
.register{display:grid;gap:28px;align-content:start}
.register h3{font-size:.95rem;font-weight:700;color:var(--bone-2);margin:0 0 6px}
.clock{margin:0;display:grid;gap:2px}
.clock .t{font:600 clamp(3.2rem,6.4vw,4.8rem)/1 var(--headline);color:#fff;font-variant-numeric:tabular-nums}
.clock .t>span{display:none}
.clock .t::after{content:counter(m) ":" counter(s,decimal-leading-zero)}
.clock .t{animation:tick 3600s linear both;animation-delay:calc(var(--from,0) * -1s);--m:calc(var(--s) / 60 - .5);counter-reset:m var(--m) s calc(var(--s) - var(--m) * 60)}
@property --s{syntax:"<integer>";inherits:true;initial-value:0}
@property --m{syntax:"<integer>";inherits:true;initial-value:0}
@keyframes tick{from{--s:0}to{--s:3600}}
.clock .unit{color:var(--bone-2);font-size:.9rem;max-width:30ch}
.stages{list-style:none;margin:0;padding:0;display:grid;gap:0;border-top:1px solid var(--rule)}
.stages li{display:grid;grid-template-columns:56px 1fr;gap:12px;padding:11px 0;border-bottom:1px solid var(--rule);color:var(--bone-2)}
.stages .word{font-size:.8rem;font-weight:700;padding-top:2px}
.stages .done{color:var(--bone)}
.stages .now{color:#fff;font-weight:700}
.stages .now .word{color:var(--yellow);position:relative;padding-left:14px}
.stages .now .word::before{content:"";position:absolute;left:0;top:8px;width:7px;height:7px;border-radius:50%;background:var(--yellow);box-shadow:0 0 0 0 rgba(242,182,48,.6);animation:breathe 1.8s var(--out) infinite}
@keyframes breathe{70%{box-shadow:0 0 0 8px rgba(242,182,48,0)}100%{box-shadow:0 0 0 0 rgba(242,182,48,0)}}
.log{list-style:none;margin:0;padding:0;border-top:1px solid var(--rule)}
.mark{flex:none}
.log li .mark{margin-top:4px;color:var(--bone-2)}
.log li.ok .mark{color:var(--yellow)}
.log li{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-bottom:1px solid var(--rule);font-size:.95rem}
.log .what{flex:1;font-weight:700;min-width:0;overflow-wrap:anywhere}
.log small{display:block;font-weight:400;font-size:.85rem;color:var(--bone-2)}
.pages li{align-items:center}
.pages .n{color:var(--bone-2);font-size:.88rem;white-space:nowrap}
.dots{display:flex;gap:3px;flex-wrap:wrap;max-width:76px;justify-content:flex-end}
.dots i{width:5px;height:5px;border-radius:50%;background:var(--yellow);opacity:.85}
.fixes li{color:var(--bone)}
.fixes li:not(:first-child){color:var(--bone-2)}
.fixes li:not(:first-child) .pin{opacity:.6}
.fixes .no .what{font-weight:400}
.more summary{cursor:pointer;font-weight:700;color:var(--bone);padding:10px 0;text-decoration:underline;text-decoration-color:var(--yellow);text-underline-offset:3px}
.new{animation:arrive 520ms var(--out) both}
.specimen.new .plate img,.treatment.new .plate img{animation:develop 1400ms var(--out) both}
.specimen.new .pin{animation:pinned 420ms 500ms var(--out) both}
.treatment.new .after dd{animation:reveal 900ms 300ms var(--out) both}
@keyframes arrive{from{opacity:0;transform:translateY(8px)}}
@keyframes develop{from{opacity:0;filter:blur(6px)}}
@keyframes gone{to{opacity:0;visibility:hidden}}
.plate>img{grid-area:1/1}
.plate img.was{animation:gone 400ms var(--out) 1400ms both}
@keyframes pinned{from{transform:scale(.3);opacity:0}}
@keyframes reveal{from{clip-path:inset(0 100% 0 0)}}
.keep{margin-top:28px;padding-top:20px;border-top:1px solid var(--rule)}
.clock .unit strong{display:block;margin-top:8px;color:var(--bone);font-size:1.06rem;overflow-wrap:anywhere}
@media (max-width:860px){.room{grid-template-columns:1fr;gap:32px}.frame.live .register{display:contents}.frame.live .clock{order:-2;display:flex;align-items:baseline;gap:12px;margin:0}.frame.live .bench{order:-1}.frame.live .clock .unit{margin:0}.pin{left:-6px;top:-6px}.clock .t{font-size:2.4rem}.heard>div{grid-template-columns:1fr;gap:2px}}
@media (prefers-reduced-motion:reduce){.lamp{animation:none;background-position:50% 0;opacity:.6}.stages .now .word::before{animation:none}.new,.specimen.new .plate img,.treatment.new .plate img,.specimen.new .pin,.treatment.new .after dd{animation:none}.specimen.new .plate img.was{animation:gone 1ms 1400ms both}}
`;
