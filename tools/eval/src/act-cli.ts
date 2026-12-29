// Runs the fair test (D-119) from a local copy of the W3C's pages, with no network and no model.
//   git clone --depth 1 https://github.com/w3c/wcag-act-rules ../wcag-act-rules
//   pnpm eval:act ../wcag-act-rules [--save out.json]
import { guardContext, scanPageContent } from '@beacon/scanner';
import axe from 'axe-core';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { criteriaOf, scoreAct, type ActCase, type ActScore } from './act-score.ts';

const [folder, flag, saveTo] = process.argv.slice(2);
if (!folder) {
  console.error('usage: pnpm eval:act <folder of w3c/wcag-act-rules> [--save out.json]');
  process.exit(2);
}
const ROOT = resolve(folder, 'content-assets/wcag-act-rules');
const BASE = '/WAI/content-assets/wcag-act-rules/';
const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  css: 'text/css',
  js: 'text/javascript',
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  mp4: 'video/mp4',
  mp3: 'audio/mpeg',
  vtt: 'text/vtt',
};
const cases = (
  JSON.parse(readFileSync(join(ROOT, 'testcases.json'), 'utf8')) as { testcases: ActCase[] }
).testcases.filter((c) => new URL(c.url).pathname.endsWith('.html'));

const criterion = (tag: string) => {
  const m = /^wcag(\d)(\d)(\d+)$/.exec(tag);
  return m ? [`${m[1] ?? ''}.${m[2] ?? ''}.${m[3] ?? ''}`] : [];
};
const AXE = new Map(axe.getRules().map((r) => [r.ruleId, r.tags.flatMap(criterion)]));
/** What Tenji's own questions for a person are about. */
const OWN: Record<string, string[]> = {
  'page-language': ['3.1.1'],
  'alt-says-little': ['1.1.1'],
  'link-name-code': ['2.4.4'],
  'label-not-joined': ['1.3.1', '4.1.2'],
  'keyboard-loop': ['2.1.2'],
  'focus-hard-to-see': ['2.4.7'],
  'control-skipped': ['2.1.1'],
  'click-only': ['2.1.1'],
  'focus-order': ['2.4.3'],
  'wide-content': ['1.4.10'],
  'words-shortened': ['1.4.4', '1.4.10'],
};
// These two slow passes can only add answers about these criteria, so elsewhere they change no score.
const KEYBOARD = /^(2\.1\.|2\.4\.(3|7|11)$|3\.2\.1$)/;
const VIEWS = /^(1\.3\.4|1\.4\.(3|4|10|11|12)|2\.5\.8)$/;

const browser = await chromium.launch();
type Row = { case: ActCase; score: ActScore | null; problems: string[]; asked: string[] };
const rows: Row[] = [];
const queue = [...cases];
async function work(): Promise<void> {
  for (let c = queue.shift(); c; c = queue.shift()) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.route('**/*', (route) => {
      const { host, pathname } = new URL(route.request().url());
      const file = resolve(ROOT, `./${decodeURIComponent(pathname).replace(BASE, '')}`);
      const ours = host === 'www.w3.org' && file.startsWith(`${ROOT}/`);
      return ours && existsSync(file) && statSync(file).isFile()
        ? route.fulfill({
            contentType: TYPES[extname(file).slice(1)] ?? 'application/octet-stream',
            body: readFileSync(file),
          })
        : route.abort();
    });
    await guardContext(context, () => Promise.resolve(['93.184.215.14'])); // nothing is ever sent
    const about = criteriaOf(c);
    const page = await scanPageContent(context, c.url, {
      names: true,
      keyboard: about.some((x) => KEYBOARD.test(x)),
      views: about.some((x) => VIEWS.test(x)),
    }).catch(() => null);
    await context.close();
    const problems = page ? [...page.findings, ...page.reported].map((f) => f.engine_rule) : [];
    const asked = page ? page.undecided.map((u) => u.engine_rule) : [];
    const score = scoreAct(
      c,
      page && {
        problems: [
          ...page.findings.flatMap((f) => AXE.get(f.engine_rule) ?? []),
          ...page.reported.flatMap((r) => r.tags.flatMap(criterion)),
        ],
        asked: asked.flatMap((r) => OWN[r] ?? AXE.get(r) ?? []),
      },
    );
    rows.push({ case: c, score, problems: [...new Set(problems)], asked: [...new Set(asked)] });
  }
}
// Eight at once suits a machine with twelve cores.
await Promise.all(Array.from({ length: 8 }, work));
await browser.close();

const count = (list: Row[], s: ActScore) => list.filter((r) => r.score === s).length;
const line = (name: string, list: Row[]) => {
  const n = (s: ActScore) => count(list, s);
  const bad = n('found') + n('asked') + n('missed');
  const good = n('quiet') + n('flagged');
  return `| ${name} | ${String(n('found'))} | ${String(n('asked'))} | ${String(n('missed'))} | ${String(bad)} | ${String(n('flagged'))} | ${String(good)} |`;
};
const scored = rows.filter((r) => r.score);
console.log(
  `${String(rows.length)} pages, ${String(scored.length)} scored, ${String(count(rows, 'lost'))} could not be scanned\n`,
);
console.log('| Rule | Found | Put to a person | Missed | of | Good pages flagged | of |');
console.log('| ---- | ---- | ---- | ---- | ---- | ---- | ---- |');
console.log(line('**All**', scored));
for (const name of [...new Set(scored.map((r) => r.case.ruleName))].sort())
  console.log(
    line(
      name,
      scored.filter((r) => r.case.ruleName === name),
    ),
  );
if (flag === '--save' && saveTo) writeFileSync(saveTo, JSON.stringify(rows, null, 1));
