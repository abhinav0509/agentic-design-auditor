// The colour job (FR-18, D-099): one style sheet line and every faint text it colours become one
// proposal. Code works out the shade, so there is no model call. Anything it cannot place in the site's
// own files, or cannot check on every scanned page, makes no proposal and stays in the report.
import {
  applyColour,
  buildProposal,
  contrastRatio,
  guardColour,
  nearestPassing,
  type BlobStore,
  type Clock,
  type ColourOp,
  type IdGen,
  type Proposal,
  type Status,
} from '@beacon/core';
import {
  agentPaused,
  asApp,
  claimFixJob,
  finishFixJob,
  loadColourJob,
  saveProposal,
  type ColourJobInput,
  type Left,
  type Sql,
} from '@beacon/db';
import { fileFor, repoPathOf } from '@beacon/mapper';
import { verifyColour, type SiteFiles } from '@beacon/verifier';
import type { Browser } from 'playwright';
import { failure, sha } from './fix-job.ts';

type Site = { files: SiteFiles; commitSha: string; url?: string };
type Deps = { browser: Browser; clock: Clock; ids: IdGen; blobs?: BlobStore };

const plural = (n: number, one: string) => `${String(n)} ${one}${n === 1 ? '' : 's'}`;

type Made = { proposal: Proposal; status: Status; findingId: string; ops: [ColourOp] };

/** Why there is no fix, in words the report shows (D-098). */
export const leave = (note: string) => ({ left: { reason: 'declined', note } as const });
export const FAILED = leave('Tenji found a readable shade, but testing it showed another problem.');
export const TITLE = 'Make faint text easier to read';

/** The nearest shade every text of the line can be read in, or why there is none. */
export function shadeFor(
  texts: ColourJobInput['texts'],
  siteColors: string[],
): { colour: string } | { left: Left } {
  // One value cannot stand in for several, such as a variable each section sets for itself.
  const text = texts[0]?.colors.text;
  if (text === undefined || texts.some((t) => t.colors.text !== text))
    return leave('One line gives this text different colours in different places.');
  const colour = nearestPassing({
    text,
    backgrounds: texts.map((t) => t.colors.background),
    needed: Math.max(...texts.map((t) => t.colors.needed)),
    siteColors,
    haze: Math.max(...texts.map((t) => t.colors.haze ?? 0)),
  });
  return colour === null
    ? leave('No shade of this colour can be read on every background it sits on.')
    : { colour };
}

export function rationaleOf({
  texts,
  colour,
  alsoChanged,
  chosen = false,
  checked,
}: {
  texts: ColourJobInput['texts'];
  colour: string;
  alsoChanged: number | null;
  /** A reviewer typed the colour. */
  chosen?: boolean;
  /** How many pages it was tested on, when that is not all of them. */
  checked?: number;
}) {
  const pages =
    checked === undefined ? 'the scanned pages' : `the ${plural(checked, 'page')} it was tested on`;
  const least = Math.min(...texts.map((t) => contrastRatio(colour, t.colors.background)));
  const worst = texts.map((t) => t.colors).reduce((a, b) => (b.ratio < a.ratio ? b : a));
  const reach =
    alsoChanged === null
      ? 'Some pages differ on every load, so Tenji could not tell if other text changes colour too.'
      : alsoChanged === 0
        ? `No other text on ${pages} changes colour.`
        : `It also changes ${plural(alsoChanged, 'other text')} that was fine.`;
  return [
    `${worst.text} on ${worst.background} has a contrast of ${String(worst.ratio)} to 1. It needs ${String(worst.needed)} to 1.`,
    chosen
      ? `A reviewer chose ${colour}. Its contrast is at least ${String(Math.floor(least * 100) / 100)} to 1.`
      : `${colour} is a shade of the same colour that reaches that.`,
    `One line of the style sheet colours ${plural(texts.length, 'text')} on ${plural(new Set(texts.map((t) => t.pageUrl)).size, 'page')}.`,
    reach,
    'Hover, focus and dark theme colours were not checked.',
  ].join(' ');
}

/**
 * The proposal for one line, or why it cannot be made and checked safely. `chosen` is a reviewer's
 * own colour (FR-24): it replaces the suggestion and goes through the same checks.
 */
