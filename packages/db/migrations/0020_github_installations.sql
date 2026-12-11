-- GitHub App installations an organisation has connected (FR-02, D-067). Only the installation id is
-- kept: tokens are minted per job and never stored (addendum 2.6).
create table github_installations (
  org_id uuid not null references organizations(id),
  installation_id bigint not null,
  account_login text not null,
  created_at timestamptz not null default now(),
  primary key (org_id, installation_id)
);
alter table github_installations enable row level security;
alter table github_installations force row level security;
create policy tenant_isolation on github_installations
  using (org_id = app_org_id()) with check (org_id = app_org_id());
grant select, insert, update, delete on github_installations to beacon_app;
