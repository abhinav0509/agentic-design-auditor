# D-075: People see the name Tenji; the code keeps Beacon

- **Date:** 2026-12-12
- **Decision:** everything a person reads calls the product Tenji: report and app pages, page titles, notices, pull request titles and bodies, and console lines. Guard tests fail if the report or the app home page says "Beacon".
- **Kept as Beacon,** because each is an identifier, not a name a person reads:
  - package names (`@beacon/*`), database roles and tables, and environment variables (`BEACON_*`);
  - the commit trailers `Beacon-Proposal` and `Beacon-Revert`, which undo uses to find a fix's commits;
  - the fix branch prefix `beacon/*`, a hard rule in CLAUDE.md;
  - the proof formats: the `beacon-verification` meta tag and file, and the `beacon-verify=` DNS record. Sites have already proved control with them, so renaming them would break those proofs.
- **Context:** the product went public as Tenji on the owner's portfolio, but the report still said "Fixes Beacon would make". The owner asked for one name (2026-12-12).
- **Options:** (A) rename what people read and keep identifiers (chosen); (B) rename everything, including proof formats and trailers; (C) leave it as it was.
- **Chosen:** A. It gives one name to everyone who reads Tenji's output and breaks nothing already deployed.
- **Consequences:** a site owner still adds a tag called `beacon-verification`. Renaming the proof formats means accepting both names for a while. That is its own change, if wanted.
