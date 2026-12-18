# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary reader of the URL-only report:** a non-technical decision maker at a prospect's company (founder, marketing or product lead). They get a link from the sender and decide whether to hire the sender to fix their site. A developer may get the report forwarded later.
- **Sender:** the owner (a lead product designer working freelance or with an agency). The report is their proposal, made with Tenji.
- **Hosted app users:** site owners and their teams. They sign in with GitHub, prove they control a site, scan it, review the proposed fixes, and approve the ones that become a pull request.

## Product Purpose

Tenji opens a website, finds what is hard to see, hear or use, and proposes a fix. When it isn't sure, it asks. Nothing changes until a person approves it.

Success for the URL-only report: a prospect who has never heard of the sender understands within a minute that their site shuts some people out, sees the exact fix, and wants the sender to do the work.

## Positioning

Other checkers list violations. Tenji shows the fix it would make, already tried on a copy of the live page and checked there, and what a screen reader announces before and after. Tenji does the searching; a person makes the call.

## Operating Context

- The funnel: first a URL-only report from the public site. Repo access comes only once the client agrees, and then the full cycle: fix, verify, approve, pull request.
- The report is shared as a link that lasts 14 days. It might be opened on a laptop, opened on a phone from email or chat, or attached as a PDF and printed for a meeting. All three must work.

## Capabilities and Constraints

- Scans up to 10 public pages, found from the sitemap. Findings come from axe-core plus an agent review. Each finding has a screenshot crop of the element.
- Fix previews (FR-29) are made and checked on a copy of the page. Applying them needs the site's code.
- Open questions: where Tenji is unsure, the report asks rather than guessing.
- The report says plainly that automated checks find only some of the barriers.
- **Never claim compliance** (no "WCAG compliant", "ADA compliant", no legal guarantees).
- Rendered on the server as plain HTML with a strict CSP. Pages must pass axe themselves.
- Undecided: whether a sender's name and contact appear on the report (needs a sender profile; nothing stores one yet).

## Brand Commitments

- **Name:** Tenji. In code and in the database the internal name stays Beacon; anything users see says Tenji.
- **Meaning:** Tenji blocks are the raised yellow tactile paving that blind people follow.
- **Mark:** a yellow rounded square with a grid of raised dots (from the portfolio).
- **Voice:** short, plain sentences, no jargon, no hype, honest about limits. For example: "Tenji does the searching. A person makes the call."
- **Credit line:** the sender leads and Tenji is credited: "made with Tenji".

## Evidence on Hand

- Portfolio case study: https://www.abhinavraj.design/work/tenji, with a replay of a real check from 11 December 2026.
- Demo shop with eighteen planted problems of five kinds: https://abhinav0509.github.io/beacon-demo-shop/
- Report image: `docs/images/report.webp`.
- No customer testimonials, pricing or benchmark numbers exist. Don't invent any.

## Product Principles

1. Show the fix, not just the fault.
2. A person approves every change; the agent asks when unsure.
3. Be honest about limits: no compliance claims, and say what automation misses.
4. Value first without the repo: the URL-only report must convince on its own.
5. Plain language for non-technical readers; technical detail is there for whoever looks for it.

## Accessibility & Inclusion

An accessibility product must be exemplary itself: WCAG 2.2 AA at minimum, checked with axe in a real browser. It must work fully with keyboard and screen reader, honour reduced-motion settings, never rely on colour alone, and print properly.
