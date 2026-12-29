# D-111: Ask why a fix was rejected, and count decisions from the database

- **Date:** 2026-12-29
- **Decision:** the reviewer page has an optional box for the reason next to Reject (FR-11, closes a gap from D-055). `pnpm site results <address>` counts what people decided about a site, scan by scan (FR-42, Stage 6).

## Choices

- **Optional.** Rejecting must stay as easy as approving, or people approve to save time.
- **The box says the reason is kept.** It goes in the log of decisions, which cannot be deleted (D-110).
- **Counts, never percentages.** Three pilot sites are too few for a rate.
- **Each fix counts once.** An edited fix is stored as a new version, which is left out. Fixes the guard or the verifier stopped are left out too: nobody was asked about them.
- **Scan by scan, with no total.** The same fix can be offered again in the next scan, so a total would count it twice.
- **A cost only when it is certain.** The ledger seldom names the scan, so the command adds up what the organisation spent while the scan ran. If another scan of the same organisation overlapped, it says the cost is not known.

## Consequences

- **Fixes made from the address alone** have no decisions. The command says how many there are and points to the record sheet.
- **Work after a scan ends,** such as a new fix after an answer, is not in its cost.
- **Wrong fixes, missed problems and false alarms** cannot be counted by code. They go on the sheet.
