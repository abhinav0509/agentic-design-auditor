# Beacon roadmap and status

The working plan agreed with the owner on 2026-11-22, kept current as work lands. The requirement IDs
are those in `requirements.yaml`; the phases come from v1.0 §17 and the addendum.

| Milestone                | Scope                                                                                                                                                                                                                                                          | Needs the owner                                                         | Status          |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | --------------- |
| M1 Phase 1 code complete | FR-28 kill switch, FR-12 low-risk bulk approve, FR-15 undo, FR-24 edit then approve, NFR-10 and FR-26 audit export with verifiable chain, FR-04 and FR-04a ownership proofs, FR-03 site registration, NFR-04 performance test, NFR-11 tag, NFR-17 supply chain | No                                                                      | Done 2026-12-11 |
| M2 Usable by others      | FR-01 sign-in and organisations, hosted web app, FR-02 GitHub App                                                                                                                                                                                              | Host, database, GitHub OAuth app and GitHub App on the owner's accounts | Done 2026-12-13 |
| M3 Phase 1 exit          | Three real sites end to end; acceptance and edit rates; case study draft. The free check (FR-32) is how pilot sites come in                                                                                                                                    | Three pilot sites                                                       | Later, stage 6  |
| M4 Phase 2 private beta  | FR-18 contrast and headings, FR-20 autonomy, FR-19 notifications, sitemap crawl, re-propose, eval corpus v1, WordPress connection                                                                                                                              | Email and Slack accounts; go-ahead on WordPress writes                  | Not started     |
| M5 Phase 3 public launch | FR-22 billing, FR-21 scheduled re-scans, teams and roles, onboarding, public limits pages, public eval dashboard, NFR-15 retention and DSAR, runbooks, backup and restore test, load test                                                                      | Stripe, a domain, an external pen test (NFR-14)                         | Not started     |
| M6 Review Kit package    | FR-23                                                                                                                                                                                                                                                          | An npm account                                                          | Not started     |

## What comes next

The order agreed with the owner on 2026-12-28. It replaces the order of M3 to M6 above; the scope and
IDs there still stand. Each stage stops for the owner's yes.

| When        | Item                                                                                                                                                                                                 | ID                  | How it helps a person using a website                                    |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------ |
| Next, built | 1. Say so when the AI service fails                                                                                                                                                                  | FR-35               | The site's owner knows the problems are real, so they do not get ignored |
| Next, built | 1. Show what the checks could not decide                                                                                                                                                             | FR-17               | Someone looks at barriers a tool cannot judge                            |
| Next, built | 2. Fix weak contrast (plan: `docs/plans/contrast-fix.md`)                                                                                                                                            | FR-18               | People with low vision, or in bright light, can read the text            |
| Next, built | 3. Keyboard check, report only (plan: `docs/plans/keyboard-check.md`)                                                                                                                                | FR-36               | People who cannot use a mouse can reach and see every control            |
| Next, built | 4. Small screens, enlarged text, touch targets and dark theme, report only (plan: `docs/plans/small-screens.md`)                                                                                     | FR-37               | People who zoom in, use a phone or have shaky hands can use the page     |
| Next, built | 5. More fixes: links and buttons with no name (built, on), vague links (built, on), headings as an outline, report only (built, on) (plans: `docs/plans/more-fixes.md`, `docs/plans/vague-links.md`) | FR-38, FR-39, FR-40 | Screen reader users know where a link goes and can move by heading       |
| Later       | 6. Proof on three real sites, and a guide to testing with disabled people                                                                                                                            | M3                  | Fixes are judged by the people they are for, not only by a tool          |
| Next, built | 7. Pull requests for Next.js sites with the app folder (plan: `docs/plans/ten-out-of-ten.md`). Vue, Svelte and others later                                                                          | FR-46, FR-47        | More sites get the fix, not only the report                              |
| Later       | Read a page aloud in order                                                                                                                                                                           | new                 | Shows an owner what a blind visitor hears                                |
| Next, built | 8. Say what changed since the last scan, and check a proven site every week (built, off until the host has a scheduler)                                                                              | FR-48, FR-21        | A barrier that comes back is caught before many people meet it           |
| Later       | Per-rule settings                                                                                                                                                                                    | FR-20               | Safe fixes reach people sooner                                           |
| Not now     | Billing, notifications, teams, WordPress, the Review Kit package                                                                                                                                     | FR-19, FR-22, FR-23 | They do not remove a barrier for anyone yet                              |

"New" items get an ID when their plan is agreed.

## Done before this plan

The engine end to end (scan, map, fix, verify, review, approve, PR), the URL-only report with
verified fix previews, the gated agent review, real-model evals, the reviewer page, and the demo on
`abhinav0509/beacon-demo-shop`. Phase 1 coverage at the start of the plan: 26 of 39 requirements.

## Progress log

