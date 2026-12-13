# D-077: The app works as numbered stops, like the report

- **Date:** 2026-12-13
- **Decision:** the signed-in app moves into the report's world (D-073). Fonts, mark and colour tokens live in `@beacon/report`'s `theme.ts` and are shared by both.
  - **Sign-in** shows what happens as three stops: prove the site is yours, Tenji checks it and makes the fixes, you approve and it arrives as a pull request.
  - **A site page** is three numbered labels: prove control, scan, repository. A filled yellow stop means done, and a ring means still to do. Each label shows its state as a word. Once a site is proven, the ways to prove it fold away.
  - **A running scan** shows its stages on a line: checking pages (with how many are checked so far), making fixes, checking the fixes. The current stage is marked `aria-current="step"` and has a soft pulse. The page still refreshes itself every 5 seconds, with no script.
  - **The site address** is the page title, with the scheme and path in a quieter colour. It stays one accessible name, so a screen reader reads it as one address.
- **Motion,** following Emil Kowalski's rules:
  - one ease-out curve (`cubic-bezier(.23,1,.32,1)`) for everything;
  - buttons press to 97% in 120 ms;
  - list rows ease their background in 160 ms;
  - the stage pulse uses transform and opacity only.

  All of it stops under reduced motion.

- **Context:** the owner wants the workflow crafted at a senior designer's level, with no generic patterns (2026-12-12). Before this, the app was a plain grey page with stock cards.
- **Options:** (A) the same world as the report (chosen); (B) a separate product UI look; (C) restyle the old layout only.
- **Chosen:** A. A site owner and their client see one product, and the numbered stops carry the same meaning in both places.
- **Consequences:**
  - Every app page inlines about 60 KB of fonts. The shortcut is noted in the code.
  - The progress shows stages, not a percentage. The scan doesn't know its page total before discovery ends.
