# D-080: Supabase's API roles get no access

- **Date:** 2026-12-13
- **Decision:** migration 0021 revokes every privilege on tables, sequences and functions in `public` from `anon` and `authenticated`, now and by default for new objects. Where those roles don't exist, it does nothing.
- **Context:**
  - **The hosted database is on Supabase** (D-069). Supabase serves the `public` schema over a REST API to `anon`, which needs only the project's public key, and to `authenticated`.
  - **It also grants those roles every new table.** Tables with forced RLS show them nothing, because no `app.org_id` is set. But `users`, `sessions`, `organizations` and `schema_migrations` have no org column (see rls.test), so the API would have served them.
  - **Tenji never uses that API.** The app connects as the database owner and acts as `beacon_app`.
- **Consequences:**
  - **Supabase's dashboard** table editor still works, because it uses the owner role.
  - **Supabase's REST and realtime features** can't be used for Tenji's data without a new decision.
- **Test:** `packages/db/src/api-roles.test.ts` sets up the roles and grants the way Supabase does, then applies the migration.
