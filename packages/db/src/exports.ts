// Exports (FR-14, FR-16, D-053): the run's approved proposals for the exporter, and its outcome
// written back through the state machine. Callers pass a transaction that runs as the app role with
// app.org_id set. Writes are idempotent: a retried outcome finds nothing left to move.
import {
  parseProposal,
  transition,
  type ColourOp,
  type EditOp,
  type Proposal,
  type PullRequest,
  type Status,
} from '@beacon/core';
import type { TransactionSql } from 'postgres';
import { loadColourFix, type ColourJobInput, type FixJobInput } from './scans.ts';

export type ExportOutcome =
  | { status: 'pr_open'; branch: string; pr: PullRequest; proposalIds: string[] }
  | { status: 'apply_failed'; proposalIds: string[] };

type ProblemRow = {
  selector: string;
  html_snippet: string;
  url: string;
  served_html: string;
  rendered_html: string | null;
  visible_text: string;
};
/** One problem as the scan saw it: the element, and the page it is on. */
export type ScannedProblem = Pick<FixJobInput, 'page'> & {
  finding: { target: string; html: string };
};
const problemOf = (r: ProblemRow): ScannedProblem => ({
  finding: { target: r.selector, html: r.html_snippet },
  page: { url: r.url, served: r.served_html, rendered: r.rendered_html, text: r.visible_text },
});

/** Approved proposals of a run, in id order, with the engine rule the verifier re-checks. */
export async function loadApproved(
  tx: TransactionSql,
  runId: string,
): Promise<
  {
    proposal: Proposal;
    engineRule: string;
    version: number;
    siteUrl: string;
    /** Where the problem is, and its page as scanned: a component fix is checked against it (D-115). */
    scanned: ScannedProblem;
    /** Colour fixes only (FR-18). */
    colour?: ColourJobInput;
  }[]
> {
  const rows = await tx<
    ({
      payload: unknown;
      engine_rule: string | null;
      rule_id: string;
      version: number;
      cause_key: string | null;
      base_url: string;
    } & ProblemRow)[]
  >`
    select p.payload, f.engine_rule, f.rule_id, p.version, f.cause_key, s.base_url,
      f.selector, f.html_snippet, g.url, g.served_html, g.rendered_html, g.visible_text
    from proposals p join findings f on f.id = p.finding_id join pages g on g.id = f.page_id
      join scan_runs r on r.id = p.run_id join sites s on s.id = r.site_id
    where p.run_id = ${runId} and p.status = 'approved'
    order by p.id`;
  const approved = [];
  for (const r of rows)
    approved.push({
      proposal: parseProposal(r.payload),
      engineRule: r.engine_rule ?? r.rule_id,
      version: r.version,
      siteUrl: r.base_url,
      scanned: problemOf(r),
      ...(await loadColourFix(tx, { runId, causeKey: r.cause_key, ruleId: r.rule_id })),
    });
  return approved;
}

/** Moves each still-approved proposal to `to`, with a system event; already-moved ones are skipped. */
async function move(
  tx: TransactionSql,
  orgId: string,
  ids: string[],
  to: Status,
  at: string,
  reason?: string,
): Promise<void> {
  for (const id of ids) {
    const [p] = await tx<{ status: Status; version: number }[]>`
      select status, version from proposals where id = ${id} for update`;
    if (!p || p.status !== 'approved') continue;
    const { state, event } = transition({ id, status: p.status, version: p.version }, to, {
      actor: { type: 'system', id: null },
      at,
      ...(reason ? { reason } : {}),
    });
    await tx`update proposals set status = ${state.status}, version = ${state.version} where id = ${id}`;
    await tx`
      insert into proposal_events (org_id, proposal_id, from_status, to_status, actor_type, actor_id, reason)
      values (${orgId}, ${id}, ${event.from_status}, ${event.to_status}, ${event.actor_type},
        ${event.actor_id}, ${event.reason})`;
  }
}

export async function recordExport(
  tx: TransactionSql,
  {
    orgId,
    runId,
    outcome,
    at,
  }: { orgId: string; runId: string; outcome: ExportOutcome; at: string },
): Promise<void> {
  if (outcome.status === 'apply_failed') {
    await move(tx, orgId, outcome.proposalIds, 'apply_failed', at, 'the patch no longer applies');
    return;
  }
  const [run] = await tx<{ site_id: string }[]>`select site_id from scan_runs where id = ${runId}`;
  if (!run) throw new Error(`no run ${runId}`);
  await tx`
    insert into exports (org_id, site_id, kind, branch, pr_number, pr_url, proposal_ids, status)
    values (${orgId}, ${run.site_id}, 'pull_request', ${outcome.branch}, ${outcome.pr.number},
      ${outcome.pr.url}, ${outcome.proposalIds}::uuid[], 'pr_open')
    on conflict (site_id, branch) do nothing`;
  await move(tx, orgId, outcome.proposalIds, 'applied', at, `PR ${outcome.pr.url}`);
}

