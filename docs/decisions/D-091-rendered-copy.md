# D-091: Test fixes on the page as rendered when the served HTML is an empty shell

- **Date:** 2026-12-18
- **Decision:** the scanner keeps a second copy of each page: the page as the browser rendered it, made inert. A URL-only fix preview uses the HTML as served when the flagged element is in it, as before. When it is not, the preview uses the rendered copy.
- **Context:**
  - **What showed the gap:** the first free check of a designer's portfolio found 6 kinds of problem and made 0 fixes. The site is built in the browser by JavaScript. Its served HTML (53 KB) holds none of the flagged elements, so the mapper found nothing to fix.
  - **How many sites this covers:** many small sites are built this way: React, Vue, Framer and Webflow sites with scripts. Before this change, a free check of any of them could never show a fix.

## Options

- **(A) Fix only what is in the served HTML.** Simple, but every client-rendered site gets 0 fixes.
- **(B) Test fixes on the rendered page, made inert (chosen).**
- **(C) Only fix once the repository is connected.** The repo of a React site holds components, not HTML. The mapper reads plain HTML files only, so this does not help yet either.

## Chosen

B. It is the only option that shows a client-rendered site a tested fix before asking for anything.

## How the copy is made inert

- **Scripts:** each `<script>` keeps its place, so element positions and the engine's selectors still match. It is emptied, loses its `src` and is typed `text/plain`, so nothing runs.
- **Other risky parts:** event handler attributes, frame sources, `javascript:` URLs and `http-equiv` are dropped.
- **Style:** the site's own style sheets that the page can read are inlined into one `<style>`, because the verifier aborts every request but the page itself. Another origin's sheets, such as a font service, cannot be read and are left out.
- **Layout of the text:** each start tag ends its line (`<a href="/"⏎>`). The line break sits inside the tag, so it changes no text or layout. A one-line app shell then gives short lines that the model and the diff can read.
- **Size:** a copy over 5 MB is not kept, and those pages get no fix previews.

## Checked on the real site

On the portfolio, the rendered copy, served with every request aborted, shows the same 5 name problems on the same selectors as the live page.

## Consequences

- **Pages gain a `rendered_html` column** (migration 0022). Pages scanned before it have null and work as before.
- **A preview made on the rendered copy is not a patch to the site's code.** The report shows it as the fix Tenji would make. Turning it into a pull request needs the repository and a mapper for the site's framework, which is not built.
- **The copy can differ from the live page:** fonts, images and other origins' style sheets are missing. Before and after are both checked on the copy, so the verifier compares like with like. A check that depends on those missing parts, such as weak contrast over a background image, may not match the live page. That matters little for the name rules (D-092), which do not depend on how the page looks.
- **Shadow DOM and iframes are not copied.** Elements inside them are not previewed.
