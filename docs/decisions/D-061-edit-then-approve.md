# D-061: Edit then approve

- **Date:** 2026-12-03
- **Decision:** a reviewer can change a fix's value and approve it; the edit goes back through the guard, the verifier and the risk classifier first (FR-24, addendum 1.1).
  - **Stored ops:** migration `0017` adds `proposals.edit_ops`, filled by the fix step. They sit beside the payload, because addendum A.1 keeps the §8.1 Proposal contract (and so the Review Kit) unchanged.
  - **Core:** `decide()` takes `{ action: 'edit_approve', edits }`. The proposal moves `pending → superseded` and the decision records the edited values. Edits join the request hash only when present, so the stored hashes of approve, reject and answer are unchanged (a test pins one).
  - **Worker:** `editAndApprove` checks out the proposal's base commit and refuses it as `STALE_PROPOSAL` if the file's content hash moved. It re-applies the value through `reviseEdit` (guard) and re-verifies in the sandbox, then rebuilds the proposal with `buildProposal` (diff and risk). A guard refusal returns its reasons and a failed verification returns `failed_verification`; either way the original stays pending.
  - **DB:** `editApproveProposal` runs `decideProposal` (version check, idempotency, decision row, audit event), then stores the revision as the next attempt for the same finding, linked by `supersedes_id`. It is `approved` at version 2 with events `(new) → pending → approved` by the user. A replay returns the stored revision.
  - **Reviewer page:** a waiting fix made of exactly one `set_attr` op shows a labelled field with its value and a Save and approve button; the share page shows none.
    - `POST /review/<token>/edit/<id>` reads `value` from the form body (the server keeps the 16 KB cap). A missing value or one over 1000 characters is a 400.
    - The key is one per proposal version, so a double-submitted form replays.
    - Each outcome has a fixed notice: `edited`, `edit_blocked`, `edit_failed`, `stale`.
- **Context:** FR-24, addendum 1.1 and A.1; D-051 and D-055 left editing out.
- **Options:** edit the raw diff (addendum: Phase 2+, and it reopens the guard-bypass class A.1 closed); edit the value of an op (chosen).
- **Consequences:**
  - Multi-op fixes (for example a new `<label>` plus an `id`) are not editable yet. They show Approve and Reject only.
  - The re-check runs inside the form request, with a browser launched per edit, as export does. That is fine for one local reviewer; move it to a job when reviewers are remote (M2).
  - A revision is approved even if its recomputed risk is higher than the original's: the reviewer approved that exact value, and the risk shows on the fix.
