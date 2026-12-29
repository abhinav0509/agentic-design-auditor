// A page marked with the wrong language (FR-50, D-119): a screen reader then says every word wrongly.
// Code can only suspect it, so it goes to a person, and it stays quiet unless the evidence is strong.
import { describe, expect, it } from 'vitest';
import { wrongLanguage } from './language.ts';

const TEXT: Record<string, string> = {
  en: 'We make every pot by hand in our small studio by the river, and we have done so for more than ten years. You can visit us on any day of the week, or you can order from this page and we will send it to you. If a pot is broken when it gets to you, tell us and we will make you a new one at no cost.',
  de: 'Wir machen jeden Topf von Hand in unserem kleinen Atelier am Fluss, und das seit mehr als zehn Jahren. Sie können uns an jedem Tag der Woche besuchen, oder Sie bestellen auf dieser Seite und wir schicken es Ihnen. Wenn ein Topf nicht ganz bei Ihnen ankommt, sagen Sie es uns und wir machen Ihnen einen neuen.',
  fr: 'Nous faisons chaque pot à la main dans notre petit atelier au bord de la rivière, et cela depuis plus de dix ans. Vous pouvez venir nous voir tous les jours de la semaine, ou commander sur cette page et nous vous l’enverrons. Si un pot est cassé quand il arrive chez vous, dites-le nous et nous en ferons un autre pour vous.',
  es: 'Hacemos cada olla a mano en nuestro pequeño taller junto al río, y lo hacemos desde hace más de diez años. Puede venir a vernos cualquier día de la semana, o pedir en esta página y se lo enviamos. Si una olla llega rota a su casa, nos lo dice y le hacemos otra nueva sin que tenga que pagar por ella.',
  nl: 'Wij maken elke pot met de hand in ons kleine atelier aan de rivier, en dat doen we al meer dan tien jaar. U kunt ons op elke dag van de week bezoeken, of u bestelt op deze pagina en wij sturen het naar u toe. Als een pot niet heel bij u aankomt, zegt u het ons en dan maken wij een nieuwe voor u.',
  da: 'Vi laver hver krukke i hånden i vores lille værksted ved floden, og det har vi gjort i mere end ti år. Du kan besøge os på alle dage i ugen, eller du kan bestille på denne side, og så sender vi den til dig. Hvis en krukke er gået i stykker, når den kommer, så sig det til os, og vi laver en ny til dig.',
  no: 'Vi lager hver krukke for hånd i det lille verkstedet vårt ved elva, og det har vi gjort i mer enn ti år. Du kan besøke oss på alle dager i uka, eller du kan bestille på denne siden, og så sender vi den til deg. Hvis en krukke er ødelagt når den kommer, så si det til oss, og vi lager en ny til deg.',
  hi: 'हम हर बर्तन अपने छोटे से स्टूडियो में हाथ से बनाते हैं और यह काम हम दस साल से ज़्यादा समय से कर रहे हैं। आप हफ़्ते के किसी भी दिन हमारे यहाँ आ सकते हैं या इस पेज से मँगवा सकते हैं और हम उसे आपके घर भेज देंगे। अगर बर्तन टूटा हुआ पहुँचे तो हमें बताइए, हम आपको नया बनाकर देंगे।',
};

describe('wrongLanguage', () => {
  it.each(Object.entries(TEXT))('FR-50: a page in %s and marked so is fine', (lang, text) => {
    for (const tag of [lang, `${lang}-XX`, lang.toUpperCase()])
      expect(wrongLanguage(tag, text)).toBeNull();
  });

  it.each([
    ['en', 'de', 'German'],
    ['en-US', 'fr', 'French'],
    ['en', 'es', 'Spanish'],
    ['de', 'en', 'English'],
    ['nl', 'en', 'English'],
    ['fr', 'nl', 'Dutch'],
  ])('FR-50: marked %s but written in %s', (tag, written, name) => {
    expect(wrongLanguage(tag, TEXT[written] ?? '')).toContain(name);
  });

  it('FR-50: formal English, with fewer small words, is still told apart', () => {
    const formal =
      'The museum lends a selection of printed maps to schools as a teaching aid. A borrowed map must be returned by the end of term, at a cost covered by the museum. Teachers may request an additional guide, written by a historian, as an introduction to reading old maps with younger pupils in a classroom.';
    for (const tag of ['da', 'de', 'nl']) expect(wrongLanguage(tag, formal)).toContain('English');
    expect(wrongLanguage('en', formal)).toBeNull();
  });

  it('FR-50: a different script is told without guessing the language', () => {
    expect(wrongLanguage('en', TEXT['hi'] ?? '')).toBe(
      'The page says it is in English, but most of it is not written in Latin letters.',
    );
    expect(wrongLanguage('hi', TEXT['en'] ?? '')).toContain('Hindi');
  });

  it('FR-50: stays quiet when it cannot be sure', () => {
    const { en = '', de = '', da = '', no = '' } = TEXT;
    const quiet: [string, string][] = [
      ['en', 'Willkommen in unserem Atelier und Shop'], // too short
      ['en', `${en} ${de.slice(0, 160)}`], // mostly English, one quote
      ['no', da], // close cousins
      ['da', no],
      ['fi', en], // a language it has no words for
      ['xx-nonsense-tag-', de],
      ['', de],
      ['en', 'Aalto Eames Noguchi Wegner Jacobsen Panton Saarinen '.repeat(12)], // names only
      ['en', '12.50 € 30 cm 4711 '.repeat(30)],
    ];
    for (const [tag, text] of quiet) expect(wrongLanguage(tag, text)).toBeNull();
  });
});
