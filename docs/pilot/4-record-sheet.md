# 4. Record sheet

Copy this file for each site, and **keep the copy out of this repository,** which is public. Write counts, never percentages: three sites are too few.

## The site

|                                                  |     |
| ------------------------------------------------ | --- |
| What kind of site (no name unless they said yes) |     |
| Pages checked                                    |     |
| Built with (plain HTML, WordPress, React)        |     |
| App, command line or free check                  |     |
| Code connected                                   |     |
| Date, time taken and cost of the scan            |     |
| Pages that could not be opened                   |     |

## A. Found by hand, before the report was opened

Finished at: [time]. In the last column write **yes**, **no**, or **part**.

| #   | Page | Where | What is wrong | Who it stops | Did Tenji report it? |
| --- | ---- | ----- | ------------- | ------------ | -------------------- |
| 1   |      |       |               |              |                      |

**Missed problems** are the rows that say **no**.

## B. Fixes

From `pnpm site results`, or by hand when there were no buttons.

|                       | Count |
| --------------------- | ----- |
| Offered               |       |
| Accepted as they were |       |
| Edited, then accepted |       |
| Rejected              |       |
| Not decided           |       |
| Undone later          |       |

| Fix | What they did | Why, in their words |
| --- | ------------- | ------------------- |
|     |               |                     |

## C. Wrong fixes

Accepted at first, and found to be wrong by anyone, at any time. This is the most important table.

| Fix | What was wrong | Who noticed, and when | Did it reach the live site? |
| --- | -------------- | --------------------- | --------------------------- |
|     |                |                       |                             |

## D. False alarms

In the report, but not a problem for anyone.

| What it said | Why it is not a problem | Listed as a problem, or under "A person should check these"? |
| ------------ | ----------------------- | ------------------------------------------------------------ |
|              |                         |                                                              |

## E. After the merge

|                                        | Count |
| -------------------------------------- | ----- |
| Problems the merged fixes should solve |       |
| Really gone in the second scan         |       |
| New problems the fixes caused          |       |

## F. In their own words

1. Useful:
2. Wrong:
3. Confusing:
4. Would use it again, and why:

## Rules for the write-up, agreed before any results

- Show A, C and D next to B. Never show only the good numbers.
- Write "9 of 14 fixes accepted", not a percentage.
- Say who chose the sites and that they know you, if they do.
- Never write that a site is compliant or accessible because of Tenji.
- Name a site, or show its pages, only with a written yes.
