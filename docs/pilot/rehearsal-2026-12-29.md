# Rehearsal on the sample shop, 2026-12-29

One full run of the kit on our own demo shop, on one computer, with a throwaway database. The shop was made with problems in it, and the person checking knew it. So this tests **the kit**, not how good Tenji is.

## What happened

| Step      | Result                                                                                                           |
| --------- | ---------------------------------------------------------------------------------------------------------------- |
| Hand list | 26 things, written down before the results were seen. No real screen reader or phone was used                    |
| Scan      | 6 pages, 3 min 32 s, $0.39 for the AI                                                                            |
| Report    | 26 elements flagged, in 7 problems. 18 fixes and 2 questions                                                     |
| Decisions | 11 accepted, 2 edited, 2 rejected (one with a reason), 1 question answered, which made one more fix              |
| Count     | `pnpm site results` matched what was done: 19 offered, 4 not decided                                             |
| Delete    | 49 pictures and all page text gone. The old report link answers "not found". Only the permanent logs still exist |

The step with a pull request was left out on purpose.

## The hand list against the report

Of the 26, Tenji reported 20 as problems and put 1 under "A person should check these". It missed 5:

- the very faint borders of the form boxes
- name and email boxes that don't tell the browser what they are for
- no link to skip the menu
- four products that all open the same page
- a menu that doesn't show which page you are on

Not all five break a rule. The faint borders are the clearest case, and the report does not say that Tenji doesn't check them.

## What to fix

1. **The kit did not say how to delete on the live site.** The command has to run next to the live pictures, so not from a laptop. It needs a one-off Cloud Run job, which does not exist yet. Do this before the first pilot.
2. **"Links need words that say where they go" shows as "Found"** although the fix for the basket picture solves it too. An owner would think nothing was done.
3. **A number box is announced as `“Quantity": "1”`** in the report, with stray quote marks.
4. **The report should say that it doesn't check the borders of form boxes.**
