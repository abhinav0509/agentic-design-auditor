# D-098: The report says which elements got no fix, and why

- **Date:** 2026-12-28
- **Decision:** when a fix job ends without a fix, its reason is stored and shown in the report, next to the element. A problem that is only partly fixed reads "11 of 12 fixes ready", never "Fix ready".
- **Context:** a live scan of the sample shop finished 19 jobs and offered 17 fixes. The report did not mention the other two, and their problems read "Fix ready". When the agent asked a question or declined, a scan from the URL alone dropped its answer.

## Options

- **(A) Store the reason and the agent's words with the job (chosen).**
- **(B) Only count what is missing.** Honest, but the owner would not learn what Tenji needs to know.
- **(C) Save these as proposals.** A proposal is a change to the site's code, and a scan from the URL has none.

## Consequences

- **Reasons:** the agent asked, the agent declined, the safety guard dropped the fix, the problem did not repeat on a copy, or no fix was settled on. The first two carry the agent's words, escaped like all page text.
- **An outage** is still told apart (FR-35, D-093), but it now counts in "11 of 12" too. So does a fix that failed its check.
- **Older reports** say that no fix was made, without a reason, because none was kept.
- **Scans with code access** are unchanged: questions already show there. A blocked or unmatched fix still leaves no note.
- **Migration 0026** adds two empty columns to `fix_jobs`. 0025 belongs to the contrast work, which is not merged. Either may run first.
