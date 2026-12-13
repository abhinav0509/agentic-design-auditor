# D-076: The report opens with its stops, in words a non-technical reader uses

- **Date:** 2026-12-13
- **Decision:**
  - **The first screen** carries:
    - a title that counts the problems ("3 things on example.com that can stop people using it");
    - one sentence on what Tenji did;
    - the route: every kind of issue as a numbered stop with its page, and whether a fix is ready.
      The row of counts by severity is gone.
  - **One stop number per kind of issue** is used everywhere: in the route, on its fix and on the issue. A stop with a fix links to the fix. The issue itself then points to the fix and doesn't repeat its screenshot.
  - **What a screen reader says** is written as it is spoken: "“Potter shaping a bowl on a wheel”, image" and "Image, with no name". The accessibility tree it came from stays in a closed "for developers" section.
  - **The sender:**
    - the report header says "Prepared by <name>" with the name of the member who asked for the scan (`reportSender`);
    - users are visible only through a membership in the run's org, so an outsider is never named;
    - a member with no name shows no sender line.
  - **Motion:** jumping to a stop scrolls smoothly, and the label meets you with a yellow ring that fades over 1.1 s on a strong ease-out. Under reduced motion, there's no scroll animation and the ring stays still. Route rows ease their background in 160 ms on hover.
- **Context:** PRODUCT.md. The reader is a non-technical decision maker who gets the link from the sender, and the report is the sender's proposal "made with Tenji". The old first screen was a generic title over counts, and `- img "…"` is accessibility-tree notation, not speech.
- **Options:**
  - (A) route plus fixes plus issues, linked by one stop number (chosen);
  - (B) merge each fix into its issue's label;
  - (C) keep the counts and add the route below them.
- **Chosen:** A. It keeps the existing sections, which the reviewer page also uses, and gives the reader one path through them. B is the cleaner end state, but it changes the reviewer page's structure as well.
- **Consequences:**
  - A preview whose rule has no matching issue shows a dot in place of a number.
  - The sender is the GitHub name of the member. A report made with the operator CLI has no member, so it shows no sender.
