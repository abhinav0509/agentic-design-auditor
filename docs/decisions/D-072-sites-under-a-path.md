# D-072: A site may live under a path

- **Date:** 2026-12-12
- **Decision:** a site is its origin plus a folder, not only an origin. `https://abhinav0509.github.io/beacon-demo-shop/` is one site, and `https://abhinav0509.github.io/` is another. This changes the rule "a site is an origin" in D-068.
  - **Saving a site:** the address keeps its folder. A file name, query and fragment are dropped, and a trailing slash is added: `…/shop`, `…/shop/` and `…/shop/about.html?x#y` all save as `…/shop/`. A bare host saves as before.
  - **Proof (FR-04a):** the meta tag is read from the site's own page, as before. The well-known file is read inside the site's folder (`…/shop/.well-known/beacon-verification.txt`), which the site page already asked for. A DNS record proves the whole host, so it proves any site on it, as before.
  - **Discovery (FR-05, D-065):** the sitemap is read from the folder of the given page (`…/shop/sitemap.xml`). Only pages and sitemaps inside that folder are kept: `/shopping/` is not inside `/shop/`. For a page at the root, nothing changes.
  - **Fixes:** the mapper already maps a URL under the site's path to the repository file (`repoPathOf` with `siteUrl`), and the fix step passes the site's address.
- **Context:** the demo shop is a GitHub Pages project site. Under D-068 it saved as `abhinav0509.github.io/`, so the proof and the scan pointed at the owner's user site, and the DNS proof was impossible on `github.io`. The owner chose path sites over moving the shop to its own domain (2026-12-12).
- **Options:** (A) path sites (chosen); (B) a separate domain for the demo shop; (C) prove and scan the domain root.
- **Chosen:** A. Project pages are a common way to host a static site. Option B fixes only our own demo, and C scans the wrong site.
- **Consequences:**
  - Someone who types a page address such as `https://example.com/pricing` gets a site of `/pricing/` only. The add-site hint says so.
  - Two people can hold sites on one host under different folders. Each proves its own folder. A DNS proof of the host covers every folder on it, which matches who controls that host.
  - A site under a path that has no sitemap in its folder is scanned on its first page alone. Following links when there is no sitemap is not built.
