# D-094: Show what the checks could not decide

- **Date:** 2026-12-28
- **Decision:** the scanner keeps axe's "incomplete" results. The report lists them under "A person should check these", grouped by rule, each asked as a question. They are never counted as problems and never get a fix (addendum A.5).
- **Context:** the scanner dropped them, so text on a photo looked as if it had passed. axe also trims every kind of result it is not asked for to one element, so `incomplete` had to be asked for by name.

## Options

- **(A) Store them on the page (chosen).** A `pages.undecided` column.
- **(B) Store them as findings with a flag.** Every query that counts or fixes findings would then have to leave them out, and one that forgot would call a guess a problem.

## Consequences

- **`pages` gains `undecided`** (migration 0024). Runs from before it show none.
- **Our own words for five rules.** Any other rule reads "Check by hand:" and axe's own title. Each element also shows axe's reason, as text.
- **No screenshots yet.** The section names the page and the element. Crops are limited per page, and the problems need them first.
- **The demo does not show them.** Its report does.
