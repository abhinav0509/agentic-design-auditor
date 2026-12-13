# D-089: The demo counts problems the way the report does

- **Date:** 2026-12-13
- **Decision:** the demo's summary and its page rows count causes, not rule hits. Two images with no text alternative on one page are one problem, and so is a broken list that fires both `list` and `listitem`. The cause groups come from the report (`causeOf`, D-085).
- **Context:** the design review (13 Dec) found the demo saying "found 23 problems" while the report it opens said 5. A visitor who clicks through should see the same number.

## Options

- (A) count causes in the demo with the report's own grouping (chosen)
- (B) count elements in both
- (C) leave them different and explain it

## Chosen

A. The report already counts causes, and its first line is the number people remember. Using the same function means the two numbers can't drift apart.

## Consequences

- The page dots show causes per page. A cause found on two pages counts once in the total.
- The existing demo tests kept their numbers, because each of their findings was a different cause.
