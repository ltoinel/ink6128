/**
 * /llms.txt and /llms-full.txt: the site in Markdown for language models and
 * answer engines, following the llms.txt proposal (https://llmstxt.org/): an
 * H1, a summary in a blockquote, then sections of links with a line each.
 * llms-full.txt holds the whole English help, the discs, the features, the
 * licence and the version. Both are written by the build from what the page
 * uses (index.html, disks/<id>/disk.json, package.json, CHANGELOG.md), never
 * by hand, and served by the dev server.
 */
import type { Plugin, ResolvedConfig, ViteDevServer } from 'vite';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { en } from '../src/i18n/en';
import { LANGUAGES, TRANSLATIONS, type Language } from '../src/i18n/i18n';
import {
  byId,
  decodeEntities,
  findAll,
  findFirst,
  isElement,
  parseHtml,
  textOf,
  type Element,
  type Node,
} from './html-tree';
import { languageAddress, SITE } from './language-pages';

export const REPOSITORY = 'https://github.com/ltoinel/ink6128';
const SOURCE_FILE = (path: string): string => `${REPOSITORY}/blob/main/${path}`;

// ---------------------------------------------------------------------------
// HTML to Markdown, for the markup the help is written in.

const escapeText = (text: string): string => text.replace(/([\\`*_[\]<])/g, '\\$1');

/** A link of the page as an absolute address: #help-keyboard is https://ink6128.com/#help-keyboard. */
export function absoluteUrl(href: string, base = SITE): string {
  return /^(?:[a-z][\w+.-]*:)/i.test(href) ? href : new URL(href, base).href;
}

function code(text: string): string {
  const fence = text.includes('`') ? '``' : '`';
  return `${fence}${text}${fence}`;
}

/** Wraps the text in a mark (** or *), keeping the spaces around it outside. */
function wrap(text: string, mark: string): string {
  const [, before, inner, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  return inner ? `${before}${mark}${inner}${mark}${after}` : text;
}

/** The Markdown of a run of text and inline elements, on one line. */
export function inlineMarkdown(nodes: readonly Node[], base = SITE): string {
  const render = (node: Node): string => {
    if (!isElement(node)) return escapeText(decodeEntities(node.replace(/\s+/g, ' ')));
    const inner = (): string => node.children.map(render).join('');
    switch (node.tag) {
      case 'code':
      case 'kbd':
        return code(textOf(node));
      case 'b':
      case 'strong':
        return wrap(inner(), '**');
      case 'i':
      case 'em':
        return wrap(inner(), '*');
      case 'a': {
        const href = node.attributes.href;
        return href ? `[${inner().trim()}](${absoluteUrl(href, base)})` : inner();
      }
      case 'br':
        return ' ';
      default:
        return inner();
    }
  };
  return nodes.map(render).join('').replace(/\s+/g, ' ').trim();
}

const cells = (row: Element): Element[] =>
  row.children.filter(isElement).filter((c) => /^t[hd]$/.test(c.tag));

function tableMarkdown(table: Element, base: string): string {
  const rows = findAll(table, (element) => element.tag === 'tr');
  const cell = (c: Element): string => inlineMarkdown(c.children, base).replace(/[\\|]/g, '\\$&');
  const first = rows.at(0);
  if (first && cells(first).every((c) => c.tag === 'th')) {
    const line = (row: Element): string => `| ${cells(row).map(cell).join(' | ')} |`;
    const rule = `|${cells(first)
      .map(() => ' --- |')
      .join('')}`;
    return [line(first), rule, ...rows.slice(1).map(line)].join('\n');
  }
  // A table without a header row reads as a list: "- key: what it does".
  return rows
    .map((row) => {
      const [key, ...rest] = cells(row).map((c) => inlineMarkdown(c.children, base));
      return `- ${[key, rest.join(' · ')].filter(Boolean).join(': ')}`;
    })
    .join('\n');
}

const INLINE_TAGS = new Set([
  'a',
  'b',
  'br',
  'code',
  'em',
  'i',
  'kbd',
  'span',
  'strong',
  'small',
  'sub',
  'sup',
]);

/** The Markdown blocks of an element's children. `headingShift` moves <h2> to ### and so on. */
export function blockMarkdown(element: Element, base = SITE, headingShift = 0): string[] {
  const blocks: string[] = [];
  let run: Node[] = [];
  const flush = (): void => {
    const text = inlineMarkdown(run, base);
    if (text) blocks.push(text);
    run = [];
  };
  for (const child of element.children) {
    if (!isElement(child) || INLINE_TAGS.has(child.tag)) {
      run.push(child);
      continue;
    }
    flush();
    const heading = /^h([1-6])$/.exec(child.tag);
    if (heading) {
      const level = Math.min(6, Number(heading[1]) + headingShift);
      blocks.push(`${'#'.repeat(level)} ${inlineMarkdown(child.children, base)}`);
    } else if (child.tag === 'p') {
      const text = inlineMarkdown(child.children, base);
      if (text) blocks.push(text);
    } else if (child.tag === 'ul' || child.tag === 'ol') {
      const items = child.children.filter(isElement).filter((item) => item.tag === 'li');
      blocks.push(
        items
          .map(
            (item, i) => `${child.tag === 'ol' ? `${i + 1}.` : '-'} ${inlineMarkdown(item.children, base)}`,
          )
          .join('\n'),
      );
    } else if (child.tag === 'table') {
      blocks.push(tableMarkdown(child, base));
    } else if (!['nav', 'script', 'style', 'template'].includes(child.tag)) {
      blocks.push(...blockMarkdown(child, base, headingShift));
    }
  }
  flush();
  return blocks;
}

/** An HTML fragment as Markdown, its links made absolute. */
export function htmlToMarkdown(html: string, base = SITE, headingShift = 0): string {
  return blockMarkdown(parseHtml(html), base, headingShift).join('\n\n');
}

// ---------------------------------------------------------------------------
// What the files say, and where it comes from.

export interface Disc {
  id: string;
  title: string;
  tagline: string;
}

export interface BasicExample {
  file: string;
  title: string;
  description: string;
}

export interface Release {
  version: string;
  date: string;
  /** The release's notes, in Markdown. */
  notes: string;
}

export interface LlmsSources {
  /** index.html, its texts in English. */
  html: string;
  version: string;
  discs: readonly Disc[];
  basicExamples: readonly BasicExample[];
  changelog: string;
}

/** One section of the help: its anchor, its title and its Markdown. */
export interface HelpSection {
  id: string;
  title: string;
  summary: string;
  markdown: string;
}

function helpPage(html: string): Element {
  const help = findFirst(parseHtml(html), byId('view-help'));
  if (!help) throw new Error('No #view-help in the page');
  return help;
}

/** The key facts at the top of the help, as plain text. */
export function keyFacts(html: string): string {
  const facts = findFirst(helpPage(html), (element) => element.attributes['data-i18n'] === 'help.facts');
  if (!facts) throw new Error('No key facts (data-i18n="help.facts") in the help');
  return textOf(facts);
}

const firstSentence = (text: string): string => /^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;

/** One line saying what a help section holds: its questions, its first sentence, or its first column. */
function sectionSummary(section: Element): string {
  const questions = findAll(section, (e) => e.tag === 'h3')
    .map(textOf)
    .filter((q) => q.endsWith('?'));
  if (questions.length > 0) return questions.join(' ');
  const paragraph = findFirst(section, (e) => e.tag === 'p');
  if (paragraph) return firstSentence(textOf(paragraph));
  // A list of items that each start with a name in bold: the names.
  const items = findAll(section, (e) => e.tag === 'li')
    .map((li) => li.children.find((child) => isElement(child) || child.trim() !== ''))
    .filter((first): first is Element => first !== undefined && isElement(first) && first.tag === 'b')
    .map(textOf);
  if (items.length > 0) return `${items.join('; ')}.`;
  const keys = findAll(section, (e) => e.tag === 'tr').map((row) => textOf(cells(row).at(0) ?? row));
  return `${keys.join(', ')}.`;
}

/** The sections of the help, in the page's order. */
export function helpSections(html: string): HelpSection[] {
  return findAll(
    helpPage(html),
    (e) => e.tag === 'section' && (e.attributes.id ?? '').startsWith('help-'),
  ).map((section) => {
    const heading = findFirst(section, (e) => e.tag === 'h2');
    const id = section.attributes.id ?? '';
    return {
      id,
      title: heading ? textOf(heading) : id,
      summary: sectionSummary(section),
      markdown: blockMarkdown(section).join('\n\n'),
    };
  });
}

/** The text of the page element marked data-i18n="key", as Markdown. */
function markedMarkdown(html: string, key: string): string {
  const element = findFirst(parseHtml(html), (e) => e.attributes['data-i18n'] === key);
  if (!element) throw new Error(`No data-i18n="${key}" in the page`);
  return inlineMarkdown(element.children);
}

/** The latest released version of a Keep a Changelog file, with its notes. */
export function latestRelease(changelog: string): Release | undefined {
  const heading = /^## \[(\d[^\]]*)\] - (\d{4}-\d\d-\d\d)\s*$/m.exec(changelog);
  if (!heading) return undefined;
  const rest = changelog.slice(heading.index + heading[0].length);
  const end = rest.search(/^## |^\[[^\]]+\]: /m);
  return { version: heading[1], date: heading[2], notes: (end < 0 ? rest : rest.slice(0, end)).trim() };
}

const FEATURE_KEYS = Object.keys(en).filter((key) =>
  key.startsWith('schema.feature.'),
) as (keyof typeof en)[];
const OTHER_LANGUAGES = (Object.keys(LANGUAGES) as Language[]).filter(
  (code): code is Exclude<Language, 'en'> => code !== 'en',
);

const link = (name: string, url: string, note?: string): string =>
  `- [${name}](${url})${note ? `: ${note}` : ''}`;
const gameLink = (id: string): string => `${SITE}?disk=${encodeURIComponent(id)}#emulator`;

function header(sources: LlmsSources): string[] {
  const release = latestRelease(sources.changelog);
  const released = release?.version === sources.version ? `, released on ${release.date}` : '';
  return [
    '# Ink6128',
    `> ${keyFacts(sources.html)}`,
    `Version ${sources.version}${released}. Site: ${SITE}. Source code: ${REPOSITORY} (MIT licence). ` +
      `The site speaks English, French, Spanish, German, Italian and Portuguese.`,
  ];
}

function discLinks(sources: LlmsSources): string[] {
  return sources.discs.map((disc) => link(disc.title, gameLink(disc.id), disc.tagline));
}

function exampleLinks(sources: LlmsSources): string[] {
  return sources.basicExamples.map((example) =>
    link(example.title, `${SITE}basic/${example.file}`, example.description),
  );
}

/** /llms.txt: what Ink6128 is, and where to read more. */
export function llmsTxt(sources: LlmsSources): string {
  const help = helpSections(sources.html);
  const sections = [
    ...header(sources),
    '## Emulator',
    [
      link('Ink6128', SITE, 'the emulator; it boots into Locomotive BASIC 1.1, ready to type'),
      link('Disks', `${SITE}#disks`, 'the games that come with Ink6128, started with a click'),
      link(
        'BASIC editor',
        `${SITE}#editor`,
        'write a BASIC program in the browser, put it on a disc and run it',
      ),
      link('Help', `${SITE}#help`, 'how to use the emulator, with the questions people ask'),
    ].join('\n'),
    '## Documentation',
    [
      link(
        'Full text',
        `${SITE}llms-full.txt`,
        'the whole English help, the discs and the features in one file',
      ),
      ...help.map((section) => link(`Help: ${section.title}`, `${SITE}#${section.id}`, section.summary)),
    ].join('\n'),
    '## Discs',
    discLinks(sources).join('\n'),
  ];
  if (sources.basicExamples.length > 0) sections.push('## BASIC examples', exampleLinks(sources).join('\n'));
  sections.push(
    '## Languages',
    [
      link('English', languageAddress('en'), en['page.title']),
      ...OTHER_LANGUAGES.map((code) =>
        link(LANGUAGES[code], languageAddress(code), TRANSLATIONS[code]['page.title'] ?? ''),
      ),
    ].join('\n'),
    '## Source',
    [
      link('Source code', REPOSITORY, 'TypeScript, on GitHub'),
      link('Changelog', SOURCE_FILE('CHANGELOG.md'), 'what changed in each version'),
      link('Architecture', SOURCE_FILE('docs/ARCHITECTURE.md'), 'how the emulator is built'),
      link('Making a disc', SOURCE_FILE('disks/README.md'), 'how the games of the Disks screen are made'),
      link('Licence', SOURCE_FILE('LICENSE'), 'MIT'),
    ].join('\n'),
  );
  return `${sections.join('\n\n')}\n`;
}

/** /llms-full.txt: the same summary, then everything the help says, the discs, the features and the licence. */
export function llmsFullTxt(sources: LlmsSources): string {
  const release = latestRelease(sources.changelog);
  const sections = [
    ...header(sources),
    '## Features',
    FEATURE_KEYS.map((key) => `- ${en[key]}`).join('\n'),
    ...helpSections(sources.html).map((section) => section.markdown),
    '## Discs on the Disks screen',
    `Original games that come with Ink6128. Each link starts the game.\n\n${discLinks(sources).join('\n')}`,
  ];
  if (sources.basicExamples.length > 0) sections.push('## BASIC examples', exampleLinks(sources).join('\n'));
  if (release) {
    sections.push(
      `## What's new in version ${release.version} (${release.date})`,
      release.notes,
      `Every version: ${SOURCE_FILE('CHANGELOG.md')}`,
    );
  }
  sections.push(
    '## Licence',
    `Ink6128 is free software under the MIT licence: ${SOURCE_FILE('LICENSE')}. ${markedMarkdown(sources.html, 'footer.legal')}`,
  );
  return `${sections.join('\n\n')}\n`;
}

// ---------------------------------------------------------------------------
// Checking the links.

/** The targets of the Markdown links of a file. */
export function markdownLinks(markdown: string): string[] {
  return [...markdown.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1]);
}

/**
 * The files of the built site a link needs: the page for an address of the
 * site (index.html of its folder), and the disc a ?disk= link starts. None for
 * a link elsewhere.
 */
export function siteFiles(url: string): string[] {
  if (!url.startsWith(SITE)) return [];
  const address = new URL(url);
  const path = decodeURIComponent(address.pathname).replace(/^\//, '');
  const files = [path === '' || path.endsWith('/') ? `${path}index.html` : path];
  const disk = address.searchParams.get('disk');
  if (disk !== null) files.push(`disks/${disk}.dsk`);
  return files;
}

/** The links of `markdown` to the site whose files `exists` does not find. */
export function brokenLinks(markdown: string, exists: (file: string) => boolean): string[] {
  return markdownLinks(markdown).filter((url) => !siteFiles(url).every(exists));
}

// ---------------------------------------------------------------------------
// Reading the sources, and the Vite plugin.

/** The discs of disks/, as the Disks screen lists them. */
export function readDiscs(root: string): Disc[] {
  const dir = join(root, 'disks');
  return readdirSync(dir)
    .filter((id) => existsSync(join(dir, id, 'disk.json')))
    .sort()
    .map((id) => {
      const { title, tagline } = JSON.parse(readFileSync(join(dir, id, 'disk.json'), 'utf8')) as Disc;
      return { id, title, tagline };
    });
}

/** The entries of a basic/index.json that name a file and a title; the others are skipped. */
export function parseBasicExamples(index: unknown): BasicExample[] {
  const list: unknown =
    typeof index === 'object' && index !== null && 'examples' in index ? index.examples : index;
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) return [];
    const fields = entry as Record<string, unknown>;
    const file = fields.file ?? fields.name;
    const { title, description } = fields;
    if (typeof file !== 'string' || typeof title !== 'string') return [];
    return [{ file, title, description: typeof description === 'string' ? description : '' }];
  });
}

