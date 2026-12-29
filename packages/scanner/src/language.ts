/// <reference lib="dom" />
// Whether a page seems marked with the wrong language (FR-50, D-119). It counts each language's
// commonest small words, which even a short text is full of, and only speaks when they clearly disagree.
import type { Page } from 'playwright';
import type { UndecidedCheck } from './scanner.ts';

// shortcut: eleven languages; a page marked with any other one is only checked by its script
const COMMON: Record<string, string> = {
  en: 'the and of to is you we that for are with this it be or your on from have can a as at an by',
  de: 'der die und das ist nicht mit sie wir für auf ein eine von zu den im uns es oder',
  fr: 'le la les et des est nous vous dans pour une un que sur du pas avec au en ou',
  es: 'el la los las y que de en un una para por con se su es del no más nos',
  it: 'il la di che e per un una con non sono del della le gli si è i nel anche',
  pt: 'o a os as e que de para um uma com não em do da se por é no mais',
  nl: 'de het een en van is op dat wij niet met voor te zijn u aan of ook die in',
  da: 'og er det at vi du en et på til med som har ikke den af i kan',
  sv: 'och är det att vi du en ett på till med som har inte den av i kan för',
  pl: 'i w z na nie się jest to do że o jak dla od są oraz po',
  id: 'yang dan di untuk dengan ini dari kami anda tidak itu ke pada akan',
};
/** So alike in small words that telling them apart this way would be a guess. */
const COUSINS: Record<string, string> = { no: 'da', nb: 'da', nn: 'da', ms: 'id' };
const WORDS = Object.entries(COMMON).map(([lang, w]) => [lang, new Set(w.split(' '))] as const);
const MIN_WORDS = 40;

const nameOf = (lang: string) => new Intl.DisplayNames('en', { type: 'language' }).of(lang) ?? lang;

/** What a person should be told, or null when the marking looks right or there is not enough to go on. */
export function wrongLanguage(tag: string, text: string): string | null {
  let locale: Intl.Locale;
  try {
    locale = new Intl.Locale(tag);
  } catch {
    return null; // axe already reports a tag that is not a language
  }
  const words = text.toLowerCase().match(/\p{L}[\p{L}\p{M}]*/gu) ?? [];
  const latin = words.filter((w) => /^\p{Script=Latin}/u.test(w));
  const letters = words.join('').length;
  if (letters < MIN_WORDS * 3) return null;
  const says = `The page says it is in ${nameOf(locale.language)}`;

  const usesLatin = locale.maximize().script === 'Latn';
  const latinShare = latin.join('').length / letters;
  if (usesLatin && latinShare < 0.3)
    return `${says}, but most of it is not written in Latin letters.`;
  if (!usesLatin && latinShare < 0.9) return null;
  if (latin.length < MIN_WORDS) return null;

  const share = (common: Set<string> | undefined) =>
    latin.filter((w) => common?.has(w)).length / latin.length;
  const [best, common] = WORDS.reduce((a, b) => (share(b[1]) > share(a[1]) ? b : a));
  const marked = COUSINS[locale.language] ?? locale.language;
  const own = WORDS.find(([lang]) => lang === marked)?.[1];
  if (best === marked || share(common) < 0.2 || (usesLatin && !own)) return null;
  if (share(common) < 2 * share(own)) return null;
  return `${says}, but most of its words look ${nameOf(best)}.`;
}

export async function languageOf(page: Page): Promise<UndecidedCheck[]> {
  const { tag, text, html } = await page.evaluate(() => {
    const root = document.documentElement;
    // Parts marked with a language of their own are right to differ.
    const parts: string[] = [];
    const walk = (node: Node) => {
      if (node instanceof Text) parts.push(node.data);
      else if (
        node instanceof Element &&
        !node.hasAttribute('lang') &&
        !node.matches('script,style,noscript,template,code,pre') &&
        node.checkVisibility()
      )
        node.childNodes.forEach(walk);
    };
    document.body.childNodes.forEach(walk);
    const { lang } = root;
    return { tag: lang, text: parts.join(' '), html: (root.cloneNode() as Element).outerHTML };
  });
  const reason = wrongLanguage(tag, text);
  return reason
    ? [
        {
          engine_rule: 'page-language',
          target: 'html',
          html: html.replace(/><\/html>$/, '>'),
          help: 'The page is marked with the language it is written in',
          reason,
        },
      ]
    : [];
}
