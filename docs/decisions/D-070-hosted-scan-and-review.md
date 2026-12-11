# D-070: Scans and reviewer pages in the hosted app

- **Date:** 2026-12-11
- **Decision:**
  - **Starting a scan:** "Scan now" on a site page starts a scan only when the site's ownership proof is fresh (FR-04) and no scan of that site is still running. Pages come from the sitemap (D-065), up to 10.
  - **What a scan does:** with a connected repository and a model key, it runs the fixer on a checkout fetched with a one-hour installation token for that repository (D-067). With no repository, it makes fix previews from the page alone (D-056). With no model key, it scans only.
  - **Where it runs:** inside the web process, as a background task. A failure marks the run failed. There is no queue for scans yet.
  - **Opening results:** "Open results" mints a reviewer link that lasts one day and redirects to `/review/<token>`. In the hosted app the reviewer page needs a signed-in member of the link's organisation; anyone else gets the same 404 as a bad token. Decisions are recorded as that person, not as the operator.
  - **Reviewer actions** (pull request, undo, edit, answer) live in `tools/report/src/review-actions.ts`, shared by `pnpm report:serve` and `pnpm app`. They differ only in the token used to reach the repository.
- **Context:** M2 "usable by others": everything the CLI operator could do, from the browser, for a signed-in person.
- **Options for running a scan:** (A) a scan job queue and a separate worker machine; (B) in the web process (chosen for now).
- **Chosen:** B. One Fly.io machine serves the first users, and the fix step already has its own resumable job table. A scan lost to a restart is started again with one click.
- **Consequences:**
  - A restart during a scan leaves the run in "scanning" until the next start attempt is refused; a stale-run sweep is needed before real traffic.
  - The scan and the web server share one machine's memory and CPU. D-017's one-machine-per-scan isolation is not in place yet; the egress proxy and URL guard are.
  - The reviewer link still exists as a URL token, but in the hosted app it is useless without a session.
