# D-109: Show each page's headings as an outline, and never fix them

- **Date:** 2026-12-29
- **Decision:** the report lists each page's headings in order and marks every skipped level (FR-40, `docs/plans/more-fixes.md`, part 5c). Tenji offers no fix for them.

## Choices

- **No fix.** The right level depends on the whole page, changing it can change the look, and one change moves the problem to the next heading. The owner agreed to report only.
- **From the browser's accessibility tree.** It is what a screen reader gets: hidden headings are left out, and a level set with `aria-level` counts. Playwright's own page tree was tried first and ignored `aria-level` on a real heading, so it showed the wrong level.
- **The same jumps as axe.** A jump is a heading more than one level below the one before it. The first heading is never a jump. The tests compare the outline with axe on every labelled page.
- **The outline adds nothing to the number of problems.** axe already reports skipped levels as one.
- **Every scan reads them.** It is one question to a page that is already open, so there is no switch. If it fails, the scan goes on and the report shows no outline for that page.
- **Stored with the page** in `pages.headings` (migration 0030). Null means they were not read, so the report never says a page has no headings by mistake.
- **At most 200 headings a page,** and 200 letters each. The report says when a list was cut short.

## Consequences

- **Headings inside a frame** (`iframe`) are not listed.
- **Text that only looks like a heading** is not found. A person still has to spot that.
