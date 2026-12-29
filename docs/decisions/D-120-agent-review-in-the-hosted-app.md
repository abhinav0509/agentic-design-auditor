# D-120: The agent review can run in the hosted app

- **Date:** 2026-12-30
- **Decision:** With `BEACON_AGENT_REVIEW=on`, every scan in the hosted app also asks the AI whether picture descriptions match their pictures and whether link names make sense (D-046, D-048). It is off by default.

## Why

Code can see that a description is missing. It cannot see that it is wrong. On the W3C's test pages (D-119), this kind of miss needs judgement, so it goes to the AI, and then to a person.

## Rules

- **Same gate as the command line.** The review runs only on the model and prompt that were last measured and passed. Otherwise the app does not start.
- **Same daily limit.** The review stops when the organisation's daily spend is used up, and the report names the pages it did not finish.
- **Counted once.** The scan already saves the review's cost with its page, so the meter checks the limit but does not record the cost again.
- **Not in weekly checks**, which use no AI (D-118).
- **Never counted as problems.** Each one still says a person needs to confirm it.

## What is not known

- The two measured sets hold 26 small made-up pages. The AI was right on all 48 flags. That says little about real sites.
- It cost about $0.02 a page then, so about $0.20 for a scan of ten pages.
