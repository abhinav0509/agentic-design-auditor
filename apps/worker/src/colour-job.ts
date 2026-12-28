// The colour job (FR-18, D-099): one style sheet line and every faint text it colours become one
// proposal. Code works out the shade, so there is no model call. Anything it cannot place in the site's
// own files, or cannot check on every scanned page, makes no proposal and stays in the report.
import {
  applyColour,
  buildProposal,
  guardColour,
  nearestPassing,
  type BlobStore,
  type Clock,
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
  type Sql,
} from '@beacon/db';
import { fileFor, repoPathOf } from '@beacon/mapper';
import { verifyColour, type SiteFiles } from '@beacon/verifier';
import type { Browser } from 'playwright';
import { failure, sha } from './fix-job.ts';

type Site = { files: SiteFiles; commitSha: string; url?: string };
type Deps = { browser: Browser; clock: Clock; ids: IdGen; blobs?: BlobStore };

const plural = (n: number, one: string) => `${String(n)} ${one}${n === 1 ? '' : 's'}`;

function rationaleOf(texts: ColourJobInput['texts'], colour: string, alsoChanged: number | null) {
  const worst = texts.map((t) => t.colors).reduce((a, b) => (b.ratio < a.ratio ? b : a));
  const reach =
    alsoChanged === null
      ? 'Some pages differ on every load, so Tenji could not tell if other text changes colour too.'
      : alsoChanged === 0
        ? 'No other text on the scanned pages changes colour.'
        : `It also changes ${plural(alsoChanged, 'other text')} that was fine.`;
  return [
    `${worst.text} on ${worst.background} has a contrast of ${String(worst.ratio)} to 1. It needs ${String(worst.needed)} to 1.`,
    `${colour} is a shade of the same colour that reaches that.`,
    `One line of the style sheet colours ${plural(texts.length, 'text')} on ${plural(new Set(texts.map((t) => t.pageUrl)).size, 'page')}.`,
    reach,
    'Hover, focus and dark theme colours were not checked.',
  ].join(' ');
}

/** The proposal for one line, or null when it cannot be made and checked safely. */
export async function runColourJob(
  deps: Deps,
  { runId, site, job }: { runId: string; site: Site; job: ColourJobInput },
): Promise<{ proposal: Proposal; status: Status; findingId: string } | null> {
  const { cause, texts } = job;
  const [first] = texts;
  const path = repoPathOf(new URL(cause.sheet), site.url);
  const source = path !== undefined && Object.hasOwn(site.files, path) ? site.files[path] : null;
  if (!first || path === undefined || typeof source !== 'string') return null;

  // Every scanned page must be in the code, or a new problem could hide on the one that is not.
  const fileOf = new Map(job.pages.map((url) => [url, fileFor(site.files, url, site.url)]));
  const pages = [...fileOf.values()].filter((f) => f !== undefined);
  if (pages.length < fileOf.size) return null;

  // One value cannot stand in for several, such as a variable each section sets for itself.
  const text = first.colors.text;
  if (texts.some((t) => t.colors.text !== text)) return null;
  const colour = nearestPassing({
    text,
    backgrounds: texts.map((t) => t.colors.background),
    needed: Math.max(...texts.map((t) => t.colors.needed)),
    siteColors: source.match(/#[0-9a-f]{6}\b/gi) ?? [],
  });
  const after = colour === null ? null : applyColour(source, cause, colour);
  if (colour === null || after === null) return null;
  const baseHash = sha(source);
  const files = [{ path, before: source, after }];
  if (!guardColour({ baseHash, files, position: cause }).ok) return null;

  const v = await verifyColour(deps.browser, {
    files: site.files,
    pages,
    texts: texts.map((t) => ({ page: fileOf.get(t.pageUrl) ?? '', target: t.selector })),
    patch: { path, after },
  });
  if (v.status === 'unmapped') return null;

  const [picture] = v.pictures;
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
        title: 'Make faint text easier to read',
        rationale: rationaleOf(texts, colour, v.alsoChanged),
        after,
        pageUrls: job.pages,
        verification: v,
      },
    },
    deps,
  );
  return { ...built, findingId: first.findingId };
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
        if (made) await saveProposal(tx, { orgId, ...made });
        await finishFixJob(tx, { ...end, outcome: 'done' });
      });
    } catch (e) {
      console.error(e);
      await app((tx) => finishFixJob(tx, { ...end, ...failure(e) }));
    }
  }
}
