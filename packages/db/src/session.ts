// The app-role session every tenant query runs in (D-019): beacon_app, with app.org_id set for the
// transaction, so RLS applies.
import type { Sql, TransactionSql } from 'postgres';

export type { Sql, TransactionSql };

/** Runs fn in a transaction as beacon_app with app.org_id set (or unset when org is null). */
/** Settings for this transaction only. Always await it before asking anything that relies on them. */
export async function setLocal(tx: TransactionSql, settings: Record<string, string>) {
  await tx`
    select set_config(key, value, true) from jsonb_each_text(${tx.json(settings)}::jsonb)`;
}

export function asApp<T>(
  sql: Sql,
  org: string | null,
  fn: (tx: TransactionSql) => Promise<T>,
  settings: Record<string, string> = {},
): Promise<T> {
  return sql.begin(async (tx) => {
    // One question, and awaited: the driver may reorder questions sent together, so nothing may be
    // asked before the role and the org are in place (D-107).
    await setLocal(tx, { role: 'beacon_app', ...(org ? { 'app.org_id': org } : {}), ...settings });
    return fn(tx);
  }) as Promise<T>;
}
