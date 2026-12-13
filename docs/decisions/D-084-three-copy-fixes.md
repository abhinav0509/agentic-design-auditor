# D-084: Three wording fixes the owner approved

- **Date:** 2026-12-13
- **Decision:** three changes to what the report says. Each changed an assertion an earlier test had pinned, so the owner approved them first.
  - **Link title:** links without a name read "Links need words that say where they go", not axe's "Links must have discernible text".
  - **One waiting fix:** the bulk button reads "Approve the low-risk fix", not "Approve all 1 low-risk fix".
  - **Decoration:** when a fix marks an image as decoration (`alt=""`), the image leaves the accessibility tree. The "After" row now says "Skipped, as decoration", where it used to be blank.
- **Context:** all three showed up on the live demo report (D-083).

## Options

- (A) change the words, with the pinned assertions updated (chosen)
- (B) keep the old words

## Chosen

A. Each old wording read like a fault to someone seeing the report for the first time.

## Consequences

- **"Skipped, as decoration"** shows only when the element was an image before the fix and nothing is in the tree after it. Any other empty "after" still shows as it is.