- 2026-11-22 FR-28 kill switch (D-057).
- 2026-11-22 FR-12 bulk approve only for low risk (D-055).
- 2026-11-22 FR-15 undo, by revert commit or revert PR (D-058).
- 2026-11-22 NFR-11 guard against real model calls in tests; NFR-10 and FR-26 verifiable audit export (D-059).
- 2026-11-22 FR-03, FR-04, FR-04a: site registration and ownership proofs by DNS, meta tag or file (D-060).
- 2026-12-03 FR-24 edit then approve: an edited value re-runs the guard, verifier and risk (D-061).
- 2026-12-11 NFR-04 time budget test: ten pages to ten verified proposals in about 28 s before model time (D-062).
- 2026-12-11 NFR-17 supply chain: pin checks, SBOM, nightly audit, Renovate config (D-063). NFR-10 named on its tests.
- 2026-12-11 M1 is code complete. Of the 39 Phase 1 requirements, 37 have a passing test; FR-01 and FR-02 belong to M2 and wait on the owner's accounts, so `current_phase` stays 0 until they land.
- 2026-12-11 Answering an agent question: the answer re-runs the fixer and the new fix supersedes the question (D-064).
- 2026-12-11 M4 sitemap discovery: `pnpm report --sitemap` finds up to 10 pages from one URL (D-065).
- 2026-12-11 M2 FR-01 sign-in: GitHub OAuth, an organisation per person, hashed server-side sessions (D-066). Database host is Supabase.
- 2026-12-11 M2 FR-02 GitHub App, first part: app JWT, per-repository installation tokens, and connecting an installation with proof it is the user's (D-067).
- 2026-12-11 M2 signed-in app, first part: home page, add a site, prove control from the browser (D-068).
- 2026-12-11 M2 app server: one Node server mounts every route, with HSTS and an auth rate limit; the app pages pass axe in a real browser (D-069).
- 2026-12-11 M2 FR-02: a site is connected to a repository picked from the organisation's installation; the form's value is checked against GitHub's list (D-067).
- 2026-12-11 M2: scans start from the site page, results open as a reviewer page for signed-in members, and `pnpm app` runs the whole hosted app (D-070).
- 2026-12-12 M2: daily scan and model-spend limits per organisation, a metered model, recovery of scans a restart cut off, and a Dockerfile and Fly config, not yet deployed (D-071).
- 2026-12-12 M2: a site may live under a path, such as a GitHub Pages project; its proof and scan stay inside that folder (D-072).
- 2026-12-12 Report: the audio guide look, screenshots of where each problem is, a first screen of numbered stops, the sender's name, and the user-facing name Tenji (D-073 to D-076).
- 2026-12-13 M2: the app in the same look, with live scan stages (D-077); a public demo page and Cloud Run hosting in place of Fly, not yet deployed (D-078); Supabase's API roles locked out (D-080).
- 2026-12-13 Reviewer page: each fix keeps its issue's stop number, and the route says where it stands (D-079).
- 2026-12-13 M2 deployed on Cloud Run with the public demo; Supabase's API roles locked out (D-078, D-080). Fix previews run three at a time (D-081).
- 2026-12-13 Demo and report polish: the demo shows the work as it happens, the report reads right for a six-page shop, one entry per cause (D-082 to D-085).
- 2026-12-13 The live demo streams without reloading and is a conservator's studio; the report is on paper; the demo counts problems by cause (D-086 to D-089).
- 2026-12-13 FR-32 free check: anyone can check a site from its address at /check, without an account or proof. Every issue is shown; fixes are tested for the three most serious kinds; the report says how many more Tenji could fix with the code (D-090).
- 2026-12-13 M2 done: sign-in, the GitHub App, scans, the demo and the free check are live on Cloud Run. `current_phase` is now 1: all 40 Phase 1 requirements, FR-32 included, have a passing test, and `pnpm trace` now fails if one loses it.
- 2026-12-18 FR-33: fix previews of a site built in the browser run on the page as rendered, made inert, since its served HTML is an empty shell (D-091). FR-34: two more fixable rules, a name that leaves out the words on screen and a name where none is allowed, with fixer prompt v4 and eight labelled eval cases (D-092). The demo shop gains one of each.
- 2026-12-28 Contrast plan, and its throwaway trial passed: the browser names the exact line that sets a colour (`docs/plans/contrast-fix.md`).
- 2026-12-28 Stage 1. FR-35: when the AI service fails, the demo, the free check and the report say the fixes could not be written, and the reason is stored and logged for the operator (D-093). FR-17: what the checks could not decide is listed for a person, apart from the problems (D-094). Deployed 2026-12-28.
- 2026-12-28 FR-29: the report names each element that got no fix and says why, and a partly fixed problem no longer reads as done (D-098).
- 2026-12-28 Stage 2. FR-18, contrast part: Tenji finds the style sheet line behind faint text and suggests one tested shade, with the code or from the address alone. A person confirms each colour (D-095 to D-102). Deployed 2026-12-28.
- 2026-12-28 Stage 3. FR-36: Tenji moves through each page with the Tab key, shows the path as a picture and in words, and reports only what it can prove (D-103). Not deployed yet.
- 2026-12-30 FR-46, FR-47: a fix proven on the page reaches the one line of Next.js code that drew it, or Tenji makes no fix (D-115). FR-48: the report opens with what changed since the last scan (D-116). FR-49: a first screen that shows one real barrier (D-117). FR-21: weekly checks, off until the host has a scheduler (D-118). FR-05, FR-50: a fair test on the W3C's pages, and what it changed (D-119). The agent review can run in the hosted app, off by default (D-120). Not deployed yet.
