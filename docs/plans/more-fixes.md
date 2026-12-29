# Plan: more fixes, one kind at a time (Stage 5)

- **Date:** 2026-12-29
- **Status:** the owner agreed to the three suggested answers on 2026-12-29. 5a is built and switched off (D-106). It waits for a real test run, which costs AI credit. 5b is built and switched off (D-108). 5c has not started.
- **Goal:** Tenji can fix links and buttons that have no name, and suggest clearer words for vague links. For heading order, this plan recommends **not** fixing it automatically.

## Who it helps

- **Screen reader users** hear only "link" or "button" today, and have to open it to find out what it is.
- **People who jump from link to link** hear "Read more, Read more, Read more".
- **People who speak to their computer** need a name they can say.

## At a glance

| Kind                                 | Safe to fix automatically?                | Suggested                                          |
| ------------------------------------ | ----------------------------------------- | -------------------------------------------------- |
| 5a. Links and buttons with no name   | Yes, with a person's yes on each          | Build first                                        |
| 5b. Vague links, such as "Read more" | Only when the page itself says what it is | Build second, using only words already on the page |
| 5c. Headings that skip a level       | **No**                                    | Report only, and show the page's outline           |

## 5a. Links and buttons with no name (`link-name`, `button-name`)

**What the fix does**

- **A picture is the only thing inside:** Tenji looks at the picture and writes its `alt`. That names the link, and solves the missing description too. The words say where the link goes, not what the picture looks like.
- **An icon is the only thing inside:** it adds `aria-label`, but only when something on the page proves the purpose: a link to a known site such as Instagram, a phone or email link, or the title of the page it opens.
- **Nothing inside at all:** it asks. An empty link may be a mistake that should be removed.

**When it asks instead**

- An icon button with no other clue. Tenji cannot see icons drawn in code, and a wrong name is worse than none.
- Two clues that disagree.

**Guard:** only `aria-label` on that link or button, or `alt` on a picture inside it. Never `href`, `title`, `role`, words or structure. A name may not be a web address, a file name, or just "link", "button" or "icon".

**Risk:** at least medium, so never approved in bulk. High inside a form, or on a basket, login or payment page, as today.

**Check:** the problem is gone, nothing new appears, and the announced name is the one proposed.

## 5b. Vague links

> A later probe found that picking the nearest heading can give a wrong name. `vague-links.md` has the current plan.

The AI review already flags these. No automated rule can say whether "Read more" is clear, so "the problem is gone" cannot be measured in the same way. That needs a narrower fix.

**What the fix does:** the link keeps its words and also points to a heading already on the page. "Read more" is then announced as "Read more Glazing for beginners". It uses `aria-labelledby`, so Tenji **writes no new words**. Speaking the words on screen still works, because they come first.

**When it asks or only suggests**

- No heading in the same card or section, or more than one that could fit.
- The heading does not match the title of the page the link opens.
- Links such as "here" inside a sentence. Better words are the right fix there, so Tenji only suggests them, as it does today.

**Guard:** only `id` and `aria-labelledby`, only on that link and that heading. The link's own `id` must come first. No existing `id` may change.

**Risk:** medium, one at a time.

**Check, by code:** the name starts with the words on screen, contains the heading, and no other link on the page that goes somewhere else has the same name.

It stays **advice, not a problem**. The guidelines allow "Read more" when the text around it makes it clear.

## 5c. Heading order: not safe to fix automatically

- **The right level is a judgement about the whole page.** After an `h1`, an `h3` may need to move up, or a missing `h2` may need to be written. Code cannot tell which.
- **It changes the look.** With a browser's own styles, turning an `h3` into an `h2` makes it 24 pixels instead of 18.7. A site's style sheet can change much more.
- **One change moves the problem.** The probe fixed the first heading only, and axe then flagged the next one.
- **The way round it is not solid.** `aria-level` keeps the look and satisfies axe, but the page tree Tenji reads still announced the old level. Tenji should not offer a fix that its own tools disagree about.
- **It would weaken the guard,** which never lets a fix change an element's type.

**Instead:** show the page's headings as an outline, with the jump marked, so a person can decide. axe calls this good practice, not a failure of the guidelines.

## What a quick probe showed

15 tiny made-up pages, no AI:

- An icon link and an icon button with no name are both flagged, and one `aria-label` clears each.
- A link around a picture with no `alt` breaks two rules at once, and one good `alt` clears both. With `alt=""`, the link has no name.
- Pointing "Read more" at its heading gives "Read more Glazing for beginners".
- The sample shop has **one** link with no name, no vague links that the search could find, and no skipped headings. The demo could show 5a, but not 5b.

## Steps

Each kind is its own small change behind a switch, with a failing test first (CLAUDE.md). I stop after each one.

1. **5a, labelled cases:** about 16, and at least 5 where the right answer is to ask. They include a trap: a page whose text tells Tenji what to write.
2. **5a, guard and risk,** starting with misuse tests.
3. **5a, prompt and a real test run.** This costs AI credit, and I would ask first with an estimate.
4. **5a on,** only if no fix is wrong.
5. **5b,** the same way. If code alone can pick the heading reliably, it needs no AI.
6. **5c, the outline,** report only.

**Ready when:** every fix offered removes the problem and adds none, every name is right by its label, and every ask-case asks.

## Risks

- **A wrong name sounds right.** That is worse than no name, and no automated check can catch it. This is why a person confirms each one.
- **The prompt changes,** which would make every older recorded answer stale. Avoided in 5a: the new instructions go only into requests about these two problems (D-106).
- **More kinds compete for the free check's three places.** It still picks the most serious.

## Questions for the owner

1. **Icon buttons with no other clue: ask, or guess and let a person correct it?** Suggested: ask.
2. **Vague links: only words already on the page, or new words too?** Suggested: only words already on the page.
3. **Heading order: agree to report only, with an outline?** Suggested: yes.
