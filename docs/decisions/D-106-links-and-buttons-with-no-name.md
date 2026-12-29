# D-106: Name links and buttons only from proof, or ask

- **Date:** 2026-12-29
- **Decision:** Tenji can fix `link-name` and `button-name` (FR-38, `docs/plans/more-fixes.md`). The switch is `names`. It was **turned on 2026-12-29**, after a real test run with no wrong names (`docs/evals/2026-12-29-claude-opus-5-5-nameless-v1.md`).

## Choices

- **Proof or a question.** Proof is the picture inside, an address that says what it is, or words inside that are hidden from screen readers. Class names, ids and file names are not. The owner agreed that an icon with no other clue is a question.
- **Two edits only.** `aria-label` on the link or button, or `alt` on a picture inside it.
- **The guard checks the element, not only the attribute.** It must be a link or button with no words, title or label of its own, and only one may change. A name that is an address, a file name, or only "link" or "icon" is refused.
- **Risk is at least medium,** and high inside a form, so it is never approved in bulk.
- **One cause, one fix.** A picture with no `alt` inside a link breaks two rules. The fix for the picture names the link too, so the link gets no second fix.
- **The system prompt stays the same.** The new instructions are added only to requests about these two problems. Recorded answers are tied to the exact request, so the 65 older ones stay valid and nothing old needs a paid retest.

## Consequences

- **Its test set is separate:** 17 pages in `fixtures/corpus/nameless/`, 7 where the right answer is to ask. Run it with `pnpm eval --nameless --record`. Recordings go in their own folder.
- **A link whose words are hidden with CSS** is refused by the guard, because it has words in the code. It is left for a person.
- **Icons drawn in code are not looked at.** The scan does take a picture of the element, so showing it to the model is possible later.
