# D-092: Fix two name problems, with a narrow guard

- **Date:** 2026-12-18
- **Decision:** Tenji fixes two more rules, both about the name that assistive technology announces.
  - `label-content-name-mismatch` (WCAG 2.5.3): a control's name leaves out the words on screen.
  - `aria-prohibited-attr` (WCAG 4.1.2): an element that may not have a name has one.
- **Context:**
  - **Where the need showed up:** these are the two most common problems on the first real portfolio checked (20 and 15 elements). They are common on modern sites, because design tools and animation libraries add `aria-label` freely.
  - **Why they suit Tenji:** each fix changes attributes on one element, or on the elements inside it. That is the kind of change the guard can check exactly.

## How each is fixed

- **The name leaves out the words on screen:**
  - **Words on screen are enough:** remove `aria-label`. Example: a button shows "Send" and is named "Submit the form".
  - **The name adds something:** the new name starts with the words on screen exactly, then the rest. Example: "Read more" named "Glazing for beginners" becomes "Read more about glazing for beginners".
  - **The two disagree:** ask. Example: "Continue" named "Delete my account".
- **A name where none is allowed.** axe flags this only when the element has no readable text of its own, so removing the name alone would often leave people with nothing. On the portfolio, every case is a heading split into words for an animation: each word is hidden with `aria-hidden`, and the wrapper holds the name.
  - **The words are inside but hidden:** remove the wrapper's name and remove `aria-hidden` from the words, so the words on screen are what is read.
  - **Nothing written but meaningful,** such as a rating drawn in CSS: add `role="img"` and keep the name.
  - **Decoration:** remove the name.
  - **Unclear:** ask.

## Guard

- **Allowed attributes:** on any element, only `aria-label` and `aria-labelledby`. For a name where none is allowed, also removing `aria-hidden`, and adding `role="img"`.
- **Limits:** a fix may never add or change `aria-hidden`, and never change an existing role. Every other check is unchanged: no text, structure, handler or element changes.

## Risk

Every fix of these rules is at least medium (`name_changed`), so a person always approves it on its own and never in bulk. A new name is also `generated_text`.

## Prompt

- **Prompt v4** adds the rules above.
- **For a name where none is allowed,** it lists the elements inside the flagged one with their offsets, so the model can point edit ops at them.
- **The other rules' instructions are unchanged.** Every recording is made again, because any prompt change makes old recordings stale.

## Eval

- **Eight hand-labelled name cases** in `fixtures/corpus/names/`, each with the kind of fix that is right, including one where the right answer is to ask.
- **Scoring:** they are scored as their own kind, with two rates: right kind of fix, and fixes that work. A case where the right answer is to ask counts towards restraint, with the hard cases.
- **Results:** in `docs/evals/`.

## Consequences

- **Previews on client-rendered sites:** with D-091, a free check of such a site can now show fixes for these rules.
- **Pull requests:** a fix made on a rendered copy is not yet a pull request (D-091).
- **What is not covered:** labels set by `aria-labelledby` that point at hidden text, and names set through CSS `content`, are left to the model's judgement and the verifier.
