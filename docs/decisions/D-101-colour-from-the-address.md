# D-101: A colour suggestion from the address alone

- **Date:** 2026-12-28
- **Decision:** a check that has only the site's address suggests colours too. It makes and tests each one on the scan's copies of the pages (D-091).

## Choices

- **The copy's styles become a file.** The scanner puts the site's own style sheets into one block in each copy. Served as a separate file, that block works with the line finder, guard (D-096) and verifier (D-097) as they are. Pages with the same styles share one file.
- **The line is found again in the copy,** because positions there differ from the live style sheet. The report still names the live file and line.
- **Colours do not count towards the three kinds of fix** (FR-32), as they cost no model call. A limited check tries the same number of style sheet lines, those behind the most faint text first. The rest wait for the code.
- **Only a tested suggestion is shown.** If the shade causes another problem, there is none, and the report says why.
- **It says how far the test went.** When some pages load other styles, the explanation counts the pages it was tested on.

## Consequences

- **Migration 0027** adds two empty columns to `fix_previews`: the new colour and the picture before.
- **One switch, off.** `runReport` takes `colours`, which nothing sets. Step 8 turns it on after the evaluation.
- **Time:** about 14 seconds for one line on the six-page sample shop, measured on a laptop. The hosted app may take longer.
- **Known limits:** styles from another site and pages over the copy's size limit are left out. Print styles in a separate file are treated as screen styles in the copy, as before (D-091). The verifier refuses a shade when the copy does not show the same faint text.
