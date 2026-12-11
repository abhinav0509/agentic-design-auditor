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

export type SiteConnection = {
  installationId: string;
  repoFullName: string;
  defaultBranch: string;
};

/** The site's one repository connection; connecting again replaces it. */
export async function connectSite(
  tx: TransactionSql,
  c: { orgId: string; siteId: string } & SiteConnection,
): Promise<void> {
  await tx`delete from site_connections where site_id = ${c.siteId}`;
  await tx`
    insert into site_connections (org_id, site_id, provider, installation_ref, repo_full_name,
      default_branch)
    values (${c.orgId}, ${c.siteId}, 'github', ${c.installationId}, ${c.repoFullName},
      ${c.defaultBranch})`;
}

export async function siteConnection(
  tx: TransactionSql,
  siteId: string,
): Promise<SiteConnection | null> {
  const [row] = await tx<
    { installation_ref: string; repo_full_name: string; default_branch: string }[]
  >`
    select installation_ref, repo_full_name, default_branch from site_connections
    where site_id = ${siteId} limit 1`;
  return row
    ? {
        installationId: row.installation_ref,
        repoFullName: row.repo_full_name,
        defaultBranch: row.default_branch,
      }
    : null;
}
