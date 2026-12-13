// Tenji's shared look (D-073): type, mark and colour tokens for the report and the app.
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
// with low vision. Inlined, so a saved, emailed or printed copy reads the same with no fetch.
const font = (file: string) =>
  readFileSync(new URL(`../fonts/${file}`, import.meta.url)).toString('base64');
export const FONTS = `@font-face{font-family:"Atkinson Hyperlegible Next";font-weight:200 800;font-display:swap;src:url("data:font/woff2;base64,${font('atkinson-hyperlegible-next-latin.woff2')}")}
@font-face{font-family:"Atkinson Hyperlegible Mono";font-weight:400;font-display:swap;src:url("data:font/woff2;base64,${font('atkinson-hyperlegible-mono-400-latin.woff2')}")}`;

/** Wall, label, ink and Tenji yellow, plus one ease-out curve for every motion. */
export const TOKENS = `:root{color-scheme:light;--out:cubic-bezier(.23,1,.32,1);--wall:#1d3a33;--wall-line:#355a50;--on-wall:#f6f3ea;--on-wall-2:#c9d6cf;--label:#fbfaf5;--ink:#1c1f1d;--ink-2:#4a524e;
--line:#ddd8cb;--tint:#f4ecd6;--yellow:#f2b630;--green:#1d5446;--crit:#a3321f}`;
