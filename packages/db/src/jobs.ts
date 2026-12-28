// The fix-job queue (v1.0 §9.1 step 6, NFR-03, D-037). Callers pass a transaction that already runs
// as the app role with app.org_id set.
import type { ErrorCode } from '@beacon/core';
import type { TransactionSql } from 'postgres';

/**
 * Queues one job for a style sheet line, whichever faint text was found first (FR-18, D-095). The
 * other texts of that line, on this page or the next, find the job already there.
 */
export async function enqueueColourJob(
  tx: TransactionSql,
  { orgId, runId, causeKey }: { orgId: string; runId: string; causeKey: string },
): Promise<void> {
  await tx`
    insert into fix_jobs (org_id, run_id, fingerprint, cause_key)
    values (${orgId}, ${runId}, ${causeKey}, ${causeKey})
    on conflict (run_id, fingerprint) do nothing`;
}

/** Queues one fix job for a finding in a run. Enqueuing it again returns the same job. */
export async function enqueueFixJob(
  tx: TransactionSql,
  { orgId, runId, fingerprint }: { orgId: string; runId: string; fingerprint: string },
): Promise<{ id: string; created: boolean }> {
  const [inserted] = await tx<{ id: string }[]>`
    insert into fix_jobs (org_id, run_id, fingerprint) values (${orgId}, ${runId}, ${fingerprint})
    on conflict (run_id, fingerprint) do nothing
    returning id`;
  if (inserted) return { id: inserted.id, created: true };
  const [existing] = await tx<{ id: string }[]>`
    select id from fix_jobs where run_id = ${runId} and fingerprint = ${fingerprint}`;
  if (!existing) throw new Error(`fix job for ${fingerprint} vanished`);
  return { id: existing.id, created: false };
}

/** The v1.0 §9.2 job timeout: a claimed job is leased for this long. */
const LEASE = '120 seconds';
/** The first run plus v1.0 §9.2's one retry. */
const MAX_ATTEMPTS = 2;

export type ClaimedFixJob = { id: string; fingerprint: string; attempts: number };

/**
 * Takes the oldest free job of a run, marks it running and leases it; null when none is free. A job
 * whose lease ran out (its worker died) is free again while it has attempts left. Colour jobs are
 * left alone unless asked for: they edit a style sheet, which the HTML worker cannot (D-095, D-099).
 */
export async function claimFixJob(
  tx: TransactionSql,
  {
    runId,
    only,
    colour = false,
  }: {
    runId: string;
    /** Claim only these findings' jobs (FR-32). */
    only?: string[];
    /** Claim colour jobs instead, for the worker that edits style sheets (D-099). */
    colour?: boolean;
  },
): Promise<ClaimedFixJob | null> {
  // A job that lost its last lease will never be claimed again; fail it so the run can finish.
  await tx`
    update fix_jobs set status = 'failed', locked_until = null
    where run_id = ${runId} and status = 'running' and locked_until < now()
      and attempts >= ${MAX_ATTEMPTS}`;
  const [job] = await tx<ClaimedFixJob[]>`
    update fix_jobs set status = 'running', attempts = attempts + 1,
      locked_until = now() + ${LEASE}::interval
    where id = (
      select id from fix_jobs where run_id = ${runId} and (cause_key is not null) = ${colour}
        and (${only ?? null}::text[] is null or fingerprint = any(${only ?? null}::text[]))
        and (status = 'queued'
          or (status = 'running' and locked_until < now() and attempts < ${MAX_ATTEMPTS}))
      order by created_at, id limit 1 for update skip locked)
    returning id, fingerprint, attempts`;
  return job ?? null;
}

/** Why a finished job made no fix, and the agent's own words when it gave some (FR-29, D-098). */
export type LeftReason = 'question' | 'declined' | 'blocked' | 'unmapped' | 'unsettled';
export type Left = { reason: LeftReason; note?: string };

/**
 * Ends a claimed job. `error` is for transient failures only (model timeout, outage): the job goes
 * back to the queue while it has attempts left, else it fails. A guard failure, an unmapped finding
 * or a needs_input answer is a finished job (`done`), never retried (v1.0 §9.2).
 * `attempt` is the one the caller claimed. Returns false, changing nothing, when the caller no longer
 * holds the job (its lease ran out and another worker took it); the caller drops its result.
 * `code` says why it failed, for the operator (FR-35). `left` says why a finished job made no fix.
 */
export async function finishFixJob(
  tx: TransactionSql,
  {
    id,
    attempt,
    outcome,
    code,
    left,
  }: {
    id: string;
    attempt: number;
    outcome: 'done' | 'error';
    code?: ErrorCode | undefined;
    left?: Left | undefined;
  },
): Promise<boolean> {
  const rows = await tx`
    update fix_jobs set locked_until = null, error_code = ${code ?? null},
      left_reason = ${left?.reason ?? null}, left_note = ${left?.note ?? null}, status = case
      when ${outcome} = 'done' then 'done'
      when attempts < ${MAX_ATTEMPTS} then 'queued'
      else 'failed' end
    where id = ${id} and status = 'running' and attempts = ${attempt}`;
  return rows.count === 1;
}
