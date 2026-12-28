# D-096: A separate guard for style sheets

- **Date:** 2026-12-28
- **Decision:** a colour fix goes through its own guard, `guardColour`. It allows one `color` value to become a plain six-digit colour, at the position the scan found. Every other character must stay the same.
- **Context:** the HTML guard compares parsed pages and knows nothing about style sheets. It refuses `color-contrast`, and a test keeps it that way.

## Options

- **(A) Compare characters around one position (chosen).** Nothing to parse means nothing to misread, and no new dependency.
- **(B) Add a CSS parser and compare trees.** It would allow edits anywhere in the file, which this fix never needs.
- **(C) Teach the HTML guard about CSS.** It would loosen a rule that protects every other fix.

## What it checks

- One file, ending in `.css`, unchanged since the scan.
- The position holds a whole `color:` declaration with the value the scan saw. Text inside a comment, a string or an address does not count.
- A variable definition (`--clay: …`) and `!important` are always refused.
- The new value is `#` and six digits. Nothing else, so no code or address can be slipped in.

## Consequences

- **Positions are counted as Chromium counts them:** only `\n` ends a line, and a byte order mark is left out. Tests in the scanner package check this against the real browser.
- **A file that is not UTF-8 is refused** (`NOT_UTF8`). Its characters are lost when it is read, so writing it back would change more than the colour.
- **Unusual but valid CSS,** such as a property name written with escapes, is refused and only reported.
- **It does not judge the colour.** Whether the text is now readable is the verifier's job (plan, step 5).
- Nothing calls it yet, so no fix is offered.
