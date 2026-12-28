# Plan: small screens, large text, touch targets and dark theme (FR-37, report only)

- **Date:** 2026-12-29
- **Status:** built 2026-12-29 with the three suggested answers (D-105).
- **Goal:** Tenji looks at each page in the ways it misses today: on a very narrow screen, with text twice as big, with a finger instead of a mouse, and in the site's dark theme. It fixes nothing.

## Who it helps

- **People who zoom in** see a wide page as if it were a narrow one. At 400% on a laptop, that is 320 pixels wide.
- **People with low vision** who make the text bigger lose words when a box does not grow with them.
- **People with shaky hands,** or using a phone on a bus, miss small buttons that sit close together.
- **People who use a dark theme** get colours that nobody may have checked.

## What it can prove, and what it cannot

| Check                     | Counted as a problem                                                                                        | For a person to check                                                             |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Sideways scrolling at 320 | Ordinary content, such as text or a form, makes the whole page wider than the screen                        | A table, picture, chart, map or video is the cause. These may need the width      |
| Words cut off at 320      | A box hides part of its words, and shows them on a wide screen                                              | It is shortened on purpose, with "…" or a set number of lines                     |
| Words cut off at 200%     | The page is zoomed to 200%, and a box hides words it showed before                                          | Only the text is made twice as big, and a box hides words. Zooming may still work |
| Small touch targets       | axe's own `target-size` rule: smaller than 24 by 24 pixels, with too little space around it                 | What axe cannot decide                                                            |
| Dark theme                | Faint text that is only faint there, when the site changes for people who ask their device for a dark theme | What axe cannot decide                                                            |

## One cause, one entry

- The same element on several pages is one entry, with the pages listed. This is how the report already treats repeats.
- When a page scrolls sideways, only the innermost element that is too wide is named, not every box around it.
- Words already cut off on a normal wide screen are listed once, not again for each view.
- Text that is faint in both themes stays the one problem it is today. The dark theme adds only what is new.

## What a quick probe showed

A throwaway script ran on a local copy of the sample shop and 14 tiny made-up pages.

- **A real finding:** at 320 pixels, the chart on the shop's About page makes the whole page 500 pixels wide. It is a chart, so it would go to a person. Nothing else in the shop came up.
- **Found as expected:** a fixed-width box, a wide table, a long word, words cut off by a fixed height, words cut off only when the text is bigger, two tiny buttons side by side, and faint text only in a dark theme.
- **Correctly quiet:** a table in its own scrolling box, words hidden for screen readers only, and tiny buttons with space around them.
- **Speed:** about half a second a page for all four checks on a laptop. The live server is slower.
- **A long word is a special case.** The page scrolls, but no element is wider than the screen, so the check must name the element that holds the word.

It also found that **axe leaves its touch target rule off** unless it is asked for. The report says "Every automated rule in axe-core", which is not quite true today. This stage should turn that rule on and correct the sentence.

## Staying safe

- It only loads the page again and looks. No clicks, keys or forms.
- Each view is a separate load, so it cannot change the other results.
- Making the text bigger changes only Tenji's own view of the page.

## Steps

Each starts with a failing test (CLAUDE.md), behind a switch until the last one.

1. **Labelled cases first.** About 30 small pages, good and broken, labelled by hand. This time they include **pictures, long words and other currencies**, because Stage 2's cases had none and missed a real fault (D-104).
2. **Touch targets and dark theme.** Both use axe, so they are the smallest.
3. **Sideways scrolling and cut-off words** at 320.
4. **Large text,** by zoom first and then by text size alone.
5. **Report.** Problems join the others with a picture taken in that view and a label such as "At 320 pixels wide". Uncertain ones join the list from D-094.
6. **A second round of unseen pages, and a run on the real sample shop** before it is turned on. Then the README, decisions and public wording.

**Ready when:** no good page gets a false problem, every provable fault in the cases is found, every uncertain one goes to a person, and the result on the real shop matches what a person sees.

No AI is used, so it adds no cost for each check. It may need one small migration, to store which view a problem belongs to.

## What it will not do

- Test a real phone, a real finger, or turning the phone sideways.
- See a dark theme switched on by a button.
- Judge whether a layout looks good, only whether words are lost or the page scrolls sideways.
- Repeat the keyboard check at each size. Menus often change on a phone, so this may be worth adding later.
- Suggest fixes. That comes later, one kind at a time.

## Questions for the owner

1. **A wide table or picture: problem, or for a person?** Suggested: for a person. The guidelines allow both to be wide when the meaning depends on it.
2. **Words lost only when the text alone is made bigger: problem, or for a person?** Suggested: for a person. Zooming the whole page is an accepted way to get bigger text, so this alone does not prove a barrier.
3. **Touch targets: 24 pixels, or the stricter 44?** Suggested: 24. It is the size in the common level of the guidelines, and axe already measures it.
