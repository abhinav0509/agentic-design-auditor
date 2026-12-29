// Fix previews from the URL alone (FR-29, D-056): the URL-only report shows the fix Beacon would make
// for each fixable finding, without the client's code. Each fix job runs on a one-page "checkout"
// built from the live page: the HTML as served (or as rendered, FR-33), and the scan's crop of an image under that image's
// path, so the fixer can see it. The verifier checks the fix on that copy. Nothing is a proposal:
// applying a fix needs the site's code, which comes after the client agrees (repo access).
import type { FixerLimits, LlmClient } from '@beacon/agent';
import type { BlobStore, Clock, IdGen } from '@beacon/core';
import {
  agentPaused,
  asApp,
  claimFixJob,
  finishFixJob,
  loadFixJob,
  savePreview,
  type Sql,
} from '@beacon/db';
import { mapFinding, repoPathOf } from '@beacon/mapper';
import type { Finding } from '@beacon/scanner';
import type { SiteFiles } from '@beacon/verifier';
import { createHash } from 'node:crypto';
import type { Browser } from 'playwright';
import { previewColours } from './colour-preview.ts';
import { endOf, failure, leftOf, pageFile, runFixJob } from './fix-job.ts';
import { runVagueLinks } from './vague-links.ts';

/**
 * The copy a fix is made on: the HTML as served when the element is in it, else the page as
 * rendered, for a client-rendered site whose served HTML is an empty shell (FR-33, D-091).
 */
function copyOf(
  page: { url: string; served: string; rendered?: string | null },
  finding: { target: string; html: string },
): string {
  const found = (html: string) =>
    mapFinding({ files: { [pageFile(page.url)]: html }, pageUrl: page.url, served: html, finding })
      .mapped;
  return page.rendered && !found(page.served) && found(page.rendered) ? page.rendered : page.served;
}

/**
 * The changed lines of a one-hunk diff: what the element is now and what the fix makes it. On the
 * rendered copy each start tag ends its line just before its `>` (D-091), so a changed line is
 * whatever came before, then the tag: keep the tag, closed.
 */
function beforeAfter(diff: string, rendered: boolean): { before: string; after: string } {
  const lines = diff.split('\n');
  const tag = (l: string) => (rendered ? `${l.slice(Math.max(0, l.lastIndexOf('<')))}>` : l);
  const pick = (sign: string) =>
    lines
      .filter((l) => l.startsWith(sign) && !l.startsWith(`${sign}${sign}${sign}`))
      .map((l) => tag(l.slice(1)))
      .join('\n');
  return { before: pick('-'), after: pick('+') };
}

export async function previewFixes(
  deps: {
    sql: Sql;
    browser: Browser;
    llm: LlmClient;
    clock: Clock;
    ids: IdGen;
    blobs: BlobStore;
    limits?: FixerLimits;
    /** Fix jobs at once; the queue's skip-locked claim keeps workers off each other's jobs. */
    concurrency?: number;
    /**
     * Try at most this many fixes, one per rule, most severe first (FR-32, D-090). The other jobs
     * stay queued: they wait for the site's code.
     */
    max?: number;
    /** Suggest colours for faint text too (FR-18). They do not count towards `max` kinds. */
    colours?: boolean;
    /** Join vague links to a heading the page proves is theirs (FR-39). Advice, so outside `max`. */
    links?: boolean;
  },
  { orgId, runId }: { orgId: string; runId: string },
): Promise<void> {
  const app = <T>(fn: Parameters<typeof asApp<T>>[2]) => asApp(deps.sql, orgId, fn);
  const max = deps.max;
  // The first job of each rule, most severe rules first, then in the order the scan found them.
  const only =
    max === undefined
      ? undefined
      : await asApp(deps.sql, orgId, async (tx) =>
          (
            await tx<{ fingerprint: string }[]>`
              select fingerprint from (
                select distinct on (f.rule_id) j.fingerprint, f.impact, j.created_at, j.id
                from fix_jobs j
                join findings f on f.run_id = j.run_id and f.fingerprint = j.fingerprint
                where j.run_id = ${runId}
                order by f.rule_id,
                  array_position(array['critical', 'serious', 'moderate', 'minor'], f.impact),
                  j.created_at, j.id
              ) first_of_each_rule
              order by array_position(array['critical', 'serious', 'moderate', 'minor'], impact)
                nulls last, created_at, id
              limit ${max}`
          ).map((r) => r.fingerprint),
        );
  /** Claims and runs jobs until the queue is empty (true) or the org is paused (false). */
  const worker = async (): Promise<boolean> => {
    for (;;) {
      // FR-28: a paused org claims nothing; queued jobs wait for the org to resume.
      if (await app((tx) => agentPaused(tx))) return false;
      const job = await app((tx) => claimFixJob(tx, { runId, ...(only ? { only } : {}) }));
      if (!job) return true;
      const attempt = job.attempts;
      try {
        const input = await app((tx) => loadFixJob(tx, { runId, fingerprint: job.fingerprint }));
        const [stored] = await app(
          (tx) =>
            tx<{ crop: string | null }[]>`
          select evidence->>'crop' as crop from findings where id = ${input.findingId}`,
        );
        const html = copyOf(input.page, input.finding);
        const files: SiteFiles = { [pageFile(input.page.url)]: html };
        // The fixer sees an image through the scan's crop of it on the live page.
        const src = /\ssrc="([^"]*)"/.exec(input.finding.html)?.[1]?.replaceAll('&amp;', '&');
        const crop = stored?.crop ? await deps.blobs.get(stored.crop) : null;
        const imagePath = src === undefined ? undefined : repoPathOf(new URL(src, input.page.url));
        if (crop && imagePath) files[imagePath] = crop;

        const result = await runFixJob(deps, {
          runId,
          // The copy's hash stands in for a commit: the content the fix was made against.
          site: { files, commitSha: createHash('sha1').update(html).digest('hex') },
          page: { ...input.page, served: html },
          finding: input.finding as Finding,
        });
        await app(async (tx) => {
          if (result.kind === 'proposal' && result.proposal.change) {
            const p = result.proposal;
            await savePreview(tx, {
              orgId,
              runId,
              findingId: input.findingId,
              preview: {
                ruleId: p.rule.id,
                title: p.title,
                rationale: p.rationale,
                ...beforeAfter(p.change.diff, html !== input.page.served),
                announcedBefore: result.announced?.before ?? null,
                announcedAfter: result.announced?.after ?? null,
                verified: result.status === 'pending',
                // The scan's shot shows the element in its page; the fix itself changes no pixels (D-083).
                crop: stored?.crop ?? p.evidence.after_screenshot,
              },
            });
          }
          await finishFixJob(tx, {
            id: job.id,
            attempt,
            ...endOf(result),
            left: leftOf(result),
          });
        });
      } catch (e) {
        // The job is retried once, then failed (D-039).
        console.error(e);
        await app((tx) => finishFixJob(tx, { id: job.id, attempt, ...failure(e) }));
      }
    }
  };
  const finished = await Promise.all(Array.from({ length: deps.concurrency ?? 1 }, worker));
  if (finished.includes(false)) return; // a paused run stays unfinished until the org resumes
  if (deps.colours && !(await previewColours(deps, { orgId, runId, max }))) return;
  if (deps.links && !(await runVagueLinks(deps, { orgId, runId }))) return;
  await app((tx) => tx`update scan_runs set status = 'ready' where id = ${runId}`);
}
