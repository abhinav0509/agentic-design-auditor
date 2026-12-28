# D-095: One fix job for each style sheet line

- **Date:** 2026-12-28
- **Decision:** weak contrast gets one fix job for each style sheet line that causes it, not one for each faint text. The job is named by the line: the sheet's address, then the line and column.
- **Context:** the sample shop has six faint texts on three pages, and one line sets the colour of all six. Six jobs would mean six cards for one change, and six edits to the same place.

## Options

- **(A) Key the job by the line, in the job table we have (chosen).** `fix_jobs` and `findings` gain `cause_key`. The rule that a run has one job per fingerprint then stops repeats, across pages and retries.
- **(B) A new table for colour jobs.** Leases, retries and failure reasons would be written twice.
- **(C) One job per text, merged at review.** Each would be tested alone, but the change affects them all.

## Consequences

- **Only a line that can be changed safely gets a job.** For the rest, the reason is kept with the finding.
- **The worker that edits HTML skips colour jobs,** so none can reach the model. They wait until the colour worker is built (plan, step 5).
- **Off by default.** `scanRun` looks for lines only with `causes`, and nothing sets it yet. The findings stay report only, so no page changes.
- **A sheet whose address changes on each page,** such as one with a random query, gives one job per address.
- **Migration 0025** adds two empty columns.
