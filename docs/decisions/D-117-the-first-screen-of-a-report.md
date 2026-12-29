# D-117: The first screen of a report

- **Date:** 2026-12-30
- **Decision:** the report opens with one real barrier from the reader's own site and what the fix changes for a person, before the list of problems (FR-49).

## Which barrier is shown

1. The first fix that passed its check, has a picture, and gives a screen reader something new to say.
2. Else the first colour fix that passed, as a before and after pair.
3. Else the first problem with a picture, with who it affects and no claim of a fix.
4. Else nothing. There is never an empty frame.

A fix that failed its check is never the example.

## What else changed

- **An address longer than 28 characters is not the headline.** "This site" is, and the address sits on the line below. The live demo's address had filled four lines.
- **Each fix sits beside its picture, with the code one press away.** On the live demo, one fix took a full screen and there were 18.
- **Keyboard paths with nothing flagged are folded.** The picture of a whole page is long, and most pages are fine.
- **A long card may break across printed pages.** Keeping cards whole left half-empty sheets.
- **"What to do" is a tinted box.** Its coloured side border broke the rule in `DESIGN.md`.

## Consequences

- The example is the first in the list, not the most striking one. Choosing by eye would need a model or a person.
- In print the code is left out of fixes made from the address alone, because a folded part cannot be opened on paper.
