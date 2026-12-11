# D-062: The 10-page time budget as a test

- **Date:** 2026-12-11
- **Decision:** NFR-04 (a 10-page scan to proposals in under 8 minutes, p90) is held by a test, `tools/report/src/performance.test.ts`. It scans ten pages, takes ten findings through the fixer, guard, verifier and proposal builder with a scripted model, and asserts that the measured time plus a model allowance of 20 s per fix stays under 8 minutes.
  - **Measured on 2026-12-11 (M-series laptop, local Postgres):** about 28 s for the ten pages and ten verified proposals. With the allowance that is 228 s of the 480 s budget.
  - **Ten distinct findings:** each page marks its image, because the same violation on several pages shares one fix job (D-018, D-038). Ten identical pages would have measured one fix.
- **Context:** NFR-04, M1. The model's time cannot be measured in a test (NFR-11), and no hosted run exists yet to take a p90 from.
- **Options:** (A) wait for hosted runs and measure a real p90; (B) a test with a stated model allowance (chosen); (C) add a delay to the fake model.
- **Chosen:** B. It catches a pipeline slowdown in CI today. C would only make the suite slower to prove the same sum.
- **Consequences:**
  - **Not a p90:** this is one run on one machine with the model's time assumed. The real p90 comes from `model_calls.latency_ms` on pilot runs (M3); replace the allowance with the measured figure then.
  - **Sequential:** fix jobs run one at a time. At 10 fixes the budget holds with room; a page set with far more findings would need parallel jobs before it needs a faster pipeline.
