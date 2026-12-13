# D-074: Every problem's screenshot shows where it is on the page

- **Date:** 2026-12-12
- **Decision:** a report screenshot shows the flagged element with the page around it (up to 120 px on each side, at most one screen in size), outlined in yellow with a dark ring so the outline shows on any background. This changes FR-29's crops, which were cut to the element's own edges and skipped anything bigger than the screen.
  - **Page-wide problems** (the target is `html` or `body`, such as a missing language) show the page's first screen.
  - **Elements bigger than the screen** are shown one screen in size from their top-left corner.
  - **Where it shows:** each kind of issue shows its first screenshot without opening anything. The full list of elements stays behind "Show the element".
  - **The agent review's image crops are unchanged.** The model judges an image's own content, so those stay cut to the image.
- **Context:** the owner wants to walk through problems by their screenshots. A tight crop of a form field or a missing language says nothing about where on the page the problem is, and the main reader is not technical (PRODUCT.md).
- **Options:**
  - (A) a screenshot with surroundings, the outline drawn in the page (chosen);
  - (B) a full-page screenshot per page, with a marker for each problem;
  - (C) the tight crop plus the CSS selector.
- **Chosen:** A. One picture per problem keeps each label on its own. B gets unreadable on long pages, and C needs technical reading.
- **Consequences:**
  - The outline is a `div` added to the page for the moment of the screenshot and then removed. This happens after axe has run, so it cannot change the findings.
  - Screenshots are larger files than tight crops. There are still at most 50 a page.
