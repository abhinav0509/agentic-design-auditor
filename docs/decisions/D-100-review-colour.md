# D-100: A reviewer sees, changes, sends and undoes a colour fix

- **Date:** 2026-12-28
- **Decision:** a colour fix (D-099) now goes through the same review page, pull request and undo as any other fix, with its own card and its own checks.

## Choices

- **Its line comes from the scan's finding.** The proposal contract does not change and there is no migration. The exporter is given the line for each colour fix. Without it, the HTML guard still refuses the fix.
- **Guarded again at export.** Each colour is checked by the style sheet guard (D-096) against the file at the default branch's head, then the verifier runs on every scanned page with all approved colours in that file together.
- **The card** shows the text before and after, both colour codes and both contrasts. The button says "Use this colour". High risk already keeps it out of bulk approval.
- **The reviewer's own colour** is a plain six-digit code. It goes through the guard and the verifier like the suggestion. The explanation then says a reviewer chose it.
- **The new value is stored as `set_colour` in `edit_ops`.** It is not an `EditOp`, so the model can never send one.
- **No fix, with a reason.** A job that makes no proposal stores why (D-098). Faint text whose line cannot be changed safely shows the scanner's reason.

## Known limits

- Two colour fixes on the same line of a style sheet, as in minified files, cannot share a pull request. The exporter marks the second one as no longer applying.
- The card shows the first faint text only. The explanation says how many texts and pages the line reaches.

## Consequences

- **Still off.** Nothing sets `causes`, so no user sees this until step 8.
