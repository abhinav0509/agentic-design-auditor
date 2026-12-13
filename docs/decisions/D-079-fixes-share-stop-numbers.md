# D-079: On the reviewer page, a fix keeps its issue's stop number

- **Date:** 2026-12-13
- **Decision:** D-076 gave each kind of issue one stop number across the report, but only previews used it. Now fixes for the code use it too.
  - Fixes are listed in route order, each with its issue's stop.
  - The route links to the fix and names where it stands: Waiting for you, Approved, In a pull request or Merged.
  - The issue further down points to its fix instead of repeating its screenshot and saying a fix could be made.
  - A rejected or superseded fix counts as no fix.
  - A question from Tenji is marked "?", since it belongs to no single stop.
- **Context:** on a real reviewer page, the fixes were numbered 1 to 3 in their own order while the route numbered the same issues differently. Every route entry said "Found", and every issue said "With access to the site's code, Tenji can propose a tested fix" right below the fix that already existed.
- **Also:** the reviewer note no longer says "on this computer only", which stopped being true once the app is hosted (D-069). The caption "What a screen reader announces" loses its all-caps letter-spaced style.
