# D-121: A page that never closes does not hold up a scan

- **Date:** 2026-12-30
- **Decision:** The scanner waits at most two seconds for a page to close, then goes on (FR-05, FR-36, FR-37).

## What happened

A keyboard test hung on GitHub until its 60 second limit. Repeating the same check found the cause: on a
page that replaces itself when focus lands on it, the browser failed to confirm that the page had closed
in 5 of 509 runs, and in 4 of 518 when repeated. The check had already finished its work. Tenji waited for
that confirmation with no limit, so a real scan could have hung in the same way.

## Decision

The scanner closes every page through `closePage`, which waits at most two seconds and then goes on. The
page left behind goes away when its browser window closes. In the repeat runs that took a few milliseconds,
even after a stuck page.

## What this does not cover

Other steps still have no limit of their own. No run got stuck in one, so none was added.
