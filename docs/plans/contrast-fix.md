# Plan: fix weak contrast (FR-18)

- **Date:** 2026-12-28
- **Status:** building. Steps 0 to 5 are done, and the first part of 6; nothing a user sees has changed.
- **Goal:** Tenji suggests a readable colour for faint text, tests it, and a person decides.

## What the sample shop shows

The check of 27 December flagged six faint texts on three pages: `#a8643a` on `#f6f1e8`, 4.1 to 1, where 4.5 is needed.

All six come from one line in `style.css`:

```css
.grid p,.price{color:var(--clay);...}
```

- `#a15d33` is the nearest darker shade of the same clay that passes, at 4.52 to 1.
- With that one value changed, axe flags none of the six. This was tried on a local copy.
- `--clay` is also the button colour. White on it is 4.62 to 1, which passes, so the variable itself must stay as it is.

So this is one fix, in one place, and the brand colour does not move.

## What is different from today's fixes

| Today                                                                      | Contrast needs                                                         |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| The guard allows HTML attributes only                                      | An edit to one colour value in a style sheet                           |
| One finding is one fix                                                     | One line of CSS can cause many findings                                |
| The verifier checks one element on one page                                | Every flagged element, on every scanned page that uses the style sheet |
| The model writes the fix                                                   | Code can work out the colour, so no model call is needed               |
| The report reuses the scan's picture, because pixels do not change (D-083) | A real picture of before and after                                     |

## How it picks a colour

1. Keep the hue. Darken or lighten the text in small steps (OKLCH lightness) until it passes on every background it was flagged against.
2. If the site already has a shade of the same hue that passes, prefer it. A passing colour of a different hue is never used on its own: on the shop, that would turn the clay price grey.
3. Aim a little above the limit, so rounding cannot fail it.
4. Change the text colour only, never the background.

This is arithmetic, so the same input always gives the same colour.

## How it respects a brand

- It changes the one declaration that is failing, never a variable's definition.
- The card shows before and after pictures, both colour codes, and where else the old colour is used.
- The reviewer can type their own colour. It goes through the same tests again (FR-24).

## When it asks, and when it only reports

Every contrast fix is **high** risk (v1.0 §6.3: colour changes), with an explicit confirm and never a bulk approval.

- **Asks:** the nearest passing colour is a big visible change, or the line also styles text that was already fine. That includes text that inherits the colour: the failing line may sit on a parent such as `body`.
- **Only reports:** text over a photo or gradient, text with opacity, an inline style or a colour set by JavaScript, `!important`, a rule inside `@media`, or a style sheet that is not in the site's own files.

## Steps

Each step starts with a failing test (CLAUDE.md), behind a flag until the last one.

0. **Try it first (throwaway). Done, passed: see "Trial results".** Chromium's `CSS.getMatchedStylesForNode` should give the file and position of the declaration that sets a colour. Prove it on the shop, on inherited colour and on `var()`. If it cannot, stop and rethink step 2.
1. **Done 2026-12-28. Colour maths** in `packages/core` (`contrast.ts`): ratio, nearest passing shade, same-hue choice.
2. **Done 2026-12-28, behind the scan's `causes` option, which nothing turns on yet** (`css-cause.ts`). It has to watch the page before it loads, or Chromium gives no positions. Grouping moved to step 3, with the jobs. **Find the cause** in the scanner: declaration, file and position, and group findings by it.
3. **Done 2026-12-28 (D-095, migration 0025). One job per cause.** A line's address and position name its job, and `loadColourJob` gives every faint text it styles. Nothing takes these jobs yet.
4. **Done 2026-12-28 (D-096, `colour-guard.ts`). Nothing calls it yet. Guard for CSS.** Everything outside the found position must be identical, byte for byte. The new value must be a plain six-digit hex. One file, one value. The text at the found position must be a `color:` declaration, or the guard stops: a script can change a style sheet after it loads. Test a file that starts with a byte order mark, because Chromium leaves it out of its positions.
5. **Done 2026-12-28 (D-097, `verify-colour.ts`). It also counts other text the line recolours. Nothing calls it yet. Verifier.** All flagged elements resolved, no new violations on any scanned page that uses the file, and before and after pictures.
6. **First part done 2026-12-28 (D-099, `colour-job.ts`): the job, its risk and its proposal. Left: the card, the reviewer's own colour, the pull request, undo, and the reason when there is no fix. Risk, report, review and pull request.** New risk reason `colour_change`, the card above, and undo.
7. **Free check.** For this rule, use the rendered copy, which has the site's styles inlined (D-091). The served copy loses its style sheets, so the problem would not show up there.
8. **Eval, then turn it on.** Update the README, the decision records and the public wording.

## Eval cases

Shop price, inherited colour, a shared variable, light text on dark, large text (3 to 1), two backgrounds for one line, a line that also styles good text, text on a photo, text with opacity, a rule in `@media`, `!important`, and a style sheet from another site.

**Ready when:** every fix it offers removes the problem on all pages and adds none, no variable definition ever changes, and it asks or only reports in every case marked that way.

## What it will still not do

- Hover, focus and dark theme colours. The scan does not see them, and the card must say so.
- React, Tailwind or other built sites as pull requests. They can get a suggestion in the free check only.
- Icons and borders (WCAG 1.4.11).
- Judge whether the new colour looks good. That is the reviewer's call.

## Trial results (step 0, 28 December 2026)

A throwaway script used `CSS.getMatchedStylesForNode` on a local copy of the shop (commit `1cd7f0e`) and on 27 small made-up pages.

- **Shop:** all six findings trace to one declaration, `style.css:31`. Changing that value to `#a15d33` took axe from six contrast findings to none across all six pages.
- **Should edit, 18 of 18:** direct, inherited, `var()`, specificity, order, nesting, `@layer`, `@import`, comments, CRLF and byte order mark. Each edit was proven by reloading and reading the computed colour.
- **Should only report, 9 of 9:** `!important`, `@media` (in the file and on the link), `@supports`, inline style, colour set by script, rule added by script, style tag, and a style sheet from another site.
- The first run scored 26 of 27. The byte order mark shifted the position by one, and the script was corrected.

**Not tried:** built sites, text over photos, opacity, and picking the colour.

## Decisions (Abhinav, 28 December 2026)

1. **Free check:** contrast does not count towards its three kinds, because it needs no model call. The page would then say "up to three kinds, and weak contrast".
2. **Suggestions:** show one colour, with the box to type another.
3. **First version:** plain HTML and CSS sites only, the same limit as every other pull request.
