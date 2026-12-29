// Edit then approve (FR-24, addendum 1.1, D-061): a reviewer's edited value is re-applied to the file
// at the proposal's base commit and goes back through the guard, the verifier and the risk
// classifier. Only a revision that passes them all is approved, as a new proposal that supersedes
// the old one; otherwise the reviewer gets the reason and the old proposal stays as it was.
import {
  applyEditOps,
  buildProposal,
  DomainError,
  isComponent,
  isPlainColour,
  reviseEdit,
  type BlobStore,
  type Clock,
  type EditOp,
  type GuardReason,
  type IdGen,
  type ValueEdit,
} from '@beacon/core';
import { asApp, editApproveProposal, loadEditable, type Sql } from '@beacon/db';
import { verify, type SiteFiles } from '@beacon/verifier';
import type { Browser } from 'playwright';
import { onPage, placeOf } from './built-site.ts';
import { runColourJob } from './colour-job.ts';
import { insideForm, sha } from './fix-job.ts';

export type EditResult =
  | { status: 'approved'; revisionId: string }
  | { status: 'blocked'; reasons: GuardReason[] }
  /** A colour fix takes a plain six-digit code only (FR-18). */
  | { status: 'not_a_colour' }
  | { status: 'failed_verification' };

export async function editAndApprove(
  deps: {
    sql: Sql;
    browser: Browser;
    /** The files of a commit; nothing in them is ever run (D-008). */
    checkout: (sha: string) => Promise<SiteFiles>;
    clock: Clock;
    ids: IdGen;
    /** Keeps the new pictures of a colour fix. */
    blobs?: BlobStore;
  },
  input: {
    orgId: string;
    proposalId: string;
    userId: string;
    key: string;
    expectedVersion: number;
    edits: ValueEdit[];
  },
): Promise<EditResult> {
  const { orgId, proposalId } = input;
  const stored = await asApp(deps.sql, orgId, (tx) => loadEditable(tx, proposalId));
  if (!stored) throw new DomainError('NOT_FOUND', `no proposal ${proposalId}`);
  const { proposal: p, engineRule, colour: job } = stored;
  if (p.kind !== 'patch' || !stored.ops)
    throw new DomainError('INVALID_EDIT', 'only a patch can be edited');

  // The edit applies to the file the proposal was made against, unchanged since (addendum 1.2).
  const path = p.target.file;
  const files = await deps.checkout(p.base.commit_sha);
  const source = files[path];
  if (typeof source !== 'string' || sha(source) !== p.base.content_hash)
    throw new DomainError('STALE_PROPOSAL', `${path} changed since the proposal was made`);

  const approve = async (revision: Parameters<typeof editApproveProposal>[1]['revision']) => {
    const { revisionId } = await asApp(deps.sql, orgId, (tx) =>
      editApproveProposal(tx, {
        orgId,
        proposalId,
        userId: input.userId,
        input: {
          action: 'edit_approve',
          key: input.key,
          expectedVersion: input.expectedVersion,
          edits: input.edits,
        },
        at: deps.clock.now().toISOString(),
        revision,
      }),
    );
    return { status: 'approved', revisionId } as const;
  };

  if (job) {
    const chosen = (input.edits[0]?.value ?? '').trim().toLowerCase();
    if (!isPlainColour(chosen)) return { status: 'not_a_colour' };
    const made = await runColourJob(deps, {
      runId: p.run_id,
      site: { files, commitSha: p.base.commit_sha, url: stored.siteUrl },
      job,
      chosen,
    });
    if (!('proposal' in made) || made.status !== 'pending')
      return { status: 'failed_verification' };
    return approve(made);
  }

  const ops = stored.ops.filter((o): o is EditOp => o.op !== 'set_colour');
  // A component's fix is tested on a copy of the page it was found on (D-115).
  const place = isComponent(path)
    ? placeOf({ files, siteUrl: stored.siteUrl, ...stored.scanned })
    : undefined;
  const at = place?.ok
    ? onPage(
        { files, pageUrl: p.target.page_url, siteUrl: stored.siteUrl, html: place.html },
        { file: path, at: ops[0]?.at ?? -1 },
      )
    : ops[0]?.at;
  if (at === undefined || place?.ok === false)
    throw new DomainError('STALE_PROPOSAL', `${path} no longer draws this element`);
  const context = {
    pageUrl: p.target.page_url,
    insideForm: insideForm(place?.html ?? source, at),
    decorativeAgreed: false,
    visualDiffRatio: 0,
  };
  const revised = reviseEdit({
    ruleId: p.rule.id,
    path,
    source,
    baseHash: p.base.content_hash,
    ops,
    edits: input.edits,
    context,
    confidence: p.confidence,
  });
  if (!revised.ok) return { status: 'blocked', reasons: revised.reasons };

  const page = place?.path ?? path;
  const v = await verify(deps.browser, {
    files: place?.copy ?? files,
    page,
    finding: { engine_rule: engineRule, target: p.target.selector },
    patch: {
      path: page,
      after: place
        ? applyEditOps(
            place.html,
            revised.ops.map((op) => ({ ...op, at })),
          )
        : revised.after,
    },
  });
  if (v.status !== 'passed') return { status: 'failed_verification' };

  const { proposal: revision } = buildProposal(
    {
      runId: p.run_id,
      agent: p.agent,
      finding: {
        ruleId: p.rule.id,
        impact: p.rule.impact,
        selector: p.target.selector,
        pageUrl: p.target.page_url,
      },
      file: { path, source, baseHash: p.base.content_hash, commitSha: p.base.commit_sha },
      context,
      result: {
        kind: 'patch',
        title: p.title,
        rationale: p.rationale,
        confidence: p.confidence,
        ops: revised.ops,
        after: revised.after,
        verification: v,
      },
    },
    deps,
  );
  return approve({ proposal: revision, ops: revised.ops });
}
