# D-069: One Node server for the hosted app

- **Date:** 2026-12-11
- **Decision:** `createAppServer` (`apps/web/src/server.ts`) is a plain `node:http` server that mounts sign-in, the app, share links (`/r/`), reviewer pages (`/review/`) and `/healthz`. The route handlers stay framework-free; the server owns only transport.
  - **Body cap:** 16 KB, answered with 413.
  - **Rate limit:** 20 requests a minute per client address on `/auth/*` (addendum 2.7), answered with 429 and `Retry-After`. The address is Fly's `Fly-Client-IP` header, or the socket's when there is none. Counts live in the process.
  - **HSTS** on every response when the public address is https.
  - **Errors:** a thrown error is logged and answered with a bare 500.
  - **Referrer policy on app pages is `same-origin`**, not `no-referrer`: with `no-referrer` a browser posts a same-origin form with `Origin: null`, and the CSRF check refuses it. Found by the real-browser test. Share links keep `no-referrer` because their URL holds a token.
- **Context:** M2 "hosted web app". D-068 chose server-rendered pages; they needed something to serve them.
- **Options:** (A) a web framework (Hono, Fastify); (B) `node:http` (chosen).
- **Chosen:** B. The handlers already take and return plain objects, the local report server does the same, and there are five mounts. No dependency to add or keep patched.
- **Consequences:**
  - The rate limit is per process. A second machine needs the counts in the database.
  - `Fly-Client-IP` is trusted, which is only right behind Fly's proxy. Another host needs its own header.
  - No per-organisation limits on scans or model spend yet.
