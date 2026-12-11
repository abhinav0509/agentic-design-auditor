# D-067: One GitHub App for sign-in and repository access

- **Date:** 2026-12-11
- **Decision:** A single GitHub App is both the OAuth client for sign-in (D-066) and the way Beacon reaches a repository (FR-02). There is no separate OAuth App.
  - **Permissions:** repository `contents: write`, `pull_requests: write`, `metadata: read`; account `email addresses: read` (to read the primary verified email). Nothing else (addendum 2.6).
  - **Connecting:** `GET /auth/github/install` sends a signed-in user to the app's install page with a state. With "Request user authorization (OAuth) during installation" on, GitHub returns through the sign-in callback with `installation_id`.
  - **The installation id is a claim, not a fact:** it is saved for the user's organisation only when `GET /user/installations`, called with that user's token, lists it. Otherwise the callback answers 403 and signs nobody in.
  - **Tokens:** `installationToken` signs a ten-minute app JWT (RS256, `node:crypto`, no dependency) and asks for a token limited to one repository and the three repository permissions. Tokens are minted per job and never stored; only the installation id is (`github_installations`, under RLS).
- **Context:** FR-02, milestone M2. Until now the exporter used a fine-grained personal token from the operator's environment (D-052).
- **Options:** (A) an OAuth App for sign-in plus a GitHub App for repositories; (B) one GitHub App for both (chosen).
- **Chosen:** B. Only a GitHub App user token can list the app's installations for a user, which is what proves the installation id. A separate OAuth App could not make that check, and the owner would have two apps and two secrets to manage.
- **Consequences:**
  - The OAuth `scope` parameter is ignored for GitHub Apps; the app's own permissions decide what the user token can read.
  - The webhook (pull request merged or closed) is not built yet; the app is created with its webhook off.
  - The no-default-branch rule stays enforced in our code, because `contents: write` cannot be limited to branches (addendum 2.6).
