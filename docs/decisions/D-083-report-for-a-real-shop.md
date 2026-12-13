# D-083: The report reads right for a real six-page shop

- **Date:** 2026-12-13
- **Decision:** four changes, all found by reading the live demo report once the demo shop grew to six pages and 23 issues.
  - **Fix order:** fixes made from the URL alone follow the route's stop numbers, as fixes for the code already did (D-079). Each issue links to its own fix.
  - **Screenshots:** a fix shows the scan's shot of the element in its page, outlined in yellow. It used to show the verifier's tight crop of the element after the fix, which was 29 by 28 pixels for an icon. Every fix Tenji makes today (alt text, labels, page language) changes no pixels, so the page around the element says more.
  - **Site name:** a site under a path is named with its path, "jo.github.io/shop", not the host alone (D-072).
  - **Plain titles and counts:**
    - Contrast and a few other common rules get plain titles.
    - The lede counts the fixes made ("14 fixes"), not the kinds of issue they cover ("3 of them").

## Options

- (A) fix each in the report and the preview step (chosen)
- (B) leave the report as it was and keep the demo shop small

## Chosen

A. B would hide the problems from the one audience the demo is for.

## Consequences

- **`region` and `landmark-one-main`** keep axe's own titles, because existing tests pin those words. `link-name` got a plain title in D-084, with the owner's approval.
- **A future fix that changes pixels** (contrast, for one) will need the after shot again, next to this one.
