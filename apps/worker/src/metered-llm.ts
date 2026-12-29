// The model as one organisation sees it in the hosted app (NFR-05, D-071). The per-run budgets
// still cap one run; this caps an organisation's spend over a rolling day, across runs, answers
// and edits. A refused turn throws, and the fixer reports that as LLM_ERROR for its job.
import type { LlmClient } from '@beacon/agent';
import { DomainError, type Clock } from '@beacon/core';
import { asApp, recordModelUsage, usageSince, type Sql } from '@beacon/db';

const DAY_MS = 24 * 60 * 60 * 1000;

export function meteredLlm(deps: {
  sql: Sql;
  orgId: string;
  clock: Clock;
  spendMicrosPerDay: number;
  inner: LlmClient;
  /** The caller puts the cost on the ledger itself, as the agent review does with its page (D-048). */
  callerRecords?: boolean;
}): LlmClient {
  const { sql, orgId } = deps;
  return {
    complete: async (request) => {
      const since = new Date(deps.clock.now().getTime() - DAY_MS);
      const used = await asApp(sql, orgId, (tx) => usageSince(tx, since));
      // shortcut: checked before each turn, so turns already in flight can pass the limit by one turn each
      if (used.costMicros >= deps.spendMicrosPerDay)
        throw new DomainError('USAGE_LIMIT', 'the organisation has used its model spend for today');
      const turn = await deps.inner.complete(request);
      if (!deps.callerRecords)
        await asApp(sql, orgId, (tx) => recordModelUsage(tx, { orgId, usage: turn.usage }));
      return turn;
    },
  };
}
