// Per-organisation usage over a window (NFR-05, D-071), for the hosted app's daily limits. Callers
// pass a transaction that runs as the app role with app.org_id set, so RLS keeps it to one org.
import type { TransactionSql } from 'postgres';

export type OrgUsage = { scans: number; costMicros: number };

/** Scans started and model spend recorded since `since`, for the current org. */
export async function usageSince(tx: TransactionSql, since: Date): Promise<OrgUsage> {
  const [row] = await tx<{ scans: string; cost: string }[]>`
    select
      (select count(*) from scan_runs where started_at >= ${since}) as scans,
      (select coalesce(sum(cost_micros), 0) from usage_ledger where created_at >= ${since}) as cost`;
  return { scans: Number(row?.scans ?? 0), costMicros: Number(row?.cost ?? 0) };
}
