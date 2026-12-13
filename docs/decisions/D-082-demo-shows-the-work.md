# D-082: The demo page shows the agent's work as it happens

- **Date:** 2026-12-13
- **Decision:** `/demo` lists, for the running or latest scan, each page with its number of problems and each fix with its title and whether it passed its test. A fix written since the last refresh slides in. A finished scan gets one summary line above the lists.
- **Context:** the stages alone (D-077) said "4 pages checked so far" and nothing else for five minutes. The visitor came to watch an agent work, and the work itself (the fix titles the model writes, the verifier's verdict) was hidden until the report.

## Options

- (A) a work log from rows the scan already writes: pages, findings, fix_previews (chosen)
- (B) a streamed trace of each model call
- (C) keep the stages and send people to the report

## Chosen

A. No new table and no script: the page still refreshes itself every five seconds (D-077), and each fix is a row with a time, so "new since the last refresh" is a comparison. B would expose prompts and raw page content, which are untrusted data.

## Consequences

- **A finished scan shows five fixes;** the rest fold into "Show N more", so the buttons stay in view.
- **Motion:** a new row rises 6 px and fades in over 420 ms, and its check mark stamps in after it. Both are off under reduced motion.
- **The lede** says about three minutes: a full check of the six-page demo shop took 3 min 9 s with fixes three at a time (D-081).
