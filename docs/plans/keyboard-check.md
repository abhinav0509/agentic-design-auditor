# Plan: keyboard check (FR-36, report only)

- **Date:** 2026-12-28
- **Status:** built on 2026-12-28 (D-103), with the three suggested answers below. The demo shop has no planted keyboard problem yet.
- **Goal:** Tenji moves through each page with the Tab key, as someone who cannot use a mouse does, and shows where that goes wrong. It fixes nothing.

## What a visitor to the report sees

- **The path on a real screenshot:** numbered stops, 1 to the last, with the same list in words below it. The picture alone would shut out people who cannot see it.
- **Problems,** each with its stop number, a picture and what it means for a person.
- **"A person should check these",** for anything the test cannot prove.
- **What was not checked,** always.

## What it can prove, and what it cannot

| Check               | Counted as a problem                                                                                                          | For a person to check                                                                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Focus gets stuck    | Tab stays on one control and never moves on                                                                                   | Tab goes round a small group and never leaves. An open dialog does this on purpose                                                                         |
| Focus is not seen   | The screen is identical with and without focus, or focus lands on something with no size                                      | The change is very small                                                                                                                                   |
| Control not reached | It says it is a control (`role="button"`, `link`, `checkbox`), is visible and enabled, and neither direction ever stops on it | Something reacts to a click but is not marked as a control; a real button taken out of the Tab order; parts of tabs, menus and grids, which use arrow keys |
| Order jumps         | Never                                                                                                                         | Focus moves back up the page, or the page sets its own order with a positive `tabindex`. Only a person can say if it is confusing                          |

## Staying safe on someone else's site

- **Only two keys:** Tab and Shift+Tab. Never Enter, Space, Escape or arrow keys, and never a click.
- **Nothing is sent.** From the first key press, every request is blocked and noted, and so is any move to another page.
- **Moving focus can still run the site's own code,** such as opening a menu or checking a field. That happens to any visitor who presses Tab. The path may then differ from the first picture, so Tenji notes it.
- **Its own page load,** after the normal scan, so it cannot change the other results.
- **A limit of 100 stops a page.** Past that, the report says the rest was not checked.

## What a quick probe showed

A throwaway script ran on the local copy of the sample shop and nine tiny made-up pages.

- **Shop, 6 pages:** 7 to 13 stops each. Shift+Tab made the same number of stops, and Tab left every page.
- **Speed:** walking a page took under 0.1 seconds. Comparing pictures took about 0.07 seconds a stop, so roughly a second a page on a laptop.
- **Found as expected:** a stuck field, a two-button loop, removed focus outlines, and an order set by `tabindex`.
- **The browser can list click handlers,** so a clickable box that Tab skips can be found. It cannot say if that box matters.
- **Needs care:** controls inside frames and web components show up as their container. A group of radio buttons is one stop, which is correct.

It also means the sample shop has no problem of this kind to show, as far as the probe looked. The evaluation needs its own pages.

## Steps

Each starts with a failing test (CLAUDE.md), behind a switch until the last one.

1. **Labelled cases first.** 39 small pages, good and broken, labelled by hand before any code. Good ones include a dialog, tabs, a radio group, a skip link, a custom focus style on the parent, and a card whose link covers it.
2. **The walk.** Both directions, the stops, and a safe end. Misuse tests first: a page that submits, posts or moves away on focus must not succeed.
3. **The four checks,** sorted into "problem" and "a person should check".
4. **The path picture** and its list in words.
5. **Storage and report.** Problems are stored like the other report-only ones, and uncertain ones in the list from D-094. The path needs one small migration.
6. **Evaluation, then turn it on.** Misses and false alarms are counted against the labels, with a judge that does not use the checks' own code. Then the README, decisions and public wording.

**Ready when:** no good page gets a false problem, every provable fault in the cases is found, every uncertain one goes to a person, and nothing is ever submitted.

No AI is used, so it adds no cost for each check.

## What it will not do

- Say that a site "works by keyboard". It can only say what it found.
- Test Enter, Space, arrow keys, menus that open, or what happens after a dialog opens.
- Judge whether a visible focus mark is strong enough.
- Test phones, or with a real screen reader.
- Look inside frames from other sites.
- Suggest fixes. That may come later, one kind at a time.

## Questions for the owner

1. **A loop that never ends: problem, or for a person?** Suggested: for a person, because an open dialog does it on purpose. Tenji could press Escape to find out, but that can close or cancel things on the site.
2. **A jumping order: always for a person?** Suggested: yes.
3. **Show it in the free check and the demo too?** Suggested: yes, both, as it costs nothing to run. The demo shop would need a planted keyboard problem, which is a separate change in that project.
