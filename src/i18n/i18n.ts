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

/**
 * The language to show: ?lang= in the URL, then the visitor's choice, then
 * the browser's preferred languages (fr-CA counts as fr), then English.
 */
export function pickLanguage(search: string, saved: string | null, preferred: readonly string[]): Language {
  const asked = new URLSearchParams(search).get('lang');
  for (const code of [asked, saved, ...preferred]) {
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

/** A page text (data-i18n key) in the current language; undefined keeps the English of the page. */
export function pageText(key: string): string | undefined {
  return language === 'en' ? undefined : TRANSLATIONS[language][key];
}
