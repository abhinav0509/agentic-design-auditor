# D-112: Tests run on three machines in CI

- **Date:** 2026-12-29
- **Decision:** CI splits the test files over three machines (`--shard`). The `unit` job then joins the three results, and runs the requirement trace on all of them.
- **Context:** the suite had grown to between nine and ten minutes on one machine, and the job's limit is ten. Two runs were stopped before the end with no failing test. One was for #80, which was then merged and deployed by a script that did not notice.
- **Options:** (A) a higher time limit; (B) three machines (chosen).
- **Chosen:** B. A higher limit hides the growth and makes every release wait longer. No test was removed or skipped.
- **Consequences:** a release script must read the conclusion of every check and continue only when each one is a success. The exit code of `gh pr checks` is not enough: it was 0 for the stopped run.
