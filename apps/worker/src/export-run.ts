// Export a run (FR-14, FR-25, D-053): the run's approved proposals through the exporter (D-040),
// with every proposal's finding re-verified on the batch's combined change against a fresh checkout
// of the default branch head, then the outcome written back through the state machine.
import { isComponent, type Clock, type GitProvider } from '@beacon/core';
import { agentPaused, asApp, loadApproved, recordExport, type Sql } from '@beacon/db';
import { exportBatch, type ExportResult } from '@beacon/exporter';
import { fileFor } from '@beacon/mapper';
import { verify, verifyColour, type SiteFiles } from '@beacon/verifier';
import type { Browser } from 'playwright';
import { placeOf } from './built-site.ts';

export async function exportRun(
  deps: {
    sql: Sql;
    browser: Browser;
    git: GitProvider;
    /** The files of a commit (GitHub: `checkout`); nothing in them is ever run (D-008). */
    checkout: (sha: string) => Promise<SiteFiles>;
    clock: Clock;
  },
  { orgId, runId }: { orgId: string; runId: string },
): Promise<ExportResult | { status: 'nothing_to_export' } | { status: 'paused' }> {
  // FR-28: a paused org exports nothing, and GitHub is not touched.
  if (await asApp(deps.sql, orgId, (tx) => agentPaused(tx))) return { status: 'paused' };
  const approved = await asApp(deps.sql, orgId, (tx) => loadApproved(tx, runId));
  if (approved.length === 0) return { status: 'nothing_to_export' };

  const result = await exportBatch(
    {
      git: deps.git,
      // FR-25: the batch as a whole. Each finding must be fixed, with nothing new, on the combined files.
      verify: async (changed) => {
        const head = await deps.git.headSha(await deps.git.defaultBranch());
        if (head === null) return { ok: false };
        const base = await deps.checkout(head);
        const combined: SiteFiles = { ...base };
        for (const f of changed) combined[f.path] = f.content;
        for (const { proposal, engineRule, colour, siteUrl, scanned } of approved) {
          const path = proposal.target.file;
          const after = combined[path];
          if (typeof after !== 'string') return { ok: false };
          if (colour) {
            const page = (url: string) => fileFor(base, url, siteUrl) ?? '';
            const pages = colour.pages.map(page);
            if (pages.includes('')) return { ok: false };
            const v = await verifyColour(deps.browser, {
              files: base,
              pages,
              texts: colour.texts.map((t) => ({ page: page(t.pageUrl), target: t.selector })),
              patch: { path, after },
            });
            if (v.status !== 'passed') return { ok: false };
            continue;
          }
          if (isComponent(path)) {
            // The fix was tested on a copy of the page. The new code cannot be run (D-008), so what is
            // checked here is that the code as it is now still draws that element from that file.
            const place = placeOf({ files: base, siteUrl, ...scanned });
            if (!place.ok || place.line.file !== path) return { ok: false };
            continue;
          }
          const v = await verify(deps.browser, {
            files: base,
            page: path,
            finding: { engine_rule: engineRule, target: proposal.target.selector },
            patch: { path, after },
          });
          if (v.status !== 'passed') return { ok: false };
        }
        return { ok: true };
      },
    },
    {
      runId,
      proposals: approved.map((a) => a.proposal),
      colours: new Map(
        approved.flatMap((a) =>
          a.colour ? [[a.proposal.proposal_id, a.colour.cause] as const] : [],
        ),
      ),
    },
  );

  const at = deps.clock.now().toISOString();
  const ids = approved.map((a) => a.proposal.proposal_id);
  if (result.status === 'pr_open')
    await asApp(deps.sql, orgId, (tx) =>
      recordExport(tx, {
        orgId,
        runId,
        outcome: { status: 'pr_open', branch: result.branch, pr: result.pr, proposalIds: ids },
        at,
      }),
    );
  if (result.status === 'apply_failed')
    await asApp(deps.sql, orgId, (tx) =>
      recordExport(tx, {
        orgId,
        runId,
        outcome: { status: 'apply_failed', proposalIds: result.proposalIds },
        at,
      }),
    );
  return result;
}
