# D-093: Say when the AI service failed, and keep the reason

- **Date:** 2026-12-28
- **Decision:** when Tenji cannot reach its AI service, the demo, the free check and the report say that the problems were found but the fixes could not be written this time. The reason is stored with each fix job as a stable code, and logged.
- **Context:** with a dead key, the demo said "No repairs this time" and the report offered fixes "with access to the site's code". Both read as if Tenji had nothing to offer. The error itself was dropped in the fixer, so the operator could not see it either.

## Options

- **(A) Tell the reader, keep a code for the operator (chosen).**
- **(B) Leave the jobs waiting for the model, as addendum A.6 said.** The run would never finish, so the reader would get no report at all. A.6 is changed.
- **(C) Show the reader the reason.** "The key was rejected" means nothing to a shop owner, and it tells strangers about the operator's account.

## The codes

| Code                 | When                                                               |
| -------------------- | ------------------------------------------------------------------ |
| `MODEL_KEY_MISSING`  | no key is set                                                      |
| `MODEL_KEY_REJECTED` | 401 or 403                                                         |
| `MODEL_NO_CREDIT`    | 402, an empty balance or a spend cap, whatever status it came with |
| `MODEL_UNAVAILABLE`  | no connection, 408, 429 or any 5xx                                 |
| `MODEL_ERROR`        | anything else, a refusal included                                  |
| `USAGE_LIMIT`        | the organisation's own daily limit (D-071)                         |

## Consequences

- **Only the code is kept.** The provider's message may hold details of the account, so it is neither stored nor logged.
- **`fix_jobs` gains `error_code`** (migration 0023). To see why fixes are missing: `select error_code, count(*) from fix_jobs where status = 'failed' group by 1`. A failed job with no code failed outside the model; its error is in the log.
- **The hosted app without a key** now tries and fails each job with `MODEL_KEY_MISSING`, so a missing key shows like any other failure.
- **An empty balance is partly recognised by its words,** because the API can send it as a plain 400. If those words change, it is stored as `MODEL_ERROR`.
- **Not covered:** a fix that ran out of steps or was blocked by the guard still leaves no note, and a run whose every agent review failed still looks as if no review ran.
