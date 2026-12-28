# D-104: Missing pictures get a clear stand-in when a fix is tested

- **Date:** 2026-12-28
- **Decision:** when a page is loaded to test a fix, a picture that is not in the files is replaced by one see-through pixel. It keeps the size the page asks for.
- **Context:** the first live run of colour fixes (D-102) made no suggestion for the sample shop. The scan's copies hold no pictures. A broken picture keeps its full width instead of shrinking to its column, so on the Workshops page the price ran off the screen. axe could not judge it there, and one text that cannot be repeated stops the whole suggestion.

## Options

- **(A) A stand-in at load time (chosen).** It covers the copies, pictures on another site, and a repository that leaves some out.
- **(B) Keep every picture with the copy.** Closest to the real page, but it stores much more and needs a size limit.
- **(C) Suggest a colour when only some texts can be repeated.** It would drop a safety rule to hide a layout fault.

## Consequences

- **The pictures of before and after show a gap** where the site has a picture.
- **A picture with no width and height in the page** still takes up almost no space, so such a layout can differ from the live one. The rule that every faint text must show up in the copy still guards against that.
- **The labelled cases had no pictures,** which is why they passed. The new test is the shop's Workshops page, cut down.
