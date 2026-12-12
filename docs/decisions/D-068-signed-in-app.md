# D-068: The signed-in app is server-rendered pages with forms

- **Date:** 2026-12-11
- **Decision:** The hosted app (M2) is built the same way as the report and reviewer pages: framework-free route handlers that return HTML, with forms and redirects and no client script (`apps/web/src/app-route.ts`).
  - **Routes so far:** the home page (sign-in page when signed out; sites and the GitHub connection when signed in), add a site (FR-03), the site page with the three ownership proofs (FR-04a) and "Check now" (FR-04).
  - **Tenancy:** every query runs through `asApp` with the session's organisation, so RLS decides what a user can see. A site of another organisation answers the same 404 as a site that does not exist.
  - **CSRF:** every POST must carry our own `Origin`; the session cookie is `SameSite=Lax`.
  - **A site is an origin:** the address a user types is reduced to scheme and host, because ownership is proved per host. _Changed by D-072: a site may also live under a path._
- **Context:** Milestone M2 "hosted web app". The addendum proposed a React app on Vercel.
- **Options:** (A) a Next.js app; (B) keep the script-free server-rendered pages (chosen).
- **Chosen:** B. The reviewer page already works this way and passes its axe scans, the strict no-script CSP stays, and one small Node server can serve everything from the same host as the worker. A richer client can replace single pages later without changing the routes.
- **Consequences:**
  - No live updates: a running scan shows when the page is reloaded.
  - Vercel is not needed for M2; the web routes run in the same Fly.io app as the worker.
