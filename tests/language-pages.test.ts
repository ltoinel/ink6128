import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { languageAddress, translatePage } from '../scripts/language-pages';
import { markedTexts } from '../scripts/page-texts';
import { TRANSLATIONS } from '../src/i18n/i18n';
import { OTHER_LANGUAGES, pageMeta } from '../src/i18n/page-meta';

const html = readFileSync('index.html', 'utf8');
const squeeze = (text: string): string => text.replace(/\s+/g, ' ').trim();

describe('static language pages', () => {
  const page = translatePage(html, 'fr');

  it('carries every marked text in the language, nothing left in English', () => {
    for (const { key, text } of markedTexts(page)) {
      const expected = squeeze(TRANSLATIONS.fr[key]).replace(/&(?![#\w]+;)/g, '&amp;');
      expect(text.replace(/&quot;/g, '"'), key).toBe(expected.replace(/&quot;/g, '"'));
    }
    expect(markedTexts(page)).toHaveLength(markedTexts(html).length);
  });

  it('describes itself in the language for search engines and link previews', () => {
    expect(page).toContain('<html lang="fr">');
    expect(page).toContain(`<title>${TRANSLATIONS.fr['page.title']}</title>`);
    expect(page).toContain('<link rel="canonical" href="https://ink6128.com/fr/" />');
    expect(page).toMatch(/property="og:url"\s+content="https:\/\/ink6128\.com\/fr\/"/);
    expect(page).toMatch(/property="og:locale"\s+content="fr_FR"/);
    expect(page).toContain(TRANSLATIONS.fr['page.description'].slice(0, 40));
  });

  it('finds the files of the site root from its folder', () => {
    expect(page).toContain('href="../manifest.webmanifest"');
    expect(page).not.toMatch(/\s(?:src|href)="\.\//);
    // the hreflang links and the help's own anchors are untouched
    expect(page).toContain('hreflang="de" href="https://ink6128.com/de/"');
    expect(page).toContain('href="#help-keyboard"');
  });

  it('gives every language its own address', () => {
    expect(languageAddress('en')).toBe('https://ink6128.com/');
    expect(languageAddress('pt')).toBe('https://ink6128.com/pt/');
  });

  it('writes the head the page itself writes when it translates in the browser: one pageMeta', () => {
    const contentOf = (doc: string, attribute: string, name: string): string | undefined =>
      new RegExp(`<meta\\s+${attribute}="${name}"\\s+content="([^"]*)"`).exec(doc)?.[1];
    for (const language of OTHER_LANGUAGES) {
      const built = translatePage(html, language);
      const meta = pageMeta(language);
      expect(meta.tags.length).toBeGreaterThan(0);
      for (const { attribute, name, content } of meta.tags) {
        // index.html holds every tag, so the browser's querySelector finds it too.
        expect(contentOf(html, attribute, name), `${name} in index.html`).toBeDefined();
        expect(
          contentOf(built, attribute, name)
            ?.replace(/&quot;/g, '"')
            .replace(/&amp;/g, '&'),
          `${language} ${name}`,
        ).toBe(content);
      }
      expect(built).toContain(`<link rel="canonical" href="${meta.address}" />`);
      expect(built).toContain(`<title>${meta.title}</title>`);
    }
  });

  it('describes the English page with the site root and the English texts', () => {
    const meta = pageMeta('en');
    expect(meta.address).toBe('https://ink6128.com/');
    expect(meta.tags).toContainEqual({ attribute: 'property', name: 'og:locale', content: 'en_GB' });
    expect(meta.tags).toContainEqual({ attribute: 'name', name: 'twitter:title', content: meta.title });
  });
});
