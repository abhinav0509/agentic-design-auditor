# D-063: Supply chain controls

- **Date:** 2026-12-11
- **Decision:** the controls of addendum 2.10 that need no outside account are in the repo and held by `tools/trace/src/supply-chain.test.ts` (NFR-17).
  - **Pins:** every workflow action is pinned to a full commit SHA and every image to a digest. Every workflow install uses `--frozen-lockfile`. `onlyBuiltDependencies` is empty, so no dependency runs an install script. The test fails on any new unpinned action, image or install.
  - **SBOM:** `pnpm sbom` prints a CycloneDX 1.6 SBOM built from `pnpm-lock.yaml`: each locked package with its version, package URL and integrity hash. A package without a hash is an error. CI keeps the SBOM of each run as the `sbom` artifact.
  - **Nightly audit:** `.github/workflows/audit.yml` runs `pnpm audit --audit-level high` and opens one issue on a finding (v1.0 stage 7). It installs nothing, so no dependency code runs in the one job that can write issues.
  - **Renovate:** `renovate.json` holds every update back 7 days, pins versions and pins action digests.
  - **First audit:** it found `cross-spawn` 7.0.6 under ESLint (one critical and two high advisories, Windows command injection; development only). An override pins 7.1.2, released 2026-11-29. Two moderate `minimatch` advisories remain under ESLint: the fix is a major version outside ESLint's range, and it is a development tool on trusted input.
  - **Update of 2026-12-28:** the nightly audit failed from 17 December. `parse5`, which core, mapper and evals use on scanned pages, moved from 8.0.1 to 8.1.1 (high, denial of service). A second override pins `vite` 8.3.7 under Vitest (critical, exposed development server; development only). Three moderate advisories remain, in `minimatch` and `semver` under ESLint.
- **Context:** NFR-17, addendum 2.10, M1.
- **Options for the SBOM:** (A) a CycloneDX tool as a new dependency; (B) read the lockfile with the `yaml` package already installed (chosen). pnpm 9 has no SBOM command.
- **Consequences:**
  - **Needs the owner:** Renovate does nothing until its GitHub App is installed on the repo. The nightly audit needs Actions enabled with issue write permission.
  - **Left for later:** CodeQL and OSSF Scorecard (both depend on the repo's visibility and plan), an SBOM attached to a release (there are no releases yet), and npm provenance (with the Review Kit package, M6).
  - **The SBOM lists the lockfile**, development tools included. It does not list Chromium, Smokescreen or gitleaks, which are pinned by version and hash in their own installers.
  - Remove the `cross-spawn` override once ESLint's own range reaches 7.1.2, and the `vite` override once Vitest is updated past it.