/** What undoing a fix needs: the fix, its status, and the PR it went into (FR-15, D-058). */
export async function loadUndo(
  tx: TransactionSql,
  proposalId: string,
): Promise<{
  proposal: Proposal;
  status: Status;
  runId: string;
  pr: { number: number; branch: string } | null;
} | null> {
  const [row] = await tx<{ payload: unknown; status: Status; run_id: string }[]>`
    select payload, status, run_id from proposals where id = ${proposalId}`;
  if (!row) return null;
  const [exp] = await tx<{ pr_number: number | null; branch: string }[]>`
    select pr_number, branch from exports
    where kind = 'pull_request' and ${proposalId} = any(proposal_ids) order by created_at desc limit 1`;
  return {
    proposal: parseProposal(row.payload),
    status: row.status,
    runId: row.run_id,
    pr: exp?.pr_number ? { number: exp.pr_number, branch: exp.branch } : null,
  };
}

/** Records an undone fix: reverted with the reviewer as actor, and a revert PR as an export. */
export async function recordUndo(
  tx: TransactionSql,
  input: {
    orgId: string;
    runId: string;
    proposalId: string;
    userId: string;
    at: string;
    revertPr?: { branch: string; pr: PullRequest };
  },
): Promise<void> {
  const [p] = await tx<{ status: Status; version: number }[]>`
    select status, version from proposals where id = ${input.proposalId} for update`;
  if (!p || (p.status !== 'applied' && p.status !== 'merged')) return;
  const { state, event } = transition(
    { id: input.proposalId, status: p.status, version: p.version },
    'reverted',
    { actor: { type: 'user', id: input.userId }, at: input.at, reason: 'undone by a reviewer' },
  );
  await tx`update proposals set status = ${state.status}, version = ${state.version} where id = ${input.proposalId}`;
  await tx`
    insert into proposal_events (org_id, proposal_id, from_status, to_status, actor_type, actor_id, reason)
    values (${input.orgId}, ${input.proposalId}, ${event.from_status}, ${event.to_status},
      ${event.actor_type}, ${event.actor_id}, ${event.reason})`;
  if (input.revertPr) {
    const [run] = await tx<
      { site_id: string }[]
    >`select site_id from scan_runs where id = ${input.runId}`;
    if (!run) throw new Error(`no run ${input.runId}`);
    await tx`
      insert into exports (org_id, site_id, kind, branch, pr_number, pr_url, proposal_ids, status)
      values (${input.orgId}, ${run.site_id}, 'revert_pull_request', ${input.revertPr.branch},
        ${input.revertPr.pr.number}, ${input.revertPr.pr.url}, ${[input.proposalId]}::uuid[], 'pr_open')
      on conflict (site_id, branch) do nothing`;
  }
}

/** A proposal a reviewer can edit (FR-24, D-061): its payload, edit ops and the engine rule. */
export async function loadEditable(
  tx: TransactionSql,
  proposalId: string,
): Promise<{
  proposal: Proposal;
  ops: (EditOp | ColourOp)[] | null;
  engineRule: string;
  siteUrl: string;
  scanned: ScannedProblem;
  colour?: ColourJobInput;
} | null> {
  const [r] = await tx<
    ({
      payload: unknown;
      edit_ops: (EditOp | ColourOp)[] | null;
      engine_rule: string | null;
      rule_id: string;
      run_id: string;
      cause_key: string | null;
      base_url: string;
    } & ProblemRow)[]
  >`
    select p.payload, p.edit_ops, f.engine_rule, f.rule_id, p.run_id, f.cause_key, s.base_url,
      f.selector, f.html_snippet, g.url, g.served_html, g.rendered_html, g.visible_text
    from proposals p join findings f on f.id = p.finding_id join pages g on g.id = f.page_id
      join scan_runs r on r.id = p.run_id join sites s on s.id = r.site_id
    where p.id = ${proposalId}`;
  if (!r) return null;
  return {
    proposal: parseProposal(r.payload),
    ops: r.edit_ops,
    engineRule: r.engine_rule ?? r.rule_id,
    siteUrl: r.base_url,
    scanned: problemOf(r),
    ...(await loadColourFix(tx, {
      runId: r.run_id,
      causeKey: r.cause_key,
      ruleId: r.rule_id,
    })),
  };
}
