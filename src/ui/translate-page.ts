/**
 * Puts the page in the chosen language: every element marked data-i18n
 * (its content), data-i18n-title and data-i18n-aria-label. The English
 * written in index.html is kept, to come back to it.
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

const STORAGE_KEY = 'ink6128-lang';
/** The marker attribute, and the attribute it translates ('' for the content). */
const ATTRIBUTES = [
  ['data-i18n', ''],
  ['data-i18n-title', 'title'],
  ['data-i18n-aria-label', 'aria-label'],
] as const;

const english = new WeakMap<HTMLElement, Partial<Record<string, string>>>();
const listeners: (() => void)[] = [];

function translate(root: ParentNode): void {
  for (const [marker, attribute] of ATTRIBUTES) {
    for (const element of Array.from(root.querySelectorAll<HTMLElement>(`[${marker}]`))) {
      const key = element.getAttribute(marker) ?? '';
      const kept = english.get(element) ?? {};
      english.set(element, kept);
      const slot = attribute || 'content';
      const original = (kept[slot] ??= attribute
        ? (element.getAttribute(attribute) ?? '')
        : element.innerHTML);
      const text = pageText(key) ?? original;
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

/** Called after each change of language, for the texts set by the code. */
export function onLanguageChange(listener: () => void): void {
  listeners.push(listener);
}

export function setLanguage(language: Language): void {
  useLanguage(language);
  localStorage.setItem(STORAGE_KEY, language);
  document.documentElement.lang = language;
  translate(document);
  for (const listener of listeners) listener();
}

/** Picks the language at start-up and fills the language menu. */
export function bindLanguage(select: HTMLSelectElement): void {
  for (const [code, name] of Object.entries(LANGUAGES)) select.add(new Option(name, code));
  const language = pickLanguage(
    location.search,
    localStorage.getItem(STORAGE_KEY),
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
    localStorage.setItem(STORAGE_KEY, chosen);
    location.assign(languageHref(chosen, location.pathname, location.search, location.hash));
  });
}
