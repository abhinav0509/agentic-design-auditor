// Fix previews (FR-29, D-056). Callers pass a transaction that runs as the app role with app.org_id
// set. One preview per finding: a retried step adds nothing.
import { parseBlobRef } from '@beacon/core';
import type { TransactionSql } from 'postgres';

export type FixPreviewRow = {
  ruleId: string;
  title: string;
  rationale: string;
  /** The element as served now, and as the fix would make it (page content: shown escaped). */
  before: string;
  after: string;
  announcedBefore: string | null;
  announcedAfter: string | null;
  /** The verifier passed it on the copy of the live page. */
  verified: boolean;
  crop: string | null;
  /** A colour suggestion (FR-18): the new colour, and the picture before it. `crop` is after. */
  colour?: { after: string; beforeCrop: string | null };
};

export async function savePreview(
  tx: TransactionSql,
  {
    orgId,
    runId,
    findingId,
    preview: p,
  }: { orgId: string; runId: string; findingId: string; preview: FixPreviewRow },
): Promise<void> {
  // Only blob refs reach the table.
  for (const ref of [p.crop, p.colour?.beforeCrop ?? null]) if (ref !== null) parseBlobRef(ref);
  await tx`
    insert into fix_previews (org_id, run_id, finding_id, rule_id, title, rationale, before_html,
      after_html, announced_before, announced_after, verified, crop,
      colour, before_crop)
    values (${orgId}, ${runId}, ${findingId}, ${p.ruleId}, ${p.title}, ${p.rationale}, ${p.before},
      ${p.after}, ${p.announcedBefore}, ${p.announcedAfter}, ${p.verified}, ${p.crop},
      ${p.colour?.after ?? null}, ${p.colour?.beforeCrop ?? null})
    on conflict (finding_id) do nothing`;
}
