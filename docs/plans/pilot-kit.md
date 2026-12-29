# Plan: proof on three real sites (Stage 6, M3)

- **Date:** 2026-12-29
- **Status:** the owner agreed to the three suggested answers on 2026-12-29. Step 1, deleting a site's data, is built (D-110). It has not been used on the live database. Step 2, the reason box and `pnpm site results`, is built (D-111). Step 3, the five files in `docs/pilot/`, is written. Step 4, the rehearsal, is done: see `docs/pilot/rehearsal-2026-12-29.md`.
- **Goal:** find out if Tenji's fixes hold up on sites it was not made for, and what it misses.
- **Who does what:** the owner finds the people and sends every message. Tenji's builder prepares the kit and contacts nobody.

## Why this matters

So far the results come from small pages written for the tests, and from one sample shop. The same person wrote the pages, the labels and the checks. Three owners who accept, change or reject real fixes say more than another feature.

## What must be true before the first site

A look at the code found these gaps. The first one blocks a pilot.

| Gap today                                                                     | Why it matters                                                                    | Smallest fix                                                                                     |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **A site's data cannot be deleted.** The addendum (2.11) promises it          | An owner may ask at any time. The report holds pictures and text from their pages | One command: shows what it would delete, asks, then deletes one site's scans, pictures and links |
| **Rejecting a fix takes no reason** (D-055)                                   | "Rejected" alone does not say what was wrong                                      | An optional box next to Reject. The database already has the column                              |
| **Nothing counts the results**                                                | Counting by hand invites mistakes                                                 | One read-only command that prints the counts for a site                                          |
| **Fixes made without the site's code cannot be accepted or rejected** (D-056) | An owner who shares only an address leaves no decision behind                     | Not built. The owner's answers go on a sheet                                                     |

## The kit

Short files in `docs/pilot/`, in plain words:

1. **The ask.** A short message the owner can send, and a one-page explanation: what Tenji does, what it does not do, how long it takes, and that they can stop at any time.
2. **Permission and data note.** What is stored, where it goes (Google Cloud in the US, the database in Mumbai, the AI service at Anthropic), who sees it, and how to have it deleted. The site's owner says yes in writing **before** any scan.
3. **How to run it.** Step by step, from the first scan to the last question.
4. **The record sheet.** One per site (below).
5. **Testing with disabled people.** A short guide (below).

The data note is a draft in plain words, not legal advice. The addendum asks for a data agreement before pilots, so the owner should have the note checked, above all for a site with visitors in the EU or UK.

## Running one site

1. The site's owner says yes in writing, and proves the site is theirs (D-060).
2. Look at the sitemap together. The app takes the home page and the first pages listed there, 10 at most, and nobody can pick them in the app. Pages behind a log in, and pages that show people's details, must not be among them.
3. **Check the pages by hand first,** for about 30 minutes, with the keyboard and a screen reader. Write down every problem **before** opening Tenji's report, so its answers do not shape the list.
4. Run the scan. The sample shop's six pages cost about $0.40.
5. Go through the report with the site's owner. They decide on every fix. The builder does not argue for one.
6. If the code is connected: open one pull request. Their developer reviews and merges it. Tenji never does.
7. Scan again after the merge, and note what is really gone.
8. Ask four questions: What was useful? What was wrong? What was confusing? Would you use it again?

## What to record

| Record                                                           | Where it comes from                                                   |
| ---------------------------------------------------------------- | --------------------------------------------------------------------- |
| Fixes accepted, edited, rejected, and questions answered         | The new command, when the code is connected. The sheet when it is not |
| Why a fix was rejected or edited                                 | The new box, or the sheet                                             |
| **Wrong fixes:** accepted at first, and found to be wrong later  | The sheet                                                             |
| **Missed problems:** on the list made by hand, not in the report | The sheet                                                             |
| **False alarms:** in the report, and not a problem for anyone    | The sheet                                                             |
| Problems still gone after the merge                              | The second scan                                                       |
| Time and cost of the scan                                        | The new command                                                       |

**Three sites are too few for percentages.** The write-up gives counts, such as "9 of 14 fixes accepted", and shows the bad results next to the good ones. This is decided now, before there are results.

## Testing with disabled people

The guide covers, in about two pages:

- **Who:** people who use a screen reader, only a keyboard, or enlarged text every day. Not someone pretending to.
- **Pay:** agreed in writing before the session, and paid in full even if the session ends early or finds nothing. The rate is the one any skilled tester would get.
- **Before:** ask what they need. They use their own device and settings. Test the call and the shared documents with them first.
- **During:** give a real task, such as "find a mug and ask about it". Do not help or explain. Test the site, never the person.
- **After:** ask what stopped them and what they would fix first. Compare that with Tenji's report.
- **Consent:** ask before recording, and again before quoting. A name is used only with a yes.
- **What it proves:** what happened to one person on one site. One person does not speak for everyone, and a good session does not make a site compliant.

## Steps

Each one stops for the owner's yes.

1. **Delete a site's data.** Failing tests first: it must never touch another site or organisation, and it shows what it will delete before it asks. The first run on the live database needs its own yes.
2. **A reason with Reject, and the counting command.** Failing tests first.
3. **The kit's files.** Words only.
4. **A full rehearsal on the sample shop,** from the ask to the sheet, then a deletion on a local copy of the database.
5. **The owner finds the first site.** Do one, fix what went badly in the kit, then do the other two.

**Ready when:** the rehearsal needs no step that is not written down, and a deleted site leaves nothing behind except the audit log's hashes.

## Risks

- **Finding three owners may take weeks.** It does not depend on Tenji, so it is worth asking around now.
- **A friend may be too kind.** The list made by hand is there for that, and so are the reasons.
- **Backups keep deleted data** until they are deleted too. The data note must say how long that is.
- **A real site may break the scan.** That is a result too, and goes in the write-up.
- **Built sites (React and others)** can be scanned, but pull requests work only when the page's own HTML is in the code.

## Questions for the owner

1. **Which sites?** Suggested: at least one with its code on GitHub in plain HTML, so one pilot goes all the way to a merged fix. The other two can share only their address.
2. **Naming them in the case study?** Suggested: only with a written yes. Otherwise say what kind of site it is, such as "a small pottery shop".
3. **Paid testers?** Suggested: two sessions, one with a screen reader user and one with someone who uses only a keyboard. The owner sets the budget and pays them.
