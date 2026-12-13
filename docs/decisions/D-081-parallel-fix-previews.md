# D-081: Fix previews run three at a time

- **Date:** 2026-12-13
- **Decision:** `previewFixes` runs up to `concurrency` fix jobs at once. The hosted app uses three.
- **Context:** the grown demo shop has 23 findings. One job at a time took about 40 seconds each, so a demo check ran past ten minutes while the demo page promised about two.

## Options

- (A) parallel workers on the existing queue (chosen)
- (B) fewer findings per run
- (C) a faster, smaller model for previews

## Chosen

A. `claimFixJob` already claims with `for update skip locked`, so workers never take the same job and no schema changed. Three fits the 1 vCPU and 2 GiB instance, since each job opens a browser page to verify its fix.

## Consequences

- **Speed:** a run's fix stage takes about a third of the time.
- **Model calls** overlap, so the day's spend limit (D-071) is reached sooner in wall time, not in money.
- **A paused organisation** (FR-28) still leaves its run unfinished; every worker stops and the run is not marked ready.
