# Tenji

Tenji finds what shuts people out of a website, fixes what it can, and asks a person before anything changes.

It's named after tenji blocks, the raised yellow paving that blind people follow. It used to be called Beacon, and the code, the demo shop and some documents still use that name.

This is a personal project by [Abhinav Raj](https://www.abhinavraj.design), a product designer. I'm making it to learn how people and AI can share a job. I design it and decide how it should behave. Claude Code writes most of the code.

**[See it in action on my portfolio](https://www.abhinavraj.design/work/tenji)**, where you can replay a real check and make the decisions yourself.

![The first screen of a Tenji report on a sample shop: three things that can stop people using it, each a numbered stop with its page and "Fix ready", and a note that automated checks find only part of the barriers.](docs/images/report.webp)

## What it does

1. **Checks** a page in a real browser, using the axe accessibility rules.
2. **Looks** at each problem it can fix, including the picture itself when a picture has no description.
3. **Suggests** a small change, or asks a question when it can't tell.
4. **Tests** the change on a copy of the page to see that the problem is gone and nothing new broke.
5. **Waits** for a person to approve, edit or reject it.
6. **Sends** the approved changes as a pull request. It never writes to the main branch.

You can see two of those pull requests on the test shop: [one fix](https://github.com/abhinav0509/beacon-demo-shop/pull/1) and [two fixes](https://github.com/abhinav0509/beacon-demo-shop/pull/2).

## Choices behind it

- **Asking beats guessing.** If the agent can't load an image, it has to say so and ask. [Why](docs/decisions/D-029-prompt-see-before-alt.md)
- **Code sets the risk.** The model can raise the risk of a change but never lower it. Only low-risk changes can be approved in bulk.
- **Web pages don't get to give it orders.** Text on a page is treated as content, even when it's written to look like an instruction.
- **It never says a site is compliant.** Automated checks miss things, so every report asks for testing with disabled people too.

The other decisions are written down in [docs/decisions](docs/decisions).

## Where it is now

It works from start to finish on a small shop I set up for testing. On real sites it can check pages and suggest fixes.

- From a site's address alone, it makes a report to share: each problem with a screenshot of where it is, what a screen reader says now, and the fix already tried on a copy of the page.
- It's online. Anyone can [watch it check the test shop](https://tenji-890472437098.us-central1.run.app/demo) or [check a site from its address](https://tenji-890472437098.us-central1.run.app/check). The free check opens up to 10 pages, shows every problem it finds, and tests fixes for the three most serious kinds.
- Signed in with GitHub, you can prove a site is yours, connect its code, review the fixes and send them as a pull request.
- It can fix eight kinds of problem: links with no name, buttons with no name, faint text, missing image descriptions, missing form labels, a missing page language, a spoken name that leaves out the words on screen, and a name where none is allowed. It reports the rest without fixing them.
- For faint text, it suggests the nearest readable shade of the same colour and changes one line of the style sheet. A person confirms every colour or types their own. It doesn't check hover or focus colours, or a dark theme switched on by a button.
- It names a link or button only from proof: the picture inside it, an address such as Instagram, or words that are on screen but hidden from screen readers. Otherwise it asks. A person confirms every name.
- For a link that only says "Read more", it can join the link to its own heading, so a screen reader says what it leads to. It does this only when the page proves which heading is right. A person confirms each one. It knows English phrases only, and it never counts these links as problems.
- It lists each page's headings the way a screen reader gets them and marks any skipped level. It doesn't fix headings, because the right level is a person's decision.
- It moves through each page with the Tab key and shows the path as numbered stops on a screenshot. It reports where the focus gets stuck or can't be seen, and controls it can't reach. It presses no other key, so it can't say whether a control works.
- It looks at each page again on a small screen, with large text and in the dark theme. It reports pages that scroll sideways, words that are cut off, buttons too small to tap and text that is hard to read. It uses no real phone.
- When a check can't decide, such as for text on top of a picture, the report lists it for a person to look at and doesn't count it as a problem.
- If the AI service is down, Tenji still shows the problems and says it couldn't write the fixes this time.
- It can send fixes to sites made of plain HTML files, and to Next.js sites that use the app folder. It reads the code to find the one line that drew an element, and never runs it. If two lines could have drawn it, Tenji makes no fix. It doesn't do this for Vue, Svelte or other ways of building a site yet.
- When you scan a site again, the report starts with what changed: what is gone, what is left and what is new.
- It can check a proven site every week, without AI, and show only the changes. This is built but not switched on yet.
- It asks a person when a page seems marked with the wrong language, and reports a page that is forced on its side.
- When it asks a question, you can answer it on the review page, and it tries again with your answer.

In its [latest test of fixes](docs/evals/2026-12-18-claude-opus-5-5-prompt-v4.md), all 36 fixes that were scored removed the problem without adding a new one, including 7 of the new name fixes. In the four cases where it should have asked, it asked. These are small pages made for testing, so the results say little about real sites yet.

The keyboard check has [its own test](docs/evals/2026-12-28-keyboard-v1.md) too: 39 small pages, with no missed problems and no false alarms.

The checks for small screens, large text, touch and the dark theme have [their own test](docs/evals/2026-12-29-views-v1.md) as well: 47 small pages, with no missed problems and no false alarms after fixes along the way.

Colours have [their own test](docs/evals/2026-12-28-contrast-v1.md): 25 small sites, each checked with its code and from its address alone. Tenji offered a working colour in all 10 where one line could safely change, and none in the other 15.

Links and buttons with no name have [their own test](docs/evals/2026-12-29-claude-opus-5-5-nameless-v1.md) too, with the real AI: 17 small pages. It named 9 correctly and asked about the other 8, where 7 had no safe answer. It wrote no wrong name.

The [fairest test](docs/evals/2026-12-30-act-v1.md) uses 1,197 pages made by the W3C, not by me. On its first run, without AI, Tenji reported 184 of 324 planted barriers and flagged 21 of 701 good pages, mostly for another real fault on the page. Most of what it missed needs judgement, or is sound and video.

The [roadmap](docs/roadmap.md) shows what comes next.

## Try the demo

You need Node 24 and pnpm 9. The demo runs on your computer and needs no API key. The checks and review steps are real, and the AI's answers are scripted.

```sh
pnpm install
pnpm --filter @beacon/demo exec playwright install chromium
pnpm demo
```

Then open http://localhost:4173.
