/**
 * Translations: the language of the page and the texts set by the code.
 * The page's own texts are translated by src/ui/translate-page.ts.
 */
import { de } from './de';
import { en, type MessageKey } from './en';
import { es } from './es';
import { fr } from './fr';
import { it } from './it';
import { pt } from './pt';

export const LANGUAGES = {
  en: 'English',
  fr: 'Français',
  es: 'Español',
  de: 'Deutsch',
  it: 'Italiano',
  pt: 'Português',
} as const;

export type Language = keyof typeof LANGUAGES;

/** Every text of a language: the page's data-i18n keys and the code's keys (see en.ts). */
export type Translation = Readonly<Record<string, string>>;

export const TRANSLATIONS: Readonly<Record<Exclude<Language, 'en'>, Translation>> = { fr, es, de, it, pt };

const isLanguage = (code: string): code is Language => code in LANGUAGES;

/** The language of a page's address: /fr/ is French; the site root has none. */
export function pathLanguage(path: string): Language | undefined {
  const code = /\/(\w\w)\/(?:index\.html)?$/.exec(path)?.[1];
  return code !== undefined && code !== 'en' && isLanguage(code) ? code : undefined;
}

/**
 * The language to show: ?lang= in the URL, then the page's own (/fr/), then
 * the visitor's choice, then the browser's preferred languages (fr-CA counts
 * as fr), then English.
 */
export function pickLanguage(
  search: string,
  saved: string | null,
  preferred: readonly string[],
  path = '/',
): Language {
  const asked = new URLSearchParams(search).get('lang');
  for (const code of [asked, pathLanguage(path) ?? null, saved, ...preferred]) {
    const base = code?.toLowerCase().split('-')[0];
    if (base && isLanguage(base)) return base;
  }
  return 'en';
}

let language: Language = 'en';

export function currentLanguage(): Language {
  return language;
}

export function useLanguage(next: Language): void {
  language = next;
}

/** A text in the current language, English when it is missing; {name} takes params.name. */
export function t(key: MessageKey, params: Readonly<Record<string, string | number>> = {}): string {
  const text = (language === 'en' ? undefined : TRANSLATIONS[language][key]) ?? en[key];
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

/** The site's root relative to the page at `path`: '../' from /fr/, './' from the root page. */
export function siteRoot(path: string): string {
  return pathLanguage(path.replace(/[^/]*$/, '')) === undefined ? './' : '../';
}

/**
 * The address of a language's page, relative to the page at `path`: the site
 * root for English, fr/ for French. The other parameters and the hash are kept.
 */
export function languageHref(language: Language, path: string, search: string, hash: string): string {
  const folder = path.replace(/[^/]*$/, '');
  const root = pathLanguage(folder) === undefined ? folder : folder.slice(0, -3);
  const params = new URLSearchParams(search);
  params.delete('lang');
  const query = params.toString();
  return `${root}${language === 'en' ? '' : `${language}/`}${query ? `?${query}` : ''}${hash}`;
}

/** A page text (data-i18n key) in the current language; undefined keeps the English of the page. */
export function pageText(key: string): string | undefined {
  return language === 'en' ? undefined : TRANSLATIONS[language][key];
}
