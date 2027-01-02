// Tenji's shared look (D-073, D-088): type, mark and colour tokens for the report and the app.
import { readFileSync } from 'node:fs';

// The Tenji mark: a yellow tile of raised dots, like the tactile paving the name comes from.
export const MARK = `<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="7" fill="#f2b630"/>${[
  7, 14, 21,
]
  .flatMap((y) =>
    [7, 14, 21].map((x) => `<circle cx="${String(x)}" cy="${String(y)}" r="2.6" fill="#b47d00"/>`),
  )
  .join('')}</svg>`;

// Tenji's type (D-073): Atkinson Hyperlegible, made by the Braille Institute for readers
// with low vision. Headlines are Barlow (D-123), drawn from road signs and transit. Inlined, so a saved, emailed or printed copy reads the same with no fetch.
const font = (file: string) =>
  readFileSync(new URL(`../fonts/${file}`, import.meta.url)).toString('base64');
export const FONTS = `@font-face{font-family:"Atkinson Hyperlegible Next";font-weight:200 800;font-display:swap;src:url("data:font/woff2;base64,${font('atkinson-hyperlegible-next-latin.woff2')}")}
@font-face{font-family:"Barlow Semi Condensed";font-weight:600;font-display:swap;src:url("data:font/woff2;base64,${font('barlow-semi-condensed-latin-600-normal.woff2')}")}
@font-face{font-family:"Atkinson Hyperlegible Mono";font-weight:400;font-display:swap;src:url("data:font/woff2;base64,${font('atkinson-hyperlegible-mono-400-latin.woff2')}")}`;

/** Paper, sheet, ink and Tenji yellow, plus one ease-out curve for every motion (D-088). */
export const TOKENS = `:root{color-scheme:light;--headline:"Barlow Semi Condensed","Atkinson Hyperlegible Next",system-ui,sans-serif;--out:cubic-bezier(.23,1,.32,1);--wall:#f3f1ea;--wall-line:#d8d3c6;--on-wall:#1b1a17;--on-wall-2:#55524a;--label:#fffefa;--ink:#1b1a17;--ink-2:#55524a;
--line:#e2ddd0;--tint:#faf3de;--yellow:#f2b630;--crit:#a3321f}`;
