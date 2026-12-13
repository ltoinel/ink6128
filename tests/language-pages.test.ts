import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { languageAddress, setAlternateLocales, translatePage, withLastmod } from '../scripts/language-pages';
import { markedTexts } from '../scripts/page-texts';
import { TRANSLATIONS } from '../src/i18n/i18n';
import { LOCALES, OTHER_LANGUAGES, pageMeta } from '../src/i18n/page-meta';
import { LANGUAGES, type Language } from '../src/i18n/i18n';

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

  it('lists every other locale as an alternate, never the page own locale', () => {
    for (const language of OTHER_LANGUAGES) {
      const built = translatePage(html, language);
      const alternates = [...built.matchAll(/property="og:locale:alternate" content="([^"]*)"/g)].map(
        (m) => m[1],
      );
      const others = Object.entries(LOCALES)
        .filter(([code]) => code !== language)
        .map(([, locale]) => locale);
      expect(alternates.sort(), language).toEqual(others.sort());
      // right after og:locale, as in index.html
      expect(built).toMatch(/content="\w\w_\w\w" \/>\n\s*<meta property="og:locale:alternate"/);
    }
    expect(() => setAlternateLocales('<head></head>', ['fr_FR'])).toThrow(/og:locale/);
  });

  it('keeps the address out of the tags the browser rewrites, so a root page shown in French stays the root page', () => {
    for (const language of Object.keys(LANGUAGES) as Language[]) {
      const names = pageMeta(language).tags.map((tag) => tag.name);
      expect(names).not.toContain('og:url');
      expect(names).toEqual(expect.arrayContaining(['og:image:alt', 'twitter:image:alt']));
    }
  });

  it('keeps every description short enough for a search result (at most 160 characters)', () => {
    for (const language of Object.keys(LANGUAGES) as Language[]) {
      const description = pageMeta(language).tags.find((tag) => tag.name === 'description')?.content ?? '';
      expect(description.length, language).toBeGreaterThan(100);
      expect(description.length, language).toBeLessThanOrEqual(160);
    }
  });

  it('dates every sitemap address with the day of the build', () => {
    const sitemap = readFileSync('public/sitemap.xml', 'utf8');
    const dated = withLastmod(sitemap, '2026-12-12');
    const addresses = [...sitemap.matchAll(/<loc>/g)].length;
    expect(addresses).toBe(6);
    expect([...dated.matchAll(/<loc>[^<]*<\/loc>\n\s*<lastmod>2026-12-12<\/lastmod>/g)]).toHaveLength(
      addresses,
    );
    // built twice, still one date per address
    expect(withLastmod(dated, '2026-12-13').match(/<lastmod>/g)).toHaveLength(addresses);
  });
});
