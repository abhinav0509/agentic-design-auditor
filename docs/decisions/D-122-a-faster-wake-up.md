# D-122: A sleeping server wakes sooner

- **Date:** 2026-12-30
- **Decision:** The image carries its code already prepared by Node, and a start with no new migration asks the database once (NFR-04).

## Why

The live server sleeps when nobody visits. Google's logs show it took 8 to 14 seconds to wake, and one visitor waited 16 seconds for the demo page. Keeping it awake would cost about $52 a month.

## What takes the time

In one start of 11 seconds, the file storage was ready after 0.7 seconds. The rest was loading the code on one processor, and 11 trips to a database on another continent, one after the other.

## What changed

- `migrate` first asks which migrations were applied. When none is missing, it stops there. Before, it took a lock and asked six times. A start now makes 6 trips, not 11. When something is missing, the lock and the transaction work as before.
- The image build loads the app once with `NODE_COMPILE_CACHE` set. On a Mac this cut loading from about 0.6 to 0.35 seconds.

## Not known yet

The gain on the live server is not measured. It can only be seen once this image runs there.
