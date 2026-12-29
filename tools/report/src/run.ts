// The operator report run (D-045): the prospect's org, site and run under RLS, the scan step with
// crops, the run marked ready, and a 14-day share link (FR-27, FR-29, D-041).
import type { LlmClient } from '@beacon/agent';
import type { BlobStore, Clock, IdGen } from '@beacon/core';
import { CHECKS_VERSION } from '@beacon/scanner';
import type { SiteFiles } from '@beacon/verifier';
import { asApp, createReportLink, type Sql } from '@beacon/db';
import { previewFixes, runFixJobs, scanRun } from '@beacon/worker';
import axe from 'axe-core';
import type { BrowserContext } from 'playwright';
import type { ReportPlan } from './plan.ts';

export type RunReportDeps = {
  sql: Sql;
  context: BrowserContext;
  blobs: BlobStore;
  clock: Clock;
  /** A new unguessable link token (32+ URL-safe characters). */
  token: () => string;
  /** The agent review (D-048), when the plan asks for it. */
  reviewer?: { llm: LlmClient };
  /** The fix preview step (D-056): the fixes Beacon would make, from the URL alone. */
  preview?: { llm: LlmClient; ids: IdGen; /** At most this many fixes (FR-32). */ max?: number };
  /**
   * Colours for faint text (FR-18): finds the lines behind it and suggests a colour for each. The
   * app and the command line turn it on (D-102).
   */
  colours?: boolean;
  /** Walk each page with the Tab key too (FR-36), report only. */
  keyboard?: boolean;
  /** Look at each page on a small screen, with large text and in the dark theme too (FR-37). */
  views?: boolean;
  /** Fix links and buttons with no name (FR-38). The app and the command line turn it on (D-106). */
  names?: boolean;
  /** Join vague links to a heading the page proves is theirs (FR-39). The app and the command line turn it on (D-108). */
  links?: boolean;
  /** The fix step (D-054): the fixer on the checkout of the repo that serves the site. */
  fix?: {
    llm: LlmClient;
    ids: IdGen;
    files: SiteFiles;
    commitSha: string;
    repoFullName: string;
    defaultBranch: string;
  };
};

const LINK_DAYS = 14;

export async function runReport(
  deps: RunReportDeps,
  plan: ReportPlan,
): Promise<{ path: string; expiresAt: Date }> {
  const { sql } = deps;
  const orgId = plan.orgId;
  const { runId, siteId } = await asApp(sql, orgId, async (tx) => {
    await tx`
      insert into organizations (id, name) values (${orgId}, ${new URL(plan.siteUrl).host})
      on conflict (id) do nothing`;
    const [found] = await tx<{ id: string }[]>`
      select id from sites where base_url = ${plan.siteUrl} and deleted_at is null limit 1`;
    const siteId =
      found?.id ??
      (
        await tx<{ id: string }[]>`
          insert into sites (org_id, base_url) values (${orgId}, ${plan.siteUrl}) returning id`
      )[0]?.id;
    if (siteId === undefined) throw new Error('site not created');
    // A report run has no repo: no commit, agent or model. The engine version is real.
    const [run] = await tx<{ id: string }[]>`
      insert into scan_runs (org_id, site_id, status, base_commit_sha, agent_version, prompt_version,
        model_name, budget, engine_version, started_at, requested_by)
      values (${orgId}, ${siteId}, 'scanning', ${deps.fix?.commitSha ?? 'none'}, ${CHECKS_VERSION}, 'none', 'none', '{}',
        ${`axe-core-${axe.version}`}, ${deps.clock.now()}, ${plan.requestedBy})
      returning id`;
    if (!run) throw new Error('run not created');
    return { runId: run.id, siteId };
  });

  const reviewer = plan.agentReview ? deps.reviewer : undefined;
  if (plan.agentReview && !reviewer)
    throw new Error('the plan asks for the agent review but no model was given');
  await scanRun(
    {
      sql,
      context: deps.context,
      blobs: deps.blobs,
      ...(reviewer ? { reviewer } : {}),
      causes: deps.colours === true,
      keyboard: deps.keyboard === true,
      views: deps.views === true,
      names: deps.names === true,
    },
    { orgId, runId, urls: plan.urls },
  );

  if (deps.preview) {
    const browser = deps.context.browser();
    if (!browser) throw new Error('the preview step needs the browser behind the context');
    await previewFixes(
      {
        sql,
        browser,
        llm: deps.preview.llm,
        clock: deps.clock,
        ids: deps.preview.ids,
        blobs: deps.blobs,
        // Three at once fits 1 vCPU and 2 GiB on Cloud Run (D-081); one at a time took ~40 s a fix.
        concurrency: 3,
        colours: deps.colours === true,
        links: deps.links === true,
        ...(deps.preview.max === undefined ? {} : { max: deps.preview.max }),
      },
      { orgId, runId },
    );
  }

  if (deps.fix) {
    const { fix } = deps;
    const browser = deps.context.browser();
    if (!browser) throw new Error('the fix step needs the browser behind the context');
    // The repo that serves the site (D-054); a reference to where the token lives, never the token.
    await asApp(sql, orgId, async (tx) => {
      const [known] = await tx`select 1 from site_connections where site_id = ${siteId}`;
      if (!known)
        await tx`
          insert into site_connections (org_id, site_id, provider, installation_ref, repo_full_name,
            default_branch)
          values (${orgId}, ${siteId}, 'github', 'env:GITHUB_TOKEN', ${fix.repoFullName},
            ${fix.defaultBranch})`;
    });
    await runFixJobs(
      {
        sql,
        browser,
        llm: fix.llm,
        clock: deps.clock,
        ids: fix.ids,
        blobs: deps.blobs,
        links: deps.links === true,
      },
      { orgId, runId, site: { files: fix.files, commitSha: fix.commitSha, url: plan.siteUrl } },
    );
  }

  const now = deps.clock.now();
  const expiresAt = new Date(now.getTime() + LINK_DAYS * 24 * 60 * 60 * 1000);
  const token = deps.token();
  await asApp(sql, orgId, async (tx) => {
    await tx`update scan_runs set status = 'ready', finished_at = ${now} where id = ${runId}`;
    await createReportLink(tx, { orgId, runId, token, expiresAt });
  });
  return { path: `/r/${token}`, expiresAt };
}
