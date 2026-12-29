/// <reference lib="dom" />
// Links that only say "Read more" (FR-39, D-108). Code finds them by a list of stock phrases, and joins
// one to a heading only when the page proves the heading is the link's: they open the same page, or the
// heading is the title of the page the link opens. Being near is not proof. Nothing here calls a model,
// and what the page says is only compared.
import type { Page } from 'playwright';

/** An element of the page by its place among those with the same tag, to find it in the source. */
export type Place = { tag: string; index: number; count: number; text: string };
export type VagueLink = {
  target: string;
  html: string;
  /** The words on screen. */
  words: string;
  link: Place;
  heading: Place;
};

export async function findVagueLinks(
  page: Page,
  /** The page's real address (the copy has another one), and the titles of the pages of this scan. */
  { url, titles }: { url: string; titles: Record<string, string> },
): Promise<VagueLink[]> {
  return page.evaluate(
    ({ url, titles }) => {
      // shortcut: English phrases only; add a list per page language when a pilot site needs one.
      const VAGUE =
        /^(?:click here|here|this page|info|(?:(?:read|learn|find out|see|view|show)\s+)?(?:more|details)(?:\s+(?:info|details|information))?)$/i;
      const HEADING = 'h1, h2, h3, h4, h5, h6';
      const MAX_HEADING = 100;
      const LETTER = /\p{L}/u;
      const tidy = (t: string | null) => (t ?? '').replace(/\s+/g, ' ').trim();
      const same = (t: string) =>
        t
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, ' ')
          .trim();
      const base = new URL(document.querySelector('base[href]')?.getAttribute('href') ?? '', url);
      const address = (a: Element) => {
        try {
          return new URL(a.getAttribute('href') ?? '', base);
        } catch {
          return null;
        }
      };
      const pageOf = (u: URL) => u.origin + u.pathname + u.search;
      const heard = (el: Element) =>
        el.checkVisibility({ visibilityProperty: true }) && !el.closest('[aria-hidden="true"]');

      // A part of a title that several pages share is the site's name, which proves nothing.
      const parts = (t: string) =>
        new Set(
          t
            .split(/\s+[|–—·-]\s+/)
            .map(same)
            .filter(Boolean),
        );
      const uses = new Map<string, number>();
      for (const t of Object.values(titles))
        for (const p of parts(t)) uses.set(p, (uses.get(p) ?? 0) + 1);
      const titleOf = new Map(
        Object.entries(titles).map(([u, t]) => [
          pageOf(new URL(u)),
          [...parts(t)].filter((p) => uses.get(p) === 1),
        ]),
      );

      const place = (el: Element) => {
        const all = Array.from(document.querySelectorAll(el.tagName));
        return {
          tag: el.tagName.toLowerCase(),
          index: all.indexOf(el),
          count: all.length,
          text: tidy(el.textContent),
        };
      };
      // The same form as the AI review's selectors, so one link found by both is one entry.
      const path = (el: Element) => {
        const steps: string[] = [];
        for (let e: Element | null = el; e && e !== document.documentElement; e = e.parentElement) {
          const { tagName } = e;
          const peers = Array.from((e.parentElement ?? e).children).filter(
            (x) => x.tagName === tagName,
          );
          steps.unshift(`${tagName.toLowerCase()}:nth-of-type(${String(peers.indexOf(e) + 1)})`);
        }
        return `html > ${steps.join(' > ')}`;
      };
      const usable = (el: Element) =>
        !el.id || document.querySelectorAll(`[id="${CSS.escape(el.id)}"]`).length === 1;

      /** Words beside the link on its own line: it is part of a sentence. */
      const inSentence = (a: Element) => {
        const inline = (e: Element) => getComputedStyle(e).display.startsWith('inline');
        let e = a;
        while (e.parentElement) {
          const self = e;
          const beside = Array.from(e.parentElement.childNodes).some(
            (n) =>
              n !== self &&
              LETTER.test(n.textContent ?? '') &&
              (n.nodeType === Node.TEXT_NODE ||
                (n instanceof Element && !n.matches('a, style, script') && inline(n))),
          );
          if (beside) return true;
          if (!inline(e.parentElement)) return false;
          e = e.parentElement;
        }
        return false;
      };

      const proven = Array.from(document.querySelectorAll('a[href]')).flatMap((a) => {
        const words = tidy(a.textContent);
        const to = address(a);
        if (!VAGUE.test(words.replace(/[^\p{L}\p{N}]+$/u, '')) || !to || !heard(a)) return [];
        if (['aria-label', 'aria-labelledby', 'title'].some((n) => a.hasAttribute(n))) return [];
        if (pageOf(to) === pageOf(new URL(url)) || !usable(a) || inSentence(a)) return [];

        let near = a.parentElement;
        const headings = () => Array.from(near?.querySelectorAll(HEADING) ?? []).filter(heard);
        while (near && headings().length === 0) near = near.parentElement;
        const around = headings();
        const opens = (x: Element | null) => x !== null && address(x)?.href === to.href;
        const linked = around.filter(
          (h) =>
            opens(h.closest('a[href]')) || Array.from(h.querySelectorAll('a[href]')).some(opens),
        );
        const title = to.hash ? [] : (titleOf.get(pageOf(to)) ?? []);
        const titled = around.filter((h) => title.includes(same(h.textContent)));
        const [heading, ...more] = linked.length > 0 ? linked : titled;
        const text = tidy(heading?.textContent ?? '');
        if (!heading || more.length > 0 || !usable(heading)) return [];
        if (!LETTER.test(text) || text.length > MAX_HEADING) return [];
        return [{ a, heading, words, href: to.href, name: same(`${words} ${text}`) }];
      });
      return proven
        .filter((x) => !proven.some((y) => y.name === x.name && y.href !== x.href))
        .filter((x, i, all) => all.findIndex((y) => y.heading === x.heading) === i)
        .map(({ a, heading, words }) => ({
          target: path(a),
          html: a.outerHTML,
          words,
          link: place(a),
          heading: place(heading),
        }));
    },
    { url, titles },
  );
}
