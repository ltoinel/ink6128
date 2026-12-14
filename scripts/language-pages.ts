/**
 * One static page per language: /fr/, /es/, /de/, /it/, /pt/. Each is the
 * built index.html with its marked texts (data-i18n…) already translated and
 * its head (lang, title, description, canonical, Open Graph, structured data) in that language,
 * so search engines and link previews read the right language without running
 * the script. The page then works as usual: the script finds the language in
 * the path.
 */
import type { Plugin, ResolvedConfig, ViteDevServer } from 'vite';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { TRANSLATIONS, type Language, type Translation } from '../src/i18n/i18n';
import {
  FEATURE_KEYS,
  languageAddress,
  languageText,
  OTHER_LANGUAGES,
  pageMeta,
  SITE,
} from '../src/i18n/page-meta';
import { markedTexts } from './page-texts';
import { setStructuredData, structuredData } from './structured-data';

export { languageAddress, SITE };

const escapeAttribute = (text: string): string =>
  text.replace(/&(?![#\w]+;)/g, '&amp;').replace(/"/g, '&quot;');

/** Sets the content="" of the <meta> whose `attribute` is `name`. */
function setMeta(html: string, attribute: string, name: string, value: string): string {
  const meta = new RegExp(`(<meta\\s+${attribute}="${name}"\\s+content=")[^"]*(")`);
  if (!meta.test(html)) throw new Error(`No <meta ${attribute}="${name}">`);
  return html.replace(meta, `$1${escapeAttribute(value)}$2`);
}

/** Replaces the og:locale:alternate tags with one per locale, right after og:locale. */
export function setAlternateLocales(html: string, locales: readonly string[]): string {
  const stripped = html.replace(
    /\n[ \t]*<meta\s+property="og:locale:alternate"\s+content="[^"]*"\s*\/>/g,
    '',
  );
  const locale = /(\n([ \t]*)<meta\s+property="og:locale"\s+content="[^"]*"\s*\/>)/;
  if (!locale.test(stripped)) throw new Error('No <meta property="og:locale">');
  return stripped.replace(locale, (line: string, _match: string, indent: string) =>
    [
      line,
      ...locales.map((code) => `\n${indent}<meta property="og:locale:alternate" content="${code}" />`),
    ].join(''),
  );
}

/** The sitemap with each address's last change: the day of the build (search engines read lastmod). */
export function withLastmod(sitemap: string, date: string): string {
  return sitemap
    .replace(/\s*<lastmod>[^<]*<\/lastmod>/g, '')
    .replace(
      /([ \t]*)<loc>([^<]*)<\/loc>/g,
      (loc: string, indent: string) => `${loc}\n${indent}<lastmod>${date}</lastmod>`,
    );
}

function setLink(html: string, rel: string, href: string): string {
  const link = new RegExp(`(<link\\s+rel="${rel}"\\s+href=")[^"]*(")`);
  if (!link.test(html)) throw new Error(`No <link rel="${rel}">`);
  return html.replace(link, `$1${href}$2`);
}

/** What the build adds to the structured data: the version and the day of its last change. */
export interface BuildFacts {
  version: string;
  dateModified: string;
}

/** The date (UTC) of the last commit, as `git log` gives it; undefined outside a git checkout. */
function lastCommitDate(root: string): string | undefined {
  try {
    return execFileSync('git', ['log', '-1', '--format=%cI'], {
      cwd: root,
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim();
  } catch {
    return undefined;
  }
}

/**
 * The day the sources last changed, so that building the same commit on
 * another day gives the same page (and the same service worker cache id):
 * the last commit's date, else SOURCE_DATE_EPOCH (seconds, the convention of
 * reproducible builds), else today when neither is known.
 */
export function sourceDate(
  commitDate: string | undefined,
  epoch: string | undefined,
  today: Date = new Date(),
): string {
  const commit = commitDate ? new Date(commitDate) : undefined;
  if (commit && !Number.isNaN(commit.getTime())) return commit.toISOString().slice(0, 10);
  const seconds = epoch ? Number(epoch) : Number.NaN;
  if (Number.isFinite(seconds)) return new Date(seconds * 1000).toISOString().slice(0, 10);
  return today.toISOString().slice(0, 10);
}

/** The version in package.json, and the day of the last commit. */
export function buildFacts(root = '.'): BuildFacts {
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
  return { version, dateModified: sourceDate(lastCommitDate(root), process.env.SOURCE_DATE_EPOCH) };
}

/**
 * The page with its structured data in `language`: the FAQ is read from the
 * page, so `html` must already be translated. The version and the date are
 * kept from the page when `facts` is left out.
 */
export function withStructuredData(html: string, language: Language, facts?: BuildFacts): string {
  const text = (key: string): string => languageText(language, key);
  return setStructuredData(
    html,
    structuredData(html, {
      language,
      url: languageAddress(language),
      description: text('page.description'),
      features: FEATURE_KEYS.map(text),
      ...facts,
    }),
  );
}

/** The page in another language. `html` is index.html, its marked texts in English. */
export function translatePage(html: string, language: Exclude<Language, 'en'>): string {
  const translation: Readonly<Partial<Translation>> = TRANSLATIONS[language];
  let page = html;
  // From the end, so the positions found in the English stay right.
  for (const { key, start, end, target } of markedTexts(html).sort((a, b) => b.start - a.start)) {
    const text = translation[key];
    if (text === undefined) throw new Error(`${language}: no translation for ${key}`);
    page = page.slice(0, start) + (target ? escapeAttribute(text) : text) + page.slice(end);
  }
  const meta = pageMeta(language);
  page = page.replace(/<html lang="en">/, `<html lang="${language}">`);
  page = page.replace(/<title>[^<]*<\/title>/, `<title>${meta.title}</title>`);
  for (const { attribute, name, content } of meta.tags) page = setMeta(page, attribute, name, content);
  page = setMeta(page, 'property', 'og:url', meta.address);
  page = setLink(page, 'canonical', meta.address);
  page = setAlternateLocales(page, meta.alternateLocales);
  page = withStructuredData(page, language);
  // The page sits one folder down: ./assets/x.js becomes ../assets/x.js.
  return page.replace(/(\s(?:src|href)=")\.\//g, '$1../');
}

/**
 * Writes fr/index.html… next to the built index.html, and serves them in
 * development. The English page gets its structured data on the way.
 */
export function languagePages(): Plugin {
  let outDir = 'dist';
  let root = '.';
  return {
    name: 'ink6128-language-pages',
    configResolved(config: ResolvedConfig) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    transformIndexHtml(html: string) {
      return withStructuredData(html, 'en', buildFacts(root));
    },
    // Once Vite has written index.html with its final asset names.
    closeBundle() {
      const sitemap = join(outDir, 'sitemap.xml');
      writeFileSync(sitemap, withLastmod(readFileSync(sitemap, 'utf8'), buildFacts(root).dateModified));
      const html = readFileSync(join(outDir, 'index.html'), 'utf8');
      for (const language of OTHER_LANGUAGES) {
        mkdirSync(join(outDir, language), { recursive: true });
        writeFileSync(join(outDir, language, 'index.html'), translatePage(html, language));
      }
    },
    configureServer(server: ViteDevServer) {
      server.middlewares.use((request, response, next) => {
        const match = /^\/(\w\w)\/(?:index\.html)?(?:[?#]|$)/.exec(request.url ?? '');
        const language = OTHER_LANGUAGES.find((code) => code === match?.[1]);
        if (!language) {
          next();
          return;
        }
        server
          .transformIndexHtml('/index.html', readFileSync('index.html', 'utf8'))
          .then((html) => {
            response.setHeader('Content-Type', 'text/html; charset=utf-8');
            response.end(translatePage(html, language));
          })
          .catch(next);
      });
    },
  };
}
