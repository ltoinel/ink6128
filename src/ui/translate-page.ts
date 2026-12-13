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
  useLanguage,
  type Language,
} from '../i18n/i18n';
import { MARKER_ATTRIBUTES, pageMeta } from '../i18n/page-meta';
import { settings } from './safe-storage';

const STORAGE_KEY = 'ink6128-lang';

function translate(root: ParentNode): void {
  for (const [marker, attribute] of MARKER_ATTRIBUTES) {
    for (const element of Array.from(root.querySelectorAll<HTMLElement>(`[${marker}]`))) {
      // English (no translation): index.html already holds the text.
      const text = pageText(element.getAttribute(marker) ?? '');
      if (text === undefined) continue;
      if (attribute) element.setAttribute(attribute, text);
      else element.innerHTML = text;
    }
  }
  describe();
}

/**
 * What link previews read, in the language shown. The address (canonical link,
 * og:url) is left as the page was served: the root page shown in French is
 * still the root page, and /fr/ already carries its own.
 */
function describe(): void {
  const meta = pageMeta(currentLanguage());
  document.title = meta.title;
  for (const { attribute, name, content } of meta.tags) {
    document.head.querySelector(`meta[${attribute}="${name}"]`)?.setAttribute('content', content);
  }
  const locale = document.head.querySelector('meta[property="og:locale"]');
  for (const old of Array.from(document.head.querySelectorAll('meta[property="og:locale:alternate"]')))
    old.remove();
  for (const code of [...meta.alternateLocales].reverse()) {
    const alternate = document.createElement('meta');
    alternate.setAttribute('property', 'og:locale:alternate');
    alternate.content = code;
    locale?.after(alternate);
  }
}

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
