# D-107: Pages wait for the database fewer times

- **Date:** 2026-12-29
- **Decision:** the report, its pictures and the demo page send their reading questions to the database together, in as few crossings as is safe (NFR-04).
- **Context:** the live server is in Iowa and the database is in Mumbai. One crossing takes about a quarter of a second, and a report needed 26, so it took 7 seconds or more to open.

## What changed

- **The role and the org are set in one question, and awaited.** Nothing is asked before the answer is back. A first version sent them along with the rest. The driver can hold back a question that carries a new value and let later ones pass, so a question could have run before the tenant was set. The existing link tests failed, and it never left the laptop.
- **Only reading questions that do not depend on each other go together.**
- **A share link is checked and its report read in one transaction.** The link's own org is set, and awaited, before anything of that org is read.
- **The run id is set once** (`app.run_id`), because on a new connection the driver sends every question with a value on its own.
- **Report pictures load when they come near the screen.**
- **Viewing the demo no longer writes.** The ownership token is made only when a scan needs it.

## Result, with a quarter of a second added to each crossing

| Page   | First time on a connection | After that       |
| ------ | -------------------------- | ---------------- |
| Report | 11.7 s, now 3.9 s          | 6.6 s, now 2.0 s |
| Demo   | 7.1 s, now 5.6 s           | 4.8 s, now 2.3 s |

`apps/web/src/crossings.test.ts` counts the crossings, so a new question asked on its own shows up as a failure.

## Not chosen yet

**Move the database next to the server.** That would remove nearly all of this wait, without changing any address. It means a new database project and moving the live data, so it is the owner's decision.
