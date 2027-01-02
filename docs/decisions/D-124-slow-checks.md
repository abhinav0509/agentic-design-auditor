# D-124: A heavy page no longer stalls a check, and the page says how far it is

- **Date:** 2027-01-02
- **Decision:** During a check, 3D graphics are drawn once a second. The live page names the page being checked and stops following by the clock. The keyboard check waits for parts that fade in, and pictures a repeated control once.

## Why

A free check of a real portfolio took 27 minutes. Its live page stopped after five minutes with no word, because Google cuts a request there.

## What took the time

The site's home page draws 3D graphics at every frame. A server has no graphics card, so the processor draws them. Open for about 10 seconds with nothing done to it, that page used 64 seconds of processor time; the sample shop used 1. The server has one processor, and a check opens each page several times.

## What changed

- **3D graphics.** `openPage` lets a page draw one whole 3D frame a second. Its code runs as before, and pictures still show the graphics. The same page now uses 12 seconds. For a full check of four pages (two of that site, two of the shop) processor time went from 672 to 106 seconds on a Mac.
- **Following a check.** The page stops after 4 minutes by the clock, with its "Keep watching" link. It used to count 180 looks, and on a busy server each look was slow.
- **How far it is.** A scan saves its list of pages when it starts (`scan_runs.planned_urls`), so the page can say "Checking page 3 of 10". Older scans have no list, and nothing is guessed for them.
- **Parts that fade in.** The keyboard check waits up to a second for the part of the page a control is in. If that part stays fully transparent, no one can see the control or its mark, so it is a problem. Before, the answer changed from run to run.
- **Repeated controls.** A control whose mark was seen is not pictured again on the next page when its code, size and focused style are the same. Problems are still judged on every page.

## Tried and dropped

- Pictures of only the area round a control. They looked cheaper on a still page, but made the whole check slower on pages that move.
- No 3D at all. It is the cheapest, but a site that needs it could break, and the report's pictures would miss it.

## Limits

- The new time on the live server is not measured yet.
- A part that only appears after further scrolling counts as transparent at the checked window size, 1280 by 800.
- An opening screen that covers the page and does not move can still hide a control's mark when it is judged.
- 3D drawn in a worker is not slowed down.
