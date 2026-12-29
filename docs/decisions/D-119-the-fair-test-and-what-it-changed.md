# D-119: A fair test on other people's pages, and what it changed

- **Date:** 2026-12-30
- **Decision:** Tenji is measured on the W3C's ACT test pages: 1,197 small pages written by other people, each with an agreed right answer. The results are in `docs/evals/2026-12-30-act-v1.md`, misses and false alarms included.

## Why these pages

- Nobody at Tenji wrote the pages or the answers.
- Two thirds of them have nothing wrong, so false alarms are counted too.
- **It is not a blind test of the engine.** The makers of axe test against the same pages. It is a fair test of what Tenji adds, leaves out and says.

## What it changed

- **A page whose network never goes quiet was lost.** Tenji waited 30 seconds for quiet, then said the page could not be loaded. A chat widget or a video is enough to cause it. Tenji now waits a little, then checks the page as it is.
- **A page that sends its visitors on was lost** in the same way. Tenji now checks the page they end up on.
- **A keyboard trap was found on some runs and not on others** (FR-36). Its code pulled the focus back a moment after Tab. The walk now waits a moment before it decides.
- **A page forced on its side is now reported** (FR-50).
- **A page that seems marked with the wrong language is listed for a person** (FR-50). Code only counts small common words, so it stays quiet on short text, on languages it has no words for, and on close cousins such as Danish and Norwegian.

## What it did not change

Nothing was added only to raise the number. Sound and video, better words for headings and labels, and what a page does after a button is pressed are still not checked, and the report says so.
