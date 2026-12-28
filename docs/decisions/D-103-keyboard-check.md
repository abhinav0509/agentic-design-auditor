# D-103: The keyboard check says only what it can prove

- **Date:** 2026-12-28
- **Decision:** `checkKeyboard` moves through each scanned page with Tab and Shift+Tab, in a tab of its own (FR-36, `docs/plans/keyboard-check.md`). It is on in the app and the command line, and it fixes nothing.

## Choices

- **Two lists.** A stuck Tab key, a focus nobody can see and a control Tab never reaches are problems. A loop, a faint mark, a skipped control, a click with no control and a jumping order go to "A person should check these" (D-094). The owner agreed to both the loop and the order.
- **Two keys only.** Escape would show whether a loop is an open dialog, but it can close or cancel things on someone's site.
- **Nothing leaves the browser once keys are pressed.** Every request is dropped, new windows are closed and web sockets are shut from the start. This is stricter than the plan, which let the page load things.
- **Focus is seen when the screen differs with and without it.** The whole screen is compared, because the mark may be drawn on another element.
- **Stored with what is there.** Problems are report-only findings, and uncertain ones join `undecided`. The path is one new column on `pages` (migration 0028).
- **The path is also in words,** because the picture is no use to someone who cannot see it.
- **No repeats.** When axe already reports a page that sets its own order, Tenji does not ask about the order again.

## Consequences

- **Time:** 1.5 to 3 seconds a page on a laptop, on the sample shop. The hosted app may take longer.
- **When the walk ends early,** nothing is said about controls it did not get to, and the report says the rest was not checked.
- **A page that cannot be walked** keeps its other results.
- **Known limits:** one screen size, no look inside frames, and those listed in `docs/evals/2026-12-28-keyboard-v1.md`.
