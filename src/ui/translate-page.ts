/**
 * Puts the page in its language at start-up: every element marked data-i18n
 * (its content), data-i18n-title and data-i18n-aria-label. The language
 * pages (/fr/…) are already translated by the build; this also covers
 * ?lang= and the root page in the visitor's language. Changing language
 * loads the other page.
 */
import {
  currentLanguage,
  languageHref,
  LANGUAGES,
  pageText,
  pickLanguage,
  t,
  useLanguage,
  type Language,
} from '../i18n/i18n';
import { settings } from './safe-storage';

const STORAGE_KEY = 'ink6128-lang';
/** The marker attribute, and the attribute it translates ('' for the content). */
const ATTRIBUTES = [
  ['data-i18n', ''],
  ['data-i18n-title', 'title'],
  ['data-i18n-aria-label', 'aria-label'],
] as const;

function translate(root: ParentNode): void {
  for (const [marker, attribute] of ATTRIBUTES) {
    for (const element of Array.from(root.querySelectorAll<HTMLElement>(`[${marker}]`))) {
      // English (no translation): index.html already holds the text.
      const text = pageText(element.getAttribute(marker) ?? '');
      if (text === undefined) continue;
      if (attribute) element.setAttribute(attribute, text);
      else element.innerHTML = text;
    }
  }
  document.title = t('page.title');
  describe();
}

/** What search engines and link previews read: one address and one description per language. */
function describe(): void {
  const language = currentLanguage();
  const meta = (selector: string, value: string): void => {
    document.head.querySelector(selector)?.setAttribute('content', value);
  };
  document.head.querySelector('link[rel=canonical]')?.setAttribute('href', ADDRESSES[language]);
  meta('meta[name=description]', t('page.description'));
  meta('meta[property="og:description"]', t('page.description'));
  meta('meta[property="og:title"]', t('page.title'));
  meta('meta[property="og:locale"]', LOCALES[language]);
}

const SITE = 'https://ink6128.com/';
/** One fixed address per language (the static pages): nothing typed by the visitor ends up in the page. */
const ADDRESSES: Readonly<Record<Language, string>> = {
  en: SITE,
  fr: `${SITE}fr/`,
  es: `${SITE}es/`,
  de: `${SITE}de/`,
  it: `${SITE}it/`,
  pt: `${SITE}pt/`,
};

const LOCALES: Readonly<Record<Language, string>> = {
  en: 'en_GB',
  fr: 'fr_FR',
  es: 'es_ES',
  de: 'de_DE',
  it: 'it_IT',
  pt: 'pt_PT',
};

/** Picks the language at start-up and fills the language menu. */
export function bindLanguage(select: HTMLSelectElement): void {
  for (const [code, name] of Object.entries(LANGUAGES)) {
    // Each language's name is written in that language (WCAG 3.1.2, language of parts).
    const option = new Option(name, code);
    option.lang = code;
    select.add(option);
  }
  const language = pickLanguage(
    location.search,
    settings.getItem(STORAGE_KEY),
    navigator.languages,
    location.pathname,
  );
  select.value = language;
  useLanguage(language);
  document.documentElement.lang = language;
  translate(document);
  select.addEventListener('change', () => {
    const chosen = Object.keys(LANGUAGES).find((code) => code === select.value) as Language | undefined;
    if (!chosen) return;
    // Each language has its own page (/fr/…): go there, so the address can be shared and indexed.
    settings.setItem(STORAGE_KEY, chosen);
    location.assign(languageHref(chosen, location.pathname, location.search, location.hash));
  });
}
