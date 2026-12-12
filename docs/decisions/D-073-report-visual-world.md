# D-073: The report's visual world is an audio guide

- **Date:** 2026-12-12
- **Decision:** the URL-only report, and the reviewer page that shares its renderer, is set as a museum audio guide. A painted gallery wall (deep green) frames the page. Each finding is a white label at a numbered yellow stop. The only values are wall, label, ink and Tenji yellow.
  - **Type:** Atkinson Hyperlegible Next for text and Atkinson Hyperlegible Mono for code. Both were made by the Braille Institute for readers with low vision, and both are under the SIL Open Font License.
  - **Fonts are inlined** as base64 WOFF2 (Latin only, about 60 KB), so a report that is saved, emailed or printed reads the same without fetching anything. The report CSP gains `font-src data:` and nothing else.
  - **State is a word with a mark,** never colour alone: a filled dot for critical and serious, a ring otherwise.
  - The page is light only (`color-scheme: light`), and print turns the wall white.
  - **Order inside a fix:** the plain reason comes first, then what a screen reader says, then the code. The main reader is not technical.
- **Context:** the owner found the old report plain and generic. Its main reader is a non-technical decision maker who gets a link from the sender (PRODUCT.md). The direction came from a decision round of four looks (audio guide, survey report, build steps, the usual). The owner left the choice to us (2026-12-12).
- **Options:** (A) audio guide (chosen); (B) building-survey report; (C) brick-instruction steps; (D) the usual audit dashboard.
- **Chosen:** A. The thing only Tenji shows, what a screen reader says now and with the fix, sits at the centre of each stop. B is familiar but reads like any audit. C made the fix clearest, but is too playful for a sales proposal. D looks like every checker.
- **Consequences:**
  - Every report carries about 80 KB of fonts.
  - The hosted app's pages still use the old look. They move to this world in the app redesign.
  - Not done yet:
    - a first-screen floor plan of the stops, which will replace the count-by-severity row;
    - a copy pass in Tenji's voice, with the user-facing rename from Beacon to Tenji;
    - the sender's name on the report;
    - motion.
