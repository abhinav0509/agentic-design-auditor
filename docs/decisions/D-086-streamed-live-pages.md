# D-086: Live pages stream, they do not reload

- **Date:** 2026-12-13
- **Decision:** the demo and the site page keep their connection open while a scan runs and send a new view each time the work changes. They no longer reload every five seconds.
  - **How.** A `WebResponse` can carry a `stream` of later parts. The server sends the page at once, then each part as it comes, and stops when the visitor leaves.
  - **Frames.** Each part is a new `.frame` in the page's reel. CSS shows only the last one, so the page needs no script and the CSP stays as it is.
  - **Ending.** When the run ends, the last frame is the finished view and the page closes. After a time limit (180 looks, 1.5 s apart, about 4.5 minutes) the page closes with a "Keep watching" link.
  - **Screen readers.** The reel is `aria-live="polite"`. Each live frame starts with one short summary sentence, and the drawn part is hidden from assistive technology while it moves.
- **Context:** the design review of the demo (13 Dec) found that the meta refresh failed WCAG 2.2.1 (timing adjustable). It also lost focus and scroll every five seconds and made the wait feel like a loading screen.

## Options

- (A) stream frames over one response, CSS shows the last (chosen)
- (B) a script that polls a JSON endpoint
- (C) keep the refresh and add a pause control

## Chosen

A. B needs `script-src` in the CSP and a second rendering path. C keeps the jump on every reload.

## Consequences

- Three tests that expected a refresh now expect a stream with no refresh. The user agreed to this change on 13 Dec.
- One Cloud Run request stays open for up to about 4.5 minutes per watcher. The service's request timeout is above that.
- Animations carry over between frames: each frame gets the elapsed seconds and starts its animations that far in, so the clock and the light don't restart.
