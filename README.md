# Tenji

Tenji is an AI agent that checks if everyone can use your website, including people who can't see it well or at all. It suggests a fix, and a person decides whether to use it.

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
- A hosted app lets people sign in with GitHub, prove a site is theirs and watch a scan run. A public page lets anyone watch it check the test shop. It goes online next.

- It can fix five kinds of problem: missing image descriptions, missing form labels, a missing page language, a spoken name that leaves out the words on screen, and a name where none is allowed. It reports the rest, such as weak contrast, without fixing them.
- It can only send fixes to sites made of plain HTML files.
- When it asks a question, you can answer it on the review page, and it tries again with your answer.

In its [latest test of fixes](docs/evals/2026-12-18-claude-opus-5-5-prompt-v4.md), all 36 fixes that were scored removed the problem without adding a new one, including 7 of the new name fixes. In the four cases where it should have asked, it asked. These are small pages made for testing, so the results say little about real sites yet.

The [roadmap](docs/roadmap.md) shows what comes next.

## Try the demo

You need Node 24 and pnpm 9. The demo runs on your computer and needs no API key. The checks and review steps are real, and the AI's answers are scripted.

```sh
pnpm install
pnpm --filter @beacon/demo exec playwright install chromium
pnpm demo
```

Then open http://localhost:4173.
