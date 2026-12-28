# D-097: A colour fix is checked on every page that uses the style sheet

- **Date:** 2026-12-28
- **Decision:** `verifyColour` loads every scanned page that uses the changed style sheet, before and after. The fix passes only if every faint text becomes readable, no page gains a problem, and no page changes more than the usual cap.
- **Context:** the existing verifier checks one element on one page. A line of CSS can change text on pages where nothing was wrong.

## Options

- **(A) A second function that shares the page loading and picture comparison (chosen).** The checks for HTML fixes stay as they were.
- **(B) Run the existing verifier once for each text.** It would never open a page that had no faint text, which is where a new problem would hide.

## What counts

- **Fixed** means axe measured the text and passed it. Text axe can no longer judge does not count.
- **Uses the file** means the page asked for it when it loaded, so imported style sheets count too.
- **Other text** that the change recolours is counted (`alsoChanged`), so the reviewer can be told. When a page differs on every load it says it cannot tell.
- **Pictures** show the first faint text on each page and what is around it, before and after.

## Consequences

- **Speed:** each page is loaded three times, one page after another. The six-page sample shop took about 13 seconds on a laptop.
- **Not seen:** hover, focus and dark theme colours, other screen sizes, pages that were not scanned, and icons that take the text colour. The review card must say so (plan, step 6).
- Nothing calls it yet, so no fix is offered.