export async function runColourJob(
  deps: Deps,
  { runId, site, job, chosen }: { runId: string; site: Site; job: ColourJobInput; chosen?: string },
): Promise<Made | { left: Left }> {
  const { cause, texts } = job;
  const [first] = texts;
  const path = repoPathOf(new URL(cause.sheet), site.url);
  const source = path !== undefined && Object.hasOwn(site.files, path) ? site.files[path] : null;
  if (!first || path === undefined || typeof source !== 'string')
    return leave('The style sheet is not in the site’s code.');

  // Every scanned page must be in the code, or a new problem could hide on the one that is not.
  const fileOf = new Map(job.pages.map((url) => [url, fileFor(site.files, url, site.url)]));
  const pages = [...fileOf.values()].filter((f) => f !== undefined);
  if (pages.length < fileOf.size)
    return leave(
      'A scanned page is not in the site’s code, so the change could not be checked there.',
    );

  const shade = chosen
    ? { colour: chosen }
    : shadeFor(texts, source.match(/#[0-9a-f]{6}\b/gi) ?? []);
  if ('left' in shade) return shade;
  const { colour } = shade;
  const differs = leave('The style sheet in the site’s code differs from the live one.');
  const after = applyColour(source, cause, colour);
  if (after === null) return differs;
  const baseHash = sha(source);
  const files = [{ path, before: source, after }];
  if (!guardColour({ baseHash, files, position: cause }).ok) return differs;

  const v = await verifyColour(deps.browser, {
    files: site.files,
    pages,
    texts: texts.map((t) => ({ page: fileOf.get(t.pageUrl) ?? '', target: t.selector })),
    patch: { path, after },
  });
  if (v.status === 'unmapped') return { left: { reason: 'unmapped' } };

  // The card names the first text's colours, so the pictures must show that text.
  const picture = v.pictures.find((p) => p.page === fileOf.get(first.pageUrl));
  const keep = async (png: Uint8Array | undefined) =>
    png && deps.blobs ? deps.blobs.put(png, 'image/png') : null;
  const built = buildProposal(
    {
      runId,
      agent: { name: 'beacon-colour', version: '1' },
      finding: {
        ruleId: 'color-contrast',
        impact: 'serious',
        selector: first.selector,
        pageUrl: first.pageUrl,
      },
      file: { path, source, baseHash, commitSha: site.commitSha },
      context: {
        pageUrl: first.pageUrl,
        insideForm: false,
        decorativeAgreed: false,
        visualDiffRatio: v.visualDiffRatio,
      },
      screenshots: { before: await keep(picture?.before), after: await keep(picture?.after) },
      result: {
        kind: 'colour',
        title: TITLE,
        rationale: rationaleOf({
          texts,
          colour,
          alsoChanged: v.alsoChanged,
          chosen: chosen !== undefined,
        }),
        after,
        pageUrls: job.pages,
        verification: v,
      },
    },
    deps,
  );
  return { ...built, findingId: first.findingId, ops: [{ op: 'set_colour', value: colour }] };
}

/** Runs a run's colour jobs, one at a time. False when the org is paused (FR-28). */
export async function runColourJobs(
  deps: Deps & { sql: Sql },
  { orgId, runId, site }: { orgId: string; runId: string; site: Site },
): Promise<boolean> {
  const app = <T>(fn: Parameters<typeof asApp<T>>[2]) => asApp(deps.sql, orgId, fn);
  for (;;) {
    if (await app((tx) => agentPaused(tx))) return false;
    const claimed = await app((tx) => claimFixJob(tx, { runId, colour: true }));
    if (!claimed) return true;
    const end = { id: claimed.id, attempt: claimed.attempts };
    try {
      // A colour job's fingerprint is its line (D-095).
      const job = await app((tx) => loadColourJob(tx, { runId, causeKey: claimed.fingerprint }));
      const made = await runColourJob(deps, { runId, site, job });
      await app(async (tx) => {
        if ('proposal' in made) await saveProposal(tx, { orgId, ...made });
        // The refused proposal is kept as a record, but nobody sees it, so the report must say why.
        const { left } =
          'left' in made
            ? made
            : made.status === 'failed_verification'
              ? FAILED
              : { left: undefined };
        await finishFixJob(tx, {
          ...end,
          outcome: 'done',
          left,
        });
      });
    } catch (e) {
      console.error(e);
      await app((tx) => finishFixJob(tx, { ...end, ...failure(e) }));
    }
  }
}