/** Everything the two files are made from. The BASIC examples are read from `published`/basic/index.json. */
export function readSources(root: string, published = join(root, 'public')): LlmsSources {
  const index = join(published, 'basic', 'index.json');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
  return {
    html: readFileSync(join(root, 'index.html'), 'utf8'),
    version: pkg.version,
    discs: readDiscs(root),
    basicExamples: existsSync(index) ? parseBasicExamples(JSON.parse(readFileSync(index, 'utf8'))) : [],
    changelog: readFileSync(join(root, 'CHANGELOG.md'), 'utf8'),
  };
}

export const LLMS_FILES = {
  'llms.txt': llmsTxt,
  'llms-full.txt': llmsFullTxt,
} as const;

/** Writes llms.txt and llms-full.txt next to the built page, checking their links, and serves them in development. */
export function llmsFiles(): Plugin {
  let root = '.';
  let outDir = 'dist';
  return {
    name: 'ink6128-llms-txt',
    configResolved(config: ResolvedConfig) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    // Last, once the language pages are written: the links are checked against them.
    closeBundle: {
      order: 'post',
      handler() {
        const sources = readSources(root, outDir);
        const files = Object.entries(LLMS_FILES).map(([name, make]) => [name, make(sources)] as const);
        for (const [name, markdown] of files) writeFileSync(join(outDir, name), markdown);
        for (const [name, markdown] of files) {
          const broken = brokenLinks(markdown, (file) => existsSync(join(outDir, file)));
          if (broken.length > 0)
            throw new Error(`${name} links to files the build does not have: ${broken.join(', ')}`);
        }
      },
    },
    configureServer(server: ViteDevServer) {
      server.middlewares.use((request, response, next) => {
        const name = Object.keys(LLMS_FILES).find((file) => request.url?.split('?')[0] === `/${file}`);
        if (name === undefined) {
          next();
          return;
        }
        response.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        response.end(LLMS_FILES[name as keyof typeof LLMS_FILES](readSources(root)));
      });
    },
  };
}
