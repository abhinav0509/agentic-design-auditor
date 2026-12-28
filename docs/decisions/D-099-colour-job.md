# D-099: The colour job works without the model, and always asks a person

- **Date:** 2026-12-28
- **Decision:** `runColourJobs` takes the colour jobs (D-095) after the HTML ones. For each line, code picks the shade, the guard checks the edit (D-096) and the verifier checks every scanned page (D-097). The result is one proposal, always high risk with the reason `colour_change`.

## Choices

- **No model call.** The shade is arithmetic and the explanation is a fixed set of sentences filled with measured numbers. It costs nothing and gives the same answer each time.
- **Its own risk function.** `classifyRisk` still calls this rule unverified, and a test keeps it so. A colour edit never goes through the HTML path.
- **A shade the style sheet already uses comes first,** if it is the same colour family and passes.

## When it makes no proposal

- The style sheet, or any scanned page, is not in the site's code.
- The code differs from the live style sheet at that position.
- No shade can be read on every background, or the line gives texts different colours.
- The faint text does not show up when the page is loaded from the code.

The problem stays in the report. The reason is not shown yet: it should use the note from D-098 once that is merged.

## Consequences

- **Still off.** Only a scan with `causes` queues these jobs, and nothing sets it.
- **Not finished:** the exporter and "edit and approve" still use the HTML guard, so both would refuse a colour fix. That is the safe way round until the second part of step 6.
