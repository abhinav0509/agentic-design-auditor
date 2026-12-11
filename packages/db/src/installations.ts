// GitHub App installations an organisation has connected (FR-02, D-067).
import type { TransactionSql } from './session.ts';

export type Installation = { installationId: string; account: string };

export async function saveInstallation(
  tx: TransactionSql,
  i: { orgId: string } & Installation,
): Promise<void> {
  await tx`
    insert into github_installations (org_id, installation_id, account_login)
    values (${i.orgId}, ${i.installationId}, ${i.account})
    on conflict (org_id, installation_id) do update set account_login = excluded.account_login`;
}

export async function listInstallations(tx: TransactionSql): Promise<Installation[]> {
  const rows = await tx<{ installation_id: string; account_login: string }[]>`
    select installation_id::text, account_login from github_installations order by installation_id`;
  return rows.map((r) => ({ installationId: r.installation_id, account: r.account_login }));
}
