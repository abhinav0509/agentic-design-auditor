# D-110: Delete one site's data, except the permanent logs

- **Date:** 2026-12-29
- **Decision:** `pnpm site delete <address>` shows what Tenji keeps about a site and deletes it when the address is typed again (FR-41, addendum 2.11, Stage 6). An operator runs it. It is not in the app.

## Choices

- **Delete what can go, empty what cannot.** Decisions, audit events and the cost ledger are append-only, and they point at proposals and scans. Turning that protection off to delete a row would make the log worth less, so those few rows stay with their content wiped. Everything else is deleted.
- **What a reviewer typed stays.** A reason or an answer sits in those logs. The command says so, and the pilot's data note must too.
- **Inside one organisation.** The deletion runs as the app role with row security, so migration 0031 lets that role delete from three more tables.
- **Pictures are checked across all sites.** They are stored by their content, so two sites can share one. A shared picture stays. That question needs a login that sees every organisation, and the command stops without one.
- **All or nothing.** Pictures go last, inside the same transaction. If one cannot be deleted, no row is.
- **It stops** while a scan of the site runs, and when none of its pictures are in the store it was given, which means it is pointed at the wrong one.
- **No 14-day wait.** The addendum plans a grace period. Here a person types the address twice instead.

## Consequences

- **Backups keep the data** until they are deleted by hand. Pull requests on GitHub belong to the site's owner.
- **Accounts stay:** the organisation, its members and its GitHub installation are not the site's data.
- **The live pictures are in a cloud bucket,** so on the live site the command has to run where that bucket is mounted. That first run needs the owner's own yes.
- **A new table that hangs off a scan** must be added here. One test marks every text and JSON column of a site and searches the whole database for the mark afterwards, so a forgotten column fails it.
