/// <reference lib="dom" />
// Link names and picture descriptions that say little (FR-45, D-114). Code can only point at them:
// whether the words are good enough is for a person.
import type { Page } from 'playwright';
import { installPathOf, type PathOf } from './path-of.ts';
import type { UndecidedCheck } from './scanner.ts';

const HELP = {
  'link-name-code': 'Link names say where they go',
  'alt-says-little': 'Picture descriptions say what the picture shows',
} as const;

export async function weakWordsOf(page: Page): Promise<UndecidedCheck[]> {
  await page.evaluate(installPathOf);
  const found = await page.evaluate(() => {
    const pathOf = (window as unknown as { tenjiPathOf: PathOf }).tenjiPathOf;
    const tidy = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();
    const same = (s: string) => tidy(s).toLowerCase();
    const seen = (el: Element) =>
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      !el.closest('[aria-hidden=true]');
    const out: { rule: keyof typeof HELP; el: Element; reason: string }[] = [];

    for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      const name = tidy(a.getAttribute('aria-label') ?? a.innerText);
      const code = /[a-z0-9]{16,}/i.exec(name)?.[0] ?? '';
      const digits = code.replace(/\D/g, '').length;
      if (name.includes(' ') || /^(mailto|tel):/i.test(a.getAttribute('href') ?? '')) continue;
      if (digits >= 4 && digits < code.length && seen(a))
        out.push({ rule: 'link-name-code', el: a, reason: 'Its name is a long code.' });
    }

    // shortcut: English words only; add a list per page language when a site needs one.
    const EMPTY = /^(an? )?(image|photo|picture|graphic|icon|untitled|img|screenshot)$/i;
    const FILE = /\.(png|jpe?g|gif|webp|svg|avif)$|^(img|dsc|image)[-_ ]?\d+$/i;
    const headings = new Set(
      Array.from(document.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6'))
        .filter(seen)
        .map((h) => same(h.innerText)),
    );
    // Big pictures outside links: one in a card may well repeat the card's own words.
    const pictures = Array.from(document.querySelectorAll('img[alt]')).filter((el) => {
      const { width, height } = el.getBoundingClientRect();
      return (
        width >= 200 &&
        height >= 100 &&
        tidy(el.getAttribute('alt')) &&
        !el.closest('a') &&
        seen(el)
      );
    });
    const stem = (el: Element) => same(el.getAttribute('alt') ?? '').replace(/\s*\d+$/, '');
    for (const el of pictures) {
      const alt = tidy(el.getAttribute('alt'));
      const series =
        /\s\d+$/.test(alt) &&
        pictures.filter((p) => /\s\d+$/.test(tidy(p.getAttribute('alt'))) && stem(p) === stem(el))
          .length > 2;
      const reason = FILE.test(alt)
        ? 'It is a file name.'
        : EMPTY.test(alt)
          ? 'It does not say what is in the picture.'
          : headings.has(same(alt))
            ? 'It only repeats a heading on the page.'
            : series
              ? 'Several pictures have this description, with another number.'
              : null;
      if (reason) out.push({ rule: 'alt-says-little', el, reason });
    }
    return out.map(({ rule, el, reason }) => ({
      engine_rule: rule,
      target: pathOf(el),
      html: el.outerHTML.slice(0, 300),
      reason,
    }));
  });
  return found.map((f) => ({ ...f, help: HELP[f.engine_rule] }));
}
