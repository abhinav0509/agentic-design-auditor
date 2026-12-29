// The fix step of a run (v1.0 §9.1 step 6, §9.2; FR-07, FR-08, NFR-03; D-039): claim each queued job,
// run the fix job on the stored page and the checkout, save its proposal and finish the job, then mark
// the run ready. The model runs outside any transaction; saving and finishing share one.
import type { FixerLimits, LlmClient } from '@beacon/agent';
import type { BlobStore, Clock, IdGen } from '@beacon/core';
import {
  agentPaused,
  asApp,
  claimFixJob,
  finishFixJob,
  loadFixJob,
  saveProposal,
  type Sql,
} from '@beacon/db';
import type { Finding } from '@beacon/scanner';
import type { SiteFiles } from '@beacon/verifier';
import type { Browser } from 'playwright';
import { runColourJobs } from './colour-job.ts';
import { endOf, failure, runFixJob } from './fix-job.ts';
import { runVagueLinks } from './vague-links.ts';

export type FixRunDeps = {
  sql: Sql;
  browser: Browser;
  llm: LlmClient;
  clock: Clock;
  ids: IdGen;
  limits?: FixerLimits;
  /** Where the verifier's crops go (FR-10); without it proposals carry no screenshot. */
  blobs?: BlobStore;
  /** Join vague links to a heading the page proves is theirs (FR-39). */
  links?: boolean;
};

export async function runFixJobs(
  deps: FixRunDeps,
  {
    orgId,
    runId,
    site,
  }: {
    orgId: string;
    runId: string;
    site: { files: SiteFiles; commitSha: string; url?: string };
  },
): Promise<void> {
  const app = <T>(fn: Parameters<typeof asApp<T>>[2]) => asApp(deps.sql, orgId, fn);
  for (;;) {
    // FR-28: a paused org claims nothing; queued jobs wait for the org to resume.
    if (await app((tx) => agentPaused(tx))) return;
    const job = await app((tx) => claimFixJob(tx, { runId }));
    if (!job) break;
    const attempt = job.attempts;
    try {
      const input = await app((tx) => loadFixJob(tx, { runId, fingerprint: job.fingerprint }));
      const result = await runFixJob(deps, {
        runId,
        site,
        page: input.page,
        finding: input.finding as Finding, // stored from the scanner's own Finding (D-038)
      });
      await app(async (tx) => {
        if (result.kind === 'proposal')
          await saveProposal(tx, {
            orgId,
            findingId: input.findingId,
            proposal: result.proposal,
            status: result.status,
            ...(result.announced ? { announced: result.announced } : {}),
            ...(result.fixer.kind === 'patch' ? { ops: result.fixer.ops } : {}),
          });
        // false: the lease ran out and another worker holds the job; the save above is idempotent.
        await finishFixJob(tx, {
          id: job.id,
          attempt,
          ...endOf(result),
        });
      });
    } catch (e) {
      console.error(e);
      await app((tx) => finishFixJob(tx, { id: job.id, attempt, ...failure(e) }));
    }
  }
  if (!(await runColourJobs(deps, { orgId, runId, site }))) return;
  if (deps.links && !(await runVagueLinks(deps, { orgId, runId, site }))) return;
  await app((tx) => tx`update scan_runs set status = 'ready' where id = ${runId}`);
}
