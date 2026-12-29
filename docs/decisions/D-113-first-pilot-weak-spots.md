# D-113: Fix what the first real site showed

- **Date:** 2026-12-29
- **Decision:** the first pilot site showed four weak spots that our own test pages did not. Each is fixed, with labelled pages that copy the pattern and look-alikes that must stay quiet (FR-18, FR-36, FR-37, FR-43).

## Choices

- **Text under a faint layer is judged by its best and worst case.** The site drew a paper texture over every page with `::after`, and axe gave up on all the text. A layer that covers at most 5% can move a colour only by a known amount. Text that fails even at its best is a problem. Text that passes even at its worst is fine. The rest is left for a person, and so is text under a picture, a blend, a strong tint or a colour we cannot read.
- **A suggested colour must pass at the layer's worst,** so the shade is a little stronger than without a layer.
- **The same rule in the scan and in the verifier.** It wraps `axe.run` in the page (`packages/core/src/haze.ts`), so a problem found is one the verifier can see too. The contrast sums are written twice, in `haze.ts` and `contrast.ts`, because code in a page cannot import. The end-to-end test of a suggestion under a texture fails if they drift apart.
- **A box that scrolls sideways is a problem only when reading needs it:** wrapped lines that start at the left and run past the right edge of a box most of the screen wide. Tables, code and rows of cards are left alone.
- **A hint is not a label (FR-43).** axe accepts `placeholder` as a name, so the field passes. The hint goes away when someone types. It is reported as a best practice, not as a WCAG failure, because WCAG does not clearly say so. Search boxes are left out. If words stand just before the field, a person is asked.
- **A picture that opens on a click is fine when a button beside it is named after it.** Only for pictures: for words, a longer name nearby could be a different control.

## Consequences

- Report only for the last three. No new fix is written.
- Under a layer, text close to the limit still goes to a person.
- The scan reads the styles of every element once more. Pages without a faint layer run axe as before.
