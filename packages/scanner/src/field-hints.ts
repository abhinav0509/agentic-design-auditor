/// <reference lib="dom" />
// Fields whose only name is the hint inside them (FR-43, D-113). axe counts the hint as a name, but it
// goes away as soon as someone types. Report only.
import type { Page } from 'playwright';
import { installPathOf, type PathOf } from './path-of.ts';

type Field = { target: string; html: string; wordsBefore: boolean };

export async function fieldHintsOf(page: Page): Promise<Field[]> {
  await page.evaluate(installPathOf);
  return page.evaluate(() => {
    const pathOf = (window as unknown as { tenjiPathOf: PathOf }).tenjiPathOf;
    const FIELD = 'input,select,textarea,button';
    return Array.from(
      document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        'input[placeholder],textarea[placeholder]',
      ),
    )
      .filter(
        (el) =>
          el.placeholder.trim() !== '' &&
          !el.labels?.length &&
          !['aria-label', 'aria-labelledby', 'title'].some((a) => el.getAttribute(a)?.trim()) &&
          // A search box is known by its place and its button.
          el.type !== 'search' &&
          !el.closest('[role=search],search,[role=searchbox],[aria-hidden=true],[inert]') &&
          el.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
      )
      .map((el) => {
        const before = el.previousElementSibling;
        const loose = el.previousSibling;
        const words =
          loose?.nodeType === Node.TEXT_NODE && loose.textContent?.trim()
            ? loose.textContent
            : before && !before.matches(FIELD) && !before.querySelector(FIELD)
              ? (before as HTMLElement).innerText
              : '';
        return {
          target: pathOf(el),
          html: el.outerHTML.slice(0, 300),
          wordsBefore: Boolean(words.trim()),
        };
      });
  });
}
