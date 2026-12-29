# D-118: Weekly checks

- **Date:** 2026-12-30
- **Decision:** the owner of a proven site can have it checked every week. The site's page then says what is new, what is no longer found, and what grew or shrank (FR-21, FR-48).

## How it works

- **Off until the owner turns it on,** and it needs the same fresh proof as any scan (FR-04). When the 30-day proof runs out, the page says the checks are paused.
- **No AI.** A weekly check only looks. It makes no fixes, so it has no model cost.
- **A scheduler posts to `/weekly` with a secret.** Each call checks the one site that has waited longest, or none. A wrong secret gets the same answer as a page that does not exist.
- **The call stays open until the scan ends.** On Cloud Run, a request only has its full processor time while it is open.
- **A failed scan counts as that week's check,** so a broken site is not tried again and again.

## Turning it on

It is not offered until the server has `BEACON_WEEKLY_TOKEN` (at least 32 characters) and something calls the address, such as a Cloud Scheduler job every hour. Both are the owner's to set up.

## Consequences

- Migration 0032 adds one column, off for every site.
- Nobody is told by email. The owner has to open the page, because notifications are "Not now" on the roadmap.
- One site per call means about 168 sites a week with an hourly job.
