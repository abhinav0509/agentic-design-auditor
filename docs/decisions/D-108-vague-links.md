# D-108: Join a vague link to a heading only with proof

- **Date:** 2026-12-29
- **Decision:** when a link only says "Read more" and the page proves which heading is its own, Tenji offers to join the two (FR-39, `docs/plans/vague-links.md`). The switch is `links`. It was **turned on 2026-12-29**, when the owner asked to ship it.

## Choices

- **Proof, not nearness.** The heading links to the same page, or its words are the title of the page the link opens and this scan loaded that page. A part of a title that several pages share is the site's name and proves nothing.
- **No model.** Code finds the links from a list of English phrases, so it costs nothing and gives the same answer every time.
- **After the scan, not during it.** The proof needs the title of every page. It runs on the scan's copies, or on the site's own files when there is code.
- **Elements are found by place.** Every `<h2>` can have the same start tag, so the mapper's usual match would call them ambiguous. The place counts only if the source has as many of that tag, with the same words there.
- **The check is on the name.** No rule says "Read more" is wrong. The announced name must be the words on screen, then more, and no link to somewhere else may have it. `verify` does this for the rule `vague-link`, so pull requests use the same check.
- **Problems are compared by rule here, not by element.** axe names an element by its id, so giving it one would make an old problem look new.
- **Advice, never a problem.** The fix needs a finding to belong to, so one is stored, but the report and the demo leave it out of the problems and their number. If the AI review flagged the same link, only the fix is shown.
- **It cannot be edited by a reviewer.** The value is two ids in a fixed order, not words.

## Consequences

- **At most ten a run,** about two seconds each.
- **When there is no proof, nothing is said about it.** The AI review's advice still shows, when that review ran.
