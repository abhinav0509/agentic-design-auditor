# D-065: Pages from the sitemap

- **Date:** 2026-12-11
- **Decision:** `pnpm report --sitemap --requested-by <email> <url>` scans the given page and then the pages the site's sitemap lists, up to the 10-page cap (FR-05). D-041 already named this input; this builds it.
  - **`discoverPages` (scanner):** the given page comes first, then same-origin pages in sitemap order, without repeats. It reads `/sitemap.xml` and, when that is a sitemap index, the first sitemaps it lists (WordPress and most SEO plugins split theirs), at most 4 files of at most 2 MB each.
  - **Untrusted input:** only `http(s)` URLs on the site's own origin are kept, so a sitemap cannot point a scan at another host, port or scheme. Every sitemap fetch passes `checkUrl` and runs in the guarded browser context behind the egress proxy, like a page scan (D-017, D-020). Each listed page is still checked again when it is scanned.
  - **Not pages:** URLs ending in a file type such as `.pdf`, `.jpg` or `.xml` are skipped.
  - **No sitemap:** the run scans the given page alone and says so.
- **Context:** M4 "crawl beyond a hand-picked page list (sitemap discovery with limits)". A prospect gives one URL; the operator should not have to pick the other nine pages by hand.
- **Options:** (A) follow links from the home page; (B) read the sitemap (chosen).
- **Chosen:** B. The sitemap is the site's own list of its public pages, it costs one or two requests, and it needs no crawl policy. Link-following can come later for sites without one.
- **Consequences:**
  - The first pages of a sitemap are not always the most important ones. Picking by template or traffic is later work.
  - `robots.txt` is not read: neither its `Sitemap:` lines nor its disallow rules. A sitemap at another path is not found.
  - Compressed sitemaps (`.xml.gz`) are skipped.
  - A project site served under a path (GitHub Pages) shares its origin with other sites, so `--sitemap` is for sites that own their origin. `pnpm fix scan` keeps its hand-picked paths.
