// Colour fixes from the address alone (FR-18, D-101): there is no code, so each fix is made and checked
// on the scan's copy of the pages. The copy holds the site's style sheets in one block (D-091). Served
// as a file of its own, that block gets the same line finder, guard and verifier as a real style sheet.
import { applyColour, guardColour, type BlobStore } from '@beacon/core';
import {
  agentPaused,
  asApp,
  claimFixJob,
  finishFixJob,
  loadColourJob,
  loadRenderedPages,
  mostUsedColourJobs,
  savePreview,
  type ColourJobInput,
  type FixPreviewRow,
  type Left,
  type Sql,
} from '@beacon/db';
import { watchColours } from '@beacon/scanner';
import { verifyColour, withCheckoutPage, type SiteFiles } from '@beacon/verifier';
import type { Browser } from 'playwright';
import { leave, rationaleOf, shadeFor, TITLE } from './colour-job.ts';
import { failure, pageFile, sha } from './fix-job.ts';

type Deps = { sql: Sql; browser: Browser; blobs: BlobStore };
type Copy = { file: string; sheet: string | null };

/** The block the scanner adds to a copy: its tag is the only one with no line break inside. */
const BLOCK = /<style>\n([\s\S]*?)\n<\/style><\/head>/;
const UNMAPPED = { left: { reason: 'unmapped' } } as const;

/** Every copied page, with its block of styles as a file. Pages with the same styles share one. */
function checkoutOf(pages: { url: string; rendered: string | null }[]) {
  const files: SiteFiles = {};
  const copies = new Map<string, Copy>();
  for (const { url, rendered } of pages) {
    if (rendered === null) continue;
    const file = pageFile(url);
    const css = BLOCK.exec(rendered)?.[1];
    const sheet = css === undefined ? null : `tenji-copy-${sha(css).slice(-12)}.css`;
    if (css !== undefined && sheet !== null) files[sheet] = css;
    files[file] =
      sheet === null
        ? rendered
        : rendered.replace(BLOCK, () => `<link rel="stylesheet" href="/${sheet}"></head>`);
    copies.set(url, { file, sheet });
  }
  return { files, copies };
}

/** The style sheet's colours: the browser writes them as rgb() in the copy. */
const coloursIn = (css: string) =>
  [...css.matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)].map(
    ([, ...rgb]) => `#${rgb.map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`,
  );

async function previewColour(
  deps: Deps,
  job: ColourJobInput,
  { files, copies }: ReturnType<typeof checkoutOf>,
): Promise<{ left: Left } | { preview: FixPreviewRow }> {
  const { cause, texts } = job;
  const groups = new Map<string, { page: string; target: string }[]>();
  for (const t of texts) {
    const copy = copies.get(t.pageUrl);
    if (!copy) return leave('A page was too big to copy, so the change could not be tested.');
    if (copy.sheet === null) return UNMAPPED;
    const group = groups.get(copy.sheet) ?? [];
    group.push({ page: copy.file, target: t.selector });
    groups.set(copy.sheet, group);
  }
  const cssOf = (sheet: string) => String(files[sheet]);
  const shade = shadeFor(texts, [...groups.keys()].map(cssOf).flatMap(coloursIn));
  if ('left' in shade) return shade;
  const { colour } = shade;

  const pictures: { page: string; before: Uint8Array; after: Uint8Array }[] = [];
  let checked = 0;
  let alsoChanged: number | null = 0;
  for (const [sheet, targets] of groups) {
    // The line sits elsewhere in the copy, so it is found again there. Looking from one text is enough:
    // the verifier refuses the change if any other text stays faint.
    const [first] = targets;
    if (!first) return UNMAPPED;
    const { page, target } = first;
    const found = await withCheckoutPage(deps.browser, files, page, watchColours, (_p, find) =>
      find([target]),
    );
    const line = found.get(target);
    if (!line || !('sheet' in line)) return UNMAPPED;
    const before = cssOf(sheet);
    const after = applyColour(before, line, colour);
    const change = { path: sheet, before, after: after ?? before };
    if (!guardColour({ baseHash: sha(before), files: [change], position: line }).ok)
      return UNMAPPED;

    const v = await verifyColour(deps.browser, {
      files,
      pages: [...copies.values()].filter((c) => c.sheet === sheet).map((c) => c.file),
      texts: targets,
      patch: { path: sheet, after: change.after },
    });
    if (v.status === 'unmapped') return UNMAPPED;
    if (v.status === 'failed')
      return leave('Tenji found a readable shade, but testing it showed another problem.');
    checked += v.pages.length;
    alsoChanged =
      alsoChanged === null || v.alsoChanged === null ? null : alsoChanged + v.alsoChanged;
    pictures.push(...v.pictures);
  }

  const picture = pictures.find((p) => p.page === copies.get(texts[0]?.pageUrl ?? '')?.file);
  const keep = async (png: Uint8Array | undefined) =>
    png ? deps.blobs.put(png, 'image/png') : null;
  const where = `${new URL(cause.sheet).pathname.slice(1)}, line ${String(cause.range.startLine + 1)}`;
  return {
    preview: {
      ruleId: 'color-contrast',
      title: TITLE,
      rationale: rationaleOf({
        texts,
        colour,
        alsoChanged,
        ...(checked < job.pages.length ? { checked } : {}),
      }),
      before: `${where}\ncolor: ${cause.value};`,
      after: `${where}\ncolor: ${colour};`,
      announcedBefore: null,
      announcedAfter: null,
      verified: true,
      crop: await keep(picture?.after),
      colour: { after: colour, beforeCrop: await keep(picture?.before) },
    },
  };
}

/**
 * Runs a run's colour jobs, one at a time; with `max`, only the lines behind the most faint text.
 * False when the org is paused (FR-28).
 */
export async function previewColours(
  deps: Deps,
  { orgId, runId, max }: { orgId: string; runId: string; max?: number | undefined },
): Promise<boolean> {
  const app = <T>(fn: Parameters<typeof asApp<T>>[2]) => asApp(deps.sql, orgId, fn);
  const only =
    max === undefined ? undefined : await app((tx) => mostUsedColourJobs(tx, { runId, max }));
  let checkout: ReturnType<typeof checkoutOf> | undefined;
  for (;;) {
    if (await app((tx) => agentPaused(tx))) return false;
    const claimed = await app((tx) =>
      claimFixJob(tx, { runId, colour: true, ...(only ? { only } : {}) }),
    );
    if (!claimed) return true;
    const end = { id: claimed.id, attempt: claimed.attempts };
    try {
      checkout ??= checkoutOf(await app((tx) => loadRenderedPages(tx, runId)));
      const job = await app((tx) => loadColourJob(tx, { runId, causeKey: claimed.fingerprint }));
      const made = await previewColour(deps, job, checkout);
      await app(async (tx) => {
        if ('preview' in made)
          await savePreview(tx, {
            orgId,
            runId,
            findingId: job.texts[0]?.findingId ?? '',
            preview: made.preview,
          });
        await finishFixJob(tx, {
          ...end,
          outcome: 'done',
          ...('left' in made ? { left: made.left } : {}),
        });
      });
    } catch (e) {
      console.error(e);
      await app((tx) => finishFixJob(tx, { ...end, ...failure(e) }));
    }
  }
}
