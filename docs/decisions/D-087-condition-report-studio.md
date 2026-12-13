# D-087: The live view is a conservator's studio

- **Date:** 2026-12-13
- **Decision:** while Tenji works, the app looks like a conservator writing a condition report. It is no longer a green gallery wall.
  - **The room.** Near-black (#0b0b0a), warm white text, hairline rules, and one yellow (#f2b630) for stops and the current step. No green.
  - **The bench.** The element Tenji is working on is shown as a picture of it in its page, with its yellow outline. A raking light passes slowly across it, and its numbered stop sits at the corner.
  - **The treatment.** Each tested repair shows Tenji's note, then "Before treatment" and "After treatment": what a screen reader said and what it says now.
  - **The register.** A large clock counts from when the check began, then come the three steps, the pages with one dot per problem, and the repairs, newest first.
  - **Pictures.** New route `/demo/crops/sha256/<hash>.png` serves a crop only if one of the demo site's own runs refers to it, and returns 404 otherwise.
- **Context:** the owner found the old live view plain and the green unprofessional (13 Dec). The design review scored it 17 out of 32.

## Options

- (A) condition report: dark studio, the element under a light (chosen)
- (B) a terminal-style log of the agent's steps
- (C) keep the gallery and add motion

## Chosen

A. It shows the real element and the real words a screen reader says, which is what the product is about. B looks like many other agent demos and hides the thing being repaired. C keeps the green the owner rejected.

## Consequences

- The report keeps its own light look. The app and the demo use the dark studio.
- While pages are being checked, the bench shows the newest finding by its row's place in the table, because findings have no time. This is marked as a shortcut in the code.
- With reduced motion the light stays still and new items appear without moving.
