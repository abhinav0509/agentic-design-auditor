# D-105: Small screens, large text, touch and the dark theme are checked by loading the page again

- **Date:** 2026-12-29
- **Decision:** `checkViews` loads each scanned page four more times and looks at it (FR-37, `docs/plans/small-screens.md`): wide and light, 320 pixels wide, 640 pixels wide (a 1280 laptop zoomed to 200%), and in the dark theme. It is on in the app and the command line, and it fixes nothing.

## Choices

- **Two lists, as in D-103.** Provable faults are problems. A wide table or picture, words shortened on purpose, and words lost only when the text alone grows go to "A person should check these" (D-094). The owner agreed to these.
- **Compared with the wide page.** Words already hidden there are never blamed on the small screen.
- **One cause, one entry.** The innermost element that would not fit on its own is named. What it stretches is left out, and so is text that is faint in both themes.
- **Touch targets are 24 pixels,** by axe's own `target-size` rule. axe leaves it off by default, so the report now says "the rules that axe-core runs by default" instead of "every automated rule".
- **Stored with what is there.** The view and its picture sit in a finding's `evidence`. One new column, `pages.views` (migration 0029), says whether the checks ran, so the report never claims a check that did not.

## Consequences

- **Each page takes longer,** because every load waits for the network to go quiet. A failure here never fails the scan: the report then says these views were not checked.
- **A dark theme switched on by a button** is not seen, and no real phone is used.
