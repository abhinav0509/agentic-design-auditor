// The app-role session every tenant query runs in (D-019): beacon_app, with app.org_id set for the
// transaction, so RLS applies.
import type { Sql, TransactionSql } from 'postgres';

export type { Sql, TransactionSql };

/** Runs fn in a transaction as beacon_app with app.org_id set (or unset when org is null). */
export function asApp<T>(
  sql: Sql,
  org: string | null,
  fn: (tx: TransactionSql) => Promise<T>,
): Promise<T> {
  return sql.begin(async (tx) => {
    // Sent together with the first question, in this order on one connection, to save crossings to a
    // far-away database (D-107). If the role or the org cannot be set, the transaction is broken and
    // the database refuses every question after it, so nothing runs without them.
    const [, , result] = await Promise.all([
      tx.unsafe('set local role beacon_app'),
      org ? tx`select set_config('app.org_id', ${org}, true)` : null,
      fn(tx),
    ]);
    return result;
  }) as Promise<T>;
}
