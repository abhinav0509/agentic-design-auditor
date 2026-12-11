# D-066: Sign in with GitHub, one organisation per person

- **Date:** 2026-12-11
- **Decision:** Sign-in is GitHub OAuth only (addendum 2.7), built framework-free in `apps/web/src/auth-route.ts` with an injected `fetch`.
  - **Identity:** a user is a GitHub account (`users.github_id`). Their email is GitHub's primary verified email; an account without one is refused.
  - **Organisation:** a first sign-in creates an organisation named after the GitHub login, with the user as owner. A user acts in one organisation. A GitHub identity whose email matches an existing user (the CLI operator) takes that user over and keeps its organisation, so work done through the CLI is there after sign-in.
  - **Session:** server-side. The cookie holds a random 256-bit token, `HttpOnly; SameSite=Lax; Secure`, for 14 days; the database holds only its SHA-256. Every sign-in issues a new token. Sign-out deletes the row and must come from the app's own origin.
  - **Login CSRF:** the OAuth `state` is bound to a 10-minute cookie and checked before GitHub is called.
  - **Database path:** sign-in and session lookup run on the owner connection. The `sessions` table has forced RLS, no policy and no grant, so the app role cannot reach it. The owner role therefore must be able to bypass RLS; the Supabase `postgres` role can.
  - **Database host:** Supabase Postgres, at the owner's request (2026-12-11), in place of the Neon proposal in the addendum. Only plain Postgres is used: no Supabase Auth, no Data API.
- **Context:** FR-01, milestone M2. The schema already had users, organisations and memberships; `ensureOperator` stood in for sign-in.
- **Options:** (A) a hosted auth product (Supabase Auth, Clerk); (B) our own OAuth round trip (chosen).
- **Chosen:** B. It is three HTTP calls and one table, adds no dependency, and keeps identity in the tables RLS already covers. A hosted product would add a second user store to keep in step.
- **Consequences:**
  - No invitations, no switching organisation, no second identity provider. Teams and roles are M5.
  - No per-IP rate limit on the auth routes yet (addendum 2.7); it belongs to the server entry point.
  - The scope `user:email` is needed to read a private primary email. The user token is used for two calls and never stored.
