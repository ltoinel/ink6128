import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildFacts,
  languageAddress,
  languagePages,
  sourceDate,
  translatePage,
  withStructuredData,
} from '../scripts/language-pages';
import {
  faqEntries,
  readWebApplication,
  setStructuredData,
  structuredData,
} from '../scripts/structured-data';
import { decodeEntities } from '../scripts/html-tree';
import { en } from '../src/i18n/en';
import { TRANSLATIONS, type Language } from '../src/i18n/i18n';

const html = readFileSync('index.html', 'utf8');
const facts = { version: '9.8.7', dateModified: '2026-12-31' };
const english = withStructuredData(html, 'en', facts);
const OTHERS = Object.keys(TRANSLATIONS) as Exclude<Language, 'en'>[];

type Json = Record<string, unknown>;
/** The JSON-LD of a page, parsed: it must be valid JSON. */
function jsonLd(page: string): { app: Json; faq: Json } {
  const source = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(page)?.[1] ?? '';
  const data = JSON.parse(source) as { '@context': string; '@graph': Json[] };
  expect(data['@context']).toBe('https://schema.org');
  const [app, faq] = data['@graph'];
  return { app: app, faq: faq };
}

/** The text of some HTML: tags removed until none is left (one pass can leave a tag made of the pieces of two). */
function stripTags(html: string): string {
  let text = html;
  for (let before = ''; before !== text;) {
    before = text;
    text = text.replace(/<[^>]*>/g, '');
  }
  return text;
}

/** The questions and answers as a reader sees them in the help's FAQ text (h3, then its paragraph). */
function visibleFaq(faqHtml: string): { question: string; answer: string }[] {
  return [...faqHtml.matchAll(/<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>/g)].map(([, question, answer]) => ({
    question: decodeEntities(question.replace(/\s+/g, ' ').trim()),
    answer: decodeEntities(stripTags(answer).replace(/\s+/g, ' ').trim()),
  }));
}

const featureKeys = Object.keys(en).filter((key) => key.startsWith('schema.feature.'));

describe('structured data', () => {
  it('describes the web application with its version, date, features and repository', () => {
    const { app } = jsonLd(english);
    expect(app['@type']).toBe('WebApplication');
    expect(app.softwareVersion).toBe('9.8.7');
    expect(app.dateModified).toBe('2026-12-31');
    expect(app.url).toBe('https://ink6128.com/');
    expect(app.description).toBe(en['page.description']);
    expect(app.featureList).toEqual(featureKeys.map((key) => en[key as keyof typeof en]));
    expect(app.sameAs).toContain('https://github.com/ltoinel/ink6128');
    expect(app.codeRepository).toBe('https://github.com/ltoinel/ink6128');
    expect(app.license).toBe('https://opensource.org/licenses/MIT');
  });

  it('builds the FAQ from the questions and answers shown in the help', () => {
    const { faq } = jsonLd(english);
    const pageFaq = /<section id="help-faq"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? '';
    const visible = visibleFaq(pageFaq);
    expect(visible.length).toBeGreaterThanOrEqual(5);
    expect(visible.length).toBeLessThanOrEqual(8);
    expect(faq['@type']).toBe('FAQPage');
    expect(faq.inLanguage).toBe('en');
    expect(faq.mainEntity).toEqual(
      visible.map(({ question, answer }) => ({
        '@type': 'Question',
        name: question,
        acceptedAnswer: { '@type': 'Answer', text: answer },
      })),
    );
  });

  for (const language of OTHERS) {
    it(`is in ${language} on the ${language} page, as valid JSON`, () => {
      const page = translatePage(english, language);
      const { app, faq } = jsonLd(page);
      const translation = TRANSLATIONS[language];
      expect(app.url).toBe(languageAddress(language));
      expect(app.description).toBe(translation['page.description']);
      expect(app.featureList).toEqual(featureKeys.map((key) => translation[key]));
      // Kept from the English page the build made first.
      expect(app.softwareVersion).toBe('9.8.7');
      expect(app.dateModified).toBe('2026-12-31');
      expect(faq.inLanguage).toBe(language);
      const visible = visibleFaq(translation['help.faq']);
      expect((faq.mainEntity as Json[]).map((entry) => entry.name)).toEqual(
        visible.map((entry) => entry.question),
      );
      expect(faqEntries(page)).toEqual(visible);
    });
  }

  it('is valid JSON in every page the build writes, each in its language', () => {
    // The build plugin itself, writing into a folder of its own: no dist/ needed, none stale.
    const outDir = mkdtempSync(join(tmpdir(), 'language-pages-'));
    try {
      const plugin = languagePages();
      (plugin.configResolved as (config: unknown) => void)({ root: '.', build: { outDir } });
      const page = (plugin.transformIndexHtml as (html: string) => string)(html);
      writeFileSync(join(outDir, 'index.html'), page);
      copyFileSync('public/sitemap.xml', join(outDir, 'sitemap.xml'));
      (plugin.closeBundle as () => void)();
      for (const language of ['en', ...OTHERS] as Language[]) {
        const built = readFileSync(
          join(outDir, language === 'en' ? 'index.html' : `${language}/index.html`),
          'utf8',
        );
        const { app, faq } = jsonLd(built);
        expect(app.softwareVersion).toBe(buildFacts().version);
        expect(faq.inLanguage).toBe(language);
      }
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it('reads the version from package.json and dates the build by its last commit', () => {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    const commit = execFileSync('git', ['log', '-1', '--format=%cI'], { encoding: 'utf8' }).trim();
    expect(buildFacts()).toEqual({ version, dateModified: new Date(commit).toISOString().slice(0, 10) });
  });

  it('gives the same date whatever the day of the build', () => {
    const monday = new Date('2027-01-04T12:00:00Z');
    const friday = new Date('2027-01-08T12:00:00Z');
    // The commit's date, in UTC.
    expect(sourceDate('2026-12-14T00:53:15+01:00', undefined, monday)).toBe('2026-12-13');
    expect(sourceDate('2026-12-14T00:53:15+01:00', '0', friday)).toBe('2026-12-13');
    // Outside git, SOURCE_DATE_EPOCH (seconds).
    expect(sourceDate(undefined, '1765670400', monday)).toBe('2025-12-14');
    expect(sourceDate('not a date', '1765670400', friday)).toBe('2025-12-14');
    // Neither: the day of the build.
    expect(sourceDate(undefined, undefined, monday)).toBe('2027-01-04');
    expect(sourceDate(undefined, 'soon', friday)).toBe('2027-01-08');
  });

  it('has no FAQ without the help section, and keeps "</" from closing the script', () => {
    const page =
      '<script type="application/ld+json">{"@type":"WebApplication","name":"<\\/script>"}</script>';
    const data = structuredData(page, {
      language: 'en',
      url: 'https://ink6128.com/',
      description: 'd',
      features: [],
    });
    expect(data['@graph']).toHaveLength(1);
    const written = setStructuredData(page, data);
    expect(written.match(/<\/script>/g)).toHaveLength(1);
    expect(readWebApplication(written).name).toBe('</script>');
  });

  it('refuses a page without structured data or without a WebApplication', () => {
    expect(() => readWebApplication('<p>no data</p>')).toThrow(/ld\+json/);
    expect(() => readWebApplication('<script type="application/ld+json">{"@type":"Thing"}</script>')).toThrow(
      /WebApplication/,
    );
    expect(() => setStructuredData('<p></p>', {})).toThrow(/ld\+json/);
  });
});
