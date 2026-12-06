import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { languageAddress, translatePage } from '../scripts/language-pages';
import { markedTexts } from '../scripts/page-texts';
import { TRANSLATIONS } from '../src/i18n/i18n';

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
});
