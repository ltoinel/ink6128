import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pageTexts } from '../scripts/page-texts';
import { en } from '../src/i18n/en';
import {
  languageHref,
  LANGUAGES,
  pathLanguage,
  pickLanguage,
  siteRoot,
  t,
  TRANSLATIONS,
  useLanguage,
} from '../src/i18n/i18n';

const page = pageTexts(readFileSync('index.html', 'utf8'));
const keys = [...new Set([...page.keys(), ...Object.keys(en)])].sort();
const english = (key: string): string => page.get(key) ?? en[key as keyof typeof en];

/** The tags of a text, with the links' targets: a translation must keep them all. */
const markup = (text: string): string[] =>
  [...text.matchAll(/<\/?(\w+)[^>]*>/g)]
    .map((m) => `${m[1]}${/href="([^"]*)"/.exec(m[0])?.[1] ?? ''}`)
    .sort();
const placeholders = (text: string): string[] => [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();

describe('translations', () => {
  it('reads the page texts with their English', () => {
    expect(page.get('nav.disks')).toBe('Disks');
    expect(page.get('toolbar.reset.title')).toBe('Reset the machine');
    expect(page.get('help.start')).toMatch(/^<h2>Getting started<\/h2>/);
  });

  for (const [language, translation] of Object.entries(TRANSLATIONS)) {
    describe(LANGUAGES[language as keyof typeof LANGUAGES], () => {
      it('has every text of the page and of the code, and nothing else', () => {
        expect(Object.keys(translation).sort()).toEqual(keys);
      });

      it('keeps the markup, the links and the {placeholders}', () => {
        for (const key of keys) {
          const text = translation[key] ?? '';
          expect(text.trim(), key).not.toBe('');
          expect(markup(text), key).toEqual(markup(english(key)));
          expect(placeholders(text), key).toEqual(placeholders(english(key)));
        }
      });
    });
  }

  it('picks the language from the URL, then the saved choice, then the browser', () => {
    expect(pickLanguage('?lang=de', 'fr', ['es'])).toBe('de');
    expect(pickLanguage('', 'fr', ['es'])).toBe('fr');
    expect(pickLanguage('', null, ['pt-BR', 'en'])).toBe('pt');
    expect(pickLanguage('?lang=xx', null, ['ja', 'zh'])).toBe('en');
  });

  it('takes the language of the page address before the saved choice', () => {
    expect(pickLanguage('', 'de', ['es'], '/fr/')).toBe('fr');
    expect(pickLanguage('?lang=it', 'de', ['es'], '/fr/')).toBe('it');
    expect(pickLanguage('', 'de', ['es'], '/')).toBe('de');
    expect(pathLanguage('/fr/index.html')).toBe('fr');
    expect(pathLanguage('/en/')).toBeUndefined();
    expect(pathLanguage('/xx/')).toBeUndefined();
  });

  it('links each language page and finds the site root from it', () => {
    expect(languageHref('fr', '/', '?lang=de&crtc=1', '#help')).toBe('/fr/?crtc=1#help');
    expect(languageHref('en', '/fr/', '', '#disks')).toBe('/#disks');
    expect(languageHref('de', '/fr/index.html', '?disk=neonheat', '')).toBe('/de/?disk=neonheat');
    expect(languageHref('es', '/ink6128/', '', '')).toBe('/ink6128/es/');
    expect(siteRoot('/fr/')).toBe('../');
    expect(siteRoot('/')).toBe('./');
  });

  it('translates the code texts, with English for what is missing', () => {
    useLanguage('fr');
    expect(t('games.loading', { title: 'Neon Heat' })).toContain('Neon Heat');
    expect(t('games.loading', { title: 'Neon Heat' })).not.toBe('Loading Neon Heat…');
    useLanguage('en');
    expect(t('games.loading', { title: 'Neon Heat' })).toBe('Loading Neon Heat…');
    expect(t('debugger.stopped')).toBe('Stopped at {address}');
  });
});
