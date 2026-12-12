/**
 * What a language's page says about itself: its address, and the title,
 * description and Open Graph tags that search engines and link previews read.
 * One description for both places that write them: the build (static
 * /fr/… pages, scripts/language-pages.ts) and the page itself when it
 * translates the root page in the browser (src/ui/translate-page.ts).
 */
import { en } from './en';
import { LANGUAGES, TRANSLATIONS, type Language, type Translation } from './i18n';

export const SITE = 'https://ink6128.com/';

/** The marker attribute of a page text, and the attribute it translates ('' for the element's content). */
export const MARKER_ATTRIBUTES = [
  ['data-i18n', ''],
  ['data-i18n-title', 'title'],
  ['data-i18n-aria-label', 'aria-label'],
] as const;

/** The Open Graph locale of each language. */
export const LOCALES: Readonly<Record<Language, string>> = {
  en: 'en_GB',
  fr: 'fr_FR',
  es: 'es_ES',
  de: 'de_DE',
  it: 'it_IT',
  pt: 'pt_PT',
};

/** The languages that have their own page under the site root (/fr/…). */
export const OTHER_LANGUAGES = (Object.keys(LANGUAGES) as Language[]).filter(
  (code): code is Exclude<Language, 'en'> => code !== 'en',
);

/** The features listed in the structured data and llms.txt: the schema.feature.* texts, in the order of en.ts. */
export const FEATURE_KEYS = Object.keys(en).filter((key) =>
  key.startsWith('schema.feature.'),
) as (keyof typeof en)[];

/**
 * The address of a language's page: the site root for English, /fr/ and so on
 * for the others. Fixed addresses: nothing typed by the visitor ends up in the page.
 */
export function languageAddress(language: Language): string {
  return language === 'en' ? SITE : `${SITE}${language}/`;
}

/** A text of a language, in English when it has none. */
export function languageText(language: Language, key: string): string {
  const translation: Readonly<Partial<Translation>> = language === 'en' ? en : TRANSLATIONS[language];
  return translation[key] ?? (en as Partial<Translation>)[key] ?? '';
}

/** A <meta> of the head: `<meta name="description">` or `<meta property="og:title">`. */
export interface MetaTag {
  readonly attribute: 'name' | 'property';
  readonly name: string;
  readonly content: string;
}

/** The head of a language's page. */
export interface PageMeta {
  readonly title: string;
  /** The page's own address: its canonical link and og:url, written by the build only. */
  readonly address: string;
  /** The <meta> tags whose content is in the language. */
  readonly tags: readonly MetaTag[];
  /** The og:locale:alternate tags: the locales of the other languages, never the page's own. */
  readonly alternateLocales: readonly string[];
}

/** The title, the address and the language's <meta> tags of its page. */
export function pageMeta(language: Language): PageMeta {
  const title = languageText(language, 'page.title');
  const description = languageText(language, 'page.description');
  const imageAlt = languageText(language, 'page.imageAlt');
  const tag = (attribute: MetaTag['attribute'], name: string, content: string): MetaTag => ({
    attribute,
    name,
    content,
  });
  return {
    title,
    address: languageAddress(language),
    tags: [
      tag('name', 'description', description),
      tag('property', 'og:title', title),
      tag('property', 'og:description', description),
      tag('property', 'og:image:alt', imageAlt),
      tag('property', 'og:locale', LOCALES[language]),
      tag('name', 'twitter:title', title),
      tag('name', 'twitter:description', description),
      tag('name', 'twitter:image:alt', imageAlt),
    ],
    alternateLocales: (Object.keys(LOCALES) as Language[])
      .filter((code) => code !== language)
      .map((code) => LOCALES[code]),
  };
}
