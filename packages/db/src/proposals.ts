// Proposal storage for the worker (v1.0 §9.1 step 6, NFR-03, D-035). Callers pass a transaction
// that already runs as the app role with app.org_id set (asApp in tests).
import type { ColourOp, EditOp, Proposal, Status } from '@beacon/core';
import type { TransactionSql } from 'postgres';

export type SaveProposalInput = {
  orgId: string;
  findingId: string;
  proposal: Proposal;
  status: Status;
  /** What assistive technology announces for the element before and after the fix (FR-10). */
  announced?: { before: string; after: string };
  /** A patch's edit ops, so a reviewer can edit a value and re-run the checks (FR-24, D-061). */
  ops?: (EditOp | ColourOp)[];
  /** The earlier attempt this one follows, for the same finding (addendum 1.3, D-064). */
  supersedes?: { id: string; attempt: number };
};

/**
 * Stores a fix job's proposal as attempt 1 for its finding, or as the attempt after the one it
 * supersedes, with its first event. A retried job
 * gets the stored proposal back (`created: false`) and writes nothing, so a crash never duplicates.
 */
export async function saveProposal(
  tx: TransactionSql,
  { orgId, findingId, proposal: p, status, announced, ops, supersedes }: SaveProposalInput,
): Promise<{ id: string; created: boolean }> {
  const attempt = (supersedes?.attempt ?? 0) + 1;
  const inserted = await tx<{ id: string }[]>`
    insert into proposals (id, org_id, run_id, finding_id, attempt, supersedes_id, kind, status,
      schema_version, payload, risk_level, confidence, base_commit_sha, base_content_hash,
      target_file_hash, expires_at, announced_before, announced_after, edit_ops)
    values (${p.proposal_id}, ${orgId}, ${p.run_id}, ${findingId}, ${attempt},
      ${supersedes?.id ?? null}, ${p.kind}, ${status},
      ${p.schema_version}, ${tx.json(p)}, ${p.risk?.level ?? null}, ${p.confidence},
      ${p.base.commit_sha}, ${p.base.content_hash}, ${p.base.content_hash}, ${p.expires_at},
      ${announced?.before ?? null}, ${announced?.after ?? null},
      ${ops ? tx.json(ops) : null})
    on conflict (run_id, finding_id, attempt) do nothing
    returning id`;
  const id = inserted[0]?.id;
  if (id === undefined) {
    const [existing] = await tx<{ id: string }[]>`
      select id from proposals where run_id = ${p.run_id} and finding_id = ${findingId}
        and attempt = ${attempt}`;
    if (!existing) throw new Error(`proposal for finding ${findingId} vanished`);
    return { id: existing.id, created: false };
  }

  // The database chains and hashes the event (migration 0002, D-036).
  await tx`
    insert into proposal_events (org_id, proposal_id, from_status, to_status, actor_type)
    values (${orgId}, ${id}, null, ${status}, 'agent')`;
  return { id, created: true };
}
