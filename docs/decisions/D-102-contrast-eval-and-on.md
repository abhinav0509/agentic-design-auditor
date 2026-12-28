# D-102: The contrast evaluation, two more views, and turning it on

- **Date:** 2026-12-28
- **Decision:** colour fixes are on in the app and the command line. The 25 labelled cases pass, with the code and from the address alone (`docs/evals/2026-12-28-contrast-v1.md`).

## Choices

- **The evaluation has its own judge.** It loads the changed site again and does not ask the verifier, so it can catch the verifier's mistakes. It did.
- **A colour is also tested in the dark theme and at 390 pixels wide.** Replacing a variable with a fixed colour can break a theme that changes the variable. A shade that causes a new problem in either view is refused.
- **Only when the page can differ there:** its files mention `@media`, `light-dark(`, `matchMedia` or a `media` attribute. Those loads run only axe's colour rules, as a colour cannot break the others.
- **A refused shade gives its reason** when the site's code is connected too. The refused proposal is still stored as a record.
- **`colours` stays as a switch** in `runReport`, so it can be turned off in one place for each entry point.

## Consequences

- **Time:** the colour step takes about 16 seconds on the six-page sample shop, on a laptop. It was 14 before the two views. The hosted app may take longer.
- **The card still says "Hover, focus and dark theme colours were not checked."** Existing tests pin that sentence. It now understates what is tested, which is the safe side.
- **Known limits:** a dark theme switched on by a button or a script is not seen, nor are widths between 390 and 1280.
