# D-090: A free check from a URL, with three fixes worked out

- **Date:** 2026-12-13
- **Decision:** anyone can paste a site's address at `/check` and get a private report, without signing in or proving the site is theirs.
  - **Coverage:** the check covers up to 10 public pages, like every scan (FR-05).
  - **Issues:** every issue is shown, with its screenshot and plain words.
  - **Fixes:** Tenji works out fixes for the three most severe kinds of issue, each on a different rule, and tests each on a copy of the page. The report says how many more it could write once it can see the site's code.
  - **Next step:** fixing the site's code goes through the signed-in app. That path still asks for proof of the site (FR-04a), then a repository (FR-02).
- **Context:**
  - **Why proof had to move:** the owner wants to send a link to people they know, such as a friend's shop or a designer's portfolio, and show them something useful before asking for anything. Asking a stranger to add a meta tag before they have seen any value loses them. The `pnpm report` tool already makes URL-only reports, but only the operator can run it, and it needs a work email on the site's own domain (FR-30). Most small sites use free mail.
  - **Why the fixes are the part held back:** free tools such as Lighthouse and WAVE already list every issue, so hiding issues would only look like a trick. The tested fixes are what Tenji adds, and they are what costs model money.

## Options

- **(A) Keep proof before any scan, and run reports for people by hand.** The safest option, but it does not scale past the owner, and nobody can try Tenji alone.
- **(B) Free check with every issue shown and three tested fixes (chosen).** Proof is still needed before any fix reaches code.
- **(C) Free check that shows 3 to 5 issues and hides the rest until the repo is connected.**

## Chosen

B. (C) hides what any free tool shows, and that costs trust before the conversation starts.

## Guards in place of proof

- **The person checking must confirm** they own the site or have the owner's permission. The form will not send without it.
- **The scan stays small and harmless:** 10 public pages, the same sandbox and egress proxy, and no private or internal addresses (NFR-09). It reads the pages as a browser would.
- **A site is checked at most once a day.** A second request within 24 hours goes to the existing check.
- **One address may start five checks a day.**
- **All free checks share one organisation,** named by the operator in `BEACON_CHECK_ORG_ID`. Its daily scan and spend limits (D-071) cap the total cost of free checks.
- **The report is private:** an unguessable 14-day link, read-only, marked noindex, and never listed anywhere.
- **No fix reaches anyone's code from a free check.** Connecting a repository still needs the site's proof and sign-in.

## Consequences

- **FR-04 changes in the addendum:** proof is needed before a full scan with fixes, not before a capped free check. FR-32 records the free check.
- **A free check page is reachable by its site id**, a random UUID. Two people who check the same site within a day see the same check.
- **Limits without sign-in:** one address may start five free checks a day, counted in the server's memory, so the count resets when the server restarts. Then come the shared organisation's daily limits and one check per site per day.
- **"Most severe" means** the finding's axe impact, then the order the scan found it, one fix per rule.
