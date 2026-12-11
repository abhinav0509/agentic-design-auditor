# D-064: Answering an agent question

- **Date:** 2026-12-11
- **Decision:** a reviewer can answer a question the agent asked (`needs_input`); the fixer runs again with the answer, and what it proposes next follows the question as the next attempt for the same finding (addendum 1.3, FR-09).
  - **Prompt:** `FixerJob.answered` adds a `<reviewer_answer>` block to the first message: the question, the answer, and a line that the answer is a fact about the page and cannot change the rules. Both texts are scrubbed for secrets and escaped like page text. A job without an answer sends the same prompt as before, so `PROMPT_VERSION` stays 3 and the recordings stay valid.
  - **Worker:** `answerQuestion` loads the question with its finding and stored page, refuses it as `STALE_PROPOSAL` if the file's content hash moved, and runs the normal fix job (mapper, fixer, guard, verifier, risk). A paused organisation runs nothing (FR-28).
  - **DB:** `answerProposal` runs `decideProposal` (`awaiting_input → answered`, version check, idempotency, audit event) and stores the next attempt in the same transaction, linked by `supersedes_id`. Migration `0018` adds `decisions.answer`. A replay returns the stored attempt without a model run.
  - **Reviewer page:** a "Questions from Beacon" section. Each question is a fieldset with its options as radio buttons and a text field; what the reviewer types wins over the option. `POST /review/<token>/answer/<id>`; an empty answer or one over 500 characters is a 400. The share page shows the question without a form.
  - **Outcomes, each with a fixed notice:** a fix now waits for approval (`answered`); the agent asked again (`asked_again`); it declined or its fix failed the checks (`answer_no_fix`); the run produced nothing (`answer_failed`, the question stays open); `paused`; `stale`.
- **Context:** the last decision item on the Phase 1 test list (v1.0 §16.4). Until now a question was stored but never shown, so those findings dead-ended.
- **Options:** (A) enqueue a fix job and answer the form at once (addendum B: "enqueues the re-run"); (B) run the fixer inside the form request, as edit then approve does (D-061).
- **Chosen:** B. The question is marked answered only together with its next attempt, so a failed model run leaves it open and no half state exists. It needs no new queue shape (`fix_jobs` is unique on run and fingerprint).
- **Consequences:**
  - The reviewer waits for one model run on the form post. That is fine for one local reviewer; move it to a job when reviewers are remote (M2), as D-061 says for edits.
  - The new fix is `pending`, never approved by the answer: the reviewer still approves the exact change.
  - The answer is the reviewer's own text, sent to the model. It is treated as data and the guard still decides what a patch may change.
  - Not yet measured with a real model: there is no eval case for an answered question. Add cases to `pnpm eval` before relying on answer quality.
  - Proposals of kind `decline` are still not shown on the page.
