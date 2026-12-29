# Plan: vague links (Stage 5b, FR-39)

- **Date:** 2026-12-29
- **Status:** the owner agreed to the three suggested answers on 2026-12-29. Built and switched off (D-108).
- **Goal:** when a link only says "Read more", and the page itself proves where it goes, Tenji offers to join it to the right heading. Otherwise it gives advice, as it does today.
- **Replaces:** the rule for picking a heading in section 5b of `more-fixes.md`. The probe showed that rule can pick a wrong one.

## Who it helps

- **People who jump from link to link** with a screen reader hear "Read more, Read more, Read more". They would hear "Read more Glazing for beginners".
- **People who speak to their computer** can still say "click Read more", because those words stay first.

## What it does

1. **Find.** Code looks for links whose only words are a stock phrase, such as "Read more", "Learn more" or "Details".
2. **Prove.** It looks for one heading nearby that provably belongs to the link.
3. **Suggest.** The link gets `aria-labelledby`, pointing to itself and then to that heading. Nothing changes on screen, and Tenji writes no new words.
4. **Test.** On a copy of the page, it checks the name that would be announced.
5. **Ask.** A person confirms each one.

It needs **no AI**, so it adds no cost per scan.

## What counts as proof

One of these, and only one heading may match:

- **Same address:** the heading is itself a link to the same page.
- **Same title:** the heading's words match the title of the page the link opens, and this scan already loaded that page. Tenji opens no extra pages.

Being close is **not** proof.

## What a quick probe showed

Ten tiny made-up pages, no AI. The second column is the rule in the earlier plan: use the only heading in the same card.

| Page                                   | Nearest heading     | With proof       |
| -------------------------------------- | ------------------- | ---------------- |
| Cards, each with a heading             | right               | right, or no fix |
| Heading links to the same page         | right               | right            |
| Two articles in one box                | no fix              | right for one    |
| No box around the article              | no fix              | right            |
| Heading after the link                 | right               | no fix           |
| Heading is a section title, "Our news" | **wrong**           | no fix           |
| Heading is the author's name           | **wrong**           | no fix           |
| Two cards with the same heading        | **same name twice** | no fix           |
| Heading is hidden                      | **wrong**           | no fix           |
| "here" inside a sentence               | advice              | advice           |

So asking for proof gives fewer fixes, and none of these were wrong. I wrote both the pages and the rule, so this shows the idea works, not how often it will help on real sites.

It also showed that a reference to a missing `id` is ignored silently, so the test step must read the announced name, not just check that the attribute is there.

## When it offers no fix

The advice stays in the report. No fix is offered when:

- no heading is proven, or more than one is
- two links to different places would get the same name
- the link sits inside a sentence. Better words are the right fix there.
- the link already has `aria-label`, `aria-labelledby` or `title`
- the heading is hidden, empty or very long
- an `id` it needs is used twice on the page

## Safety

- **Guard:** only `aria-labelledby` and a new `id` on that link, and a new `id` on that heading. The link's own `id` comes first. An existing `id` is used as it is and never changed. Words, `href` and structure cannot change.
- **Risk:** medium, so it is confirmed one at a time and never in bulk. High where the risk rules already say so, such as a payment page.
- **Page text is never an instruction.** Headings and titles are only compared, and no AI reads them for this.

## What the test step checks

- The announced name starts with the words on screen and then has the heading.
- No other link on the page has that name and goes somewhere else.
- axe finds nothing new.

## In the report

It stays **advice, not a problem**, and never adds to the problem count. The guidelines allow "Read more" when the text around it makes the purpose clear. If the AI review flagged the same link, the two become one entry.

## Steps

Each starts with a failing test. All of it stays behind a switch.

1. **Labelled pages:** about 24, and at least 12 where the right answer is no fix. They include the four wrong picks above, and a heading that contains instructions to Tenji.
2. **Find and prove,** in the scanner.
3. **Guard and risk,** starting with misuse tests.
4. **Test on a copy, save and show it** in the report.
5. **Pull requests** for plain HTML sites, with undo, as for other fixes.
6. **Turn it on,** only if no labelled page gets a wrong name.

## Limits

- **English phrases only** at first. Links in other languages still get the AI review's advice.
- **The title proof needs the other page in the same scan.** A scan covers up to 10 pages, so on a bigger site many links will need the same-address proof.
- **The demo cannot show it.** The search found no vague links on the sample shop.
- **How often it helps on real sites is not known.** The pilot sites in Stage 6 would tell us.

## Questions for the owner

1. **Only offer a fix with proof, even if that means fewer fixes?** Suggested: yes.
2. **Find links by a fixed list of phrases, or use the AI review's flags?** Suggested: the fixed list. It costs nothing and gives the same answer every time.
3. **Add a "Read more" link to the demo shop so visitors can see it?** Suggested: not now. It would be a separate change to the live demo.
