# D-115: Fixes in React and Next.js code

- **Date:** 2026-12-30
- **Decision:** a problem on a Next.js site maps to the source line that drew it, and a tested fix is written there as one text attribute (FR-46, FR-47). Before this, only plain HTML sites could get a pull request.

## How a line is found

The code is parsed, never run (D-008). A route's layouts and page are read as a pattern of everything they could show: a condition is either branch, a list is any number of times, and an outside package is anything at all. The pattern is lined up with the page. **A line is named only when every reading that fits gives that line.**

- **Matching tags and attributes alone was tried first.** It was wrong 3 times on pages built to fool it: it blamed the site's code for what a package or stored HTML had drawn.
- **A marker added at build time** would be exact, but it needs the site's build to run.
- **Asking the model for the file** gives an answer with no proof.

| Site                                                   | Elements from its code | Right | Wrong | Left alone |
| ------------------------------------------------------ | ---------------------- | ----- | ----- | ---------- |
| Invented site, look-alikes included                    | 150                    | 150   | 0     | 0          |
| Official Next.js blog example, not used while building | 173                    | 173   | 0     | 0          |

## What may change

- **One text attribute on one element,** through its own guard. Everything else in the file must stay the same, byte for byte.
- **Never a value the site works out itself.**
- **Only where one text is right for all the line draws.** A picture needs its address written in the code. Any other element must be drawn once, on one page. The rest is left alone, before any model runs.

## How it is tested

On a copy of the scanned page, as for a site with no code connected (D-091). Tenji does not build the site, and the pull request says so. Before sending, it checks that the code still draws that element from that file.

## Consequences

- `typescript` is now needed when the app runs, not only in development. It was already installed.
- The live server reads TypeScript with Node itself, which refuses some code the test runner accepts. A test now loads every package that way.
- Only the Next.js app folder is read. The older pages folder, Vite, Vue and Svelte are not.
- Elements drawn many times get no fix yet, even when the right text is one of their own values.
- Both measured sites are small. A real client's site is still untested.
