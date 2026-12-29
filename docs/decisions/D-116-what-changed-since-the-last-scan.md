# D-116: What changed since the last scan

- **Date:** 2026-12-30
- **Decision:** when a site has an earlier finished scan, its report compares the two (FR-48). Each kind of problem is no longer found, fewer, new, more, or still there.

## Rules

- **"No longer found", never "fixed".** A scan sees that a problem is not there. It cannot say why it went.
- **Only pages that opened in both scans are compared.** A page that failed to open, or was added, would otherwise look like progress or like harm.
- **Problems are counted by kind, not matched element by element.** A small redesign changes most selectors, and every element would look gone and new again.
- **The checks have a version** (`CHECKS_VERSION` in the scanner). When it differs, the report says that something new may only be new to Tenji. Change it whenever a check is added, removed or judges differently.

## Consequences

- No migration. The version is stored in `agent_version`, which was always `none` for these scans.
- Scans made before this have no version, so they are treated as having run different checks.
- A kind can read "still there" with the same count when one element was repaired and another broke.
