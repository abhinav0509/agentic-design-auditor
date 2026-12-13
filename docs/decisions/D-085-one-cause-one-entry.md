# D-085: The report counts causes, in plain words

- **Date:** 2026-12-13
- **Decision:** the report lists one entry per cause, says what each means for people, and counts causes in its title.
  - **One broken menu is one problem.** `list`, `listitem`, `aria-required-children` and `aria-required-parent` fire together on the same mistake, so they share one entry.
  - **Repeats are shown once.** An element with the same selector and code on several pages is listed once, with its pages.
  - **Weak contrast names its colours.** The card lists each pair of colours with its count, its ratio and the ratio it needs.
  - **Plain words.** Every axe rule that runs by default has our own title and one sentence on what it means (`packages/report/src/plain.ts`). This replaces the note in D-083: `region` and `landmark-one-main` now have plain titles too. The tests only used axe's words as input, so no assertion changed.
- **Context:** a real run on three python.org pages read "749 things". Nearly all of them were the site's menu and one blue on two greys.

## Options

- (A) group in the report, when it is built (chosen)
- (B) store a cause with each finding
- (C) one entry per pair of colours

## Chosen

A. Findings, fingerprints and fix jobs stay as they are, and older runs are grouped too. With C, a site with thirty pairs would get thirty entries that all say the same thing.

## Consequences

- The same python.org pages now read 6 things (749 elements), and W3C's demo site reads 8 (178 elements).
- The scanner keeps axe's two colours and ratio in the finding's `evidence`. No migration. Runs from before this show weak contrast without its colours.
- The colours come from the scanned page, so only plain hex values reach the report (NFR-02).
- A rule without our words, such as one axe adds later, keeps axe's own title.
