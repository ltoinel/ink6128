import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  llmsFiles,
  absoluteUrl,
  brokenLinks,
  helpSections,
  htmlToMarkdown,
  keyFacts,
  latestRelease,
  llmsFullTxt,
  llmsTxt,
  markdownLinks,
  parseBasicExamples,
  readSources,
  REPOSITORY,
  siteFiles,
  type LlmsSources,
} from '../scripts/llms';
import { decodeEntities, parseHtml, textOf } from '../scripts/html-tree';
import { translatePage } from '../scripts/language-pages';
import { LANGUAGES, TRANSLATIONS } from '../src/i18n/i18n';

// The examples of public/basic/ exist only once `npm run basic` has run (CI tests before it builds):
// the tests start without them, and one test adds some.
const sources = { ...readSources('.'), basicExamples: [] };
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

describe('the HTML reader of the build scripts', () => {
  it('decodes the entities of the page', () => {
    expect(decodeEntities('&amp;BB5A &lt;b&gt; &quot;x&quot; &#233;&#xE9; &nbsp;&unknown;')).toBe(
      '&BB5A <b> "x" éé  &unknown;',
    );
  });

  it('keeps scripts as text, closes void and self-closed tags, and survives a stray closing tag', () => {
    const root = parseHtml('<p>a<br>b<img src="x" /></span>c</p><script>if (a < b) {}</script><!-- note -->');
    const [p, script] = root.children;
    expect(textOf(p)).toBe('abc');
    expect(script).toEqual({ tag: 'script', attributes: {}, children: ['if (a < b) {}'] });
    expect(root.children).toHaveLength(2);
  });
});

describe('HTML to Markdown', () => {
  it('writes headings, paragraphs, lists and inline marks', () => {
    const markdown = htmlToMarkdown(
      `<section><h2>Discs &amp; tapes</h2>
         <p>Type <code>RUN"DISC</code> and <kbd>Enter</kbd>, <b>bold </b>and <i>italic</i>.</p>
         <ul><li><b>Insert</b>: a disc</li><li>two</li></ul>
         <ol><li>first</li><li>second</li></ol>
         loose text
       </section>`,
    );
    expect(markdown).toBe(
      [
        '## Discs & tapes',
        'Type `RUN"DISC` and `Enter`, **bold** and *italic*.',
        '- **Insert**: a disc\n- two',
        '1. first\n2. second',
        'loose text',
      ].join('\n\n'),
    );
  });

  it('makes links absolute and leaves the table of contents out', () => {
    const markdown = htmlToMarkdown(
      '<nav><a href="#x">toc</a></nav><p><a href="#editor">editor</a> <a href="disks/a.dsk">disc</a> ' +
        '<a href="mailto:contact@ink6128.com">mail</a> <a href="https://example.org/">site</a> <a>none</a></p>',
    );
    expect(markdown).toBe(
      '[editor](https://ink6128.com/#editor) [disc](https://ink6128.com/disks/a.dsk) ' +
        '[mail](mailto:contact@ink6128.com) [site](https://example.org/) none',
    );
    expect(absoluteUrl('fr/', 'https://ink6128.com/')).toBe('https://ink6128.com/fr/');
  });

  it('writes a table with a header row as a Markdown table, one without as a list', () => {
    expect(
      htmlToMarkdown(
        '<table><thead><tr><th>Key</th><th>CPC</th></tr></thead><tr><td>a|b</td><td>x</td></tr></table>',
      ),
    ).toBe('| Key | CPC |\n| --- | --- |\n| a\\|b | x |');
    expect(htmlToMarkdown('<table><tr><td><kbd>F2</kbd></td><td>Save</td><td>state</td></tr></table>')).toBe(
      '- `F2`: Save · state',
    );
  });

  it('escapes what Markdown would read as marks, and fences code holding a backtick', () => {
    expect(htmlToMarkdown('<p>a *b* [c] &lt;d&gt; <code>x`y</code></p>')).toBe(
      'a \\*b\\* \\[c\\] \\<d> ``x`y``',
    );
  });

  it('shifts headings when asked', () => {
    expect(htmlToMarkdown('<h2>a</h2><h3>b</h3>', undefined, 1)).toBe('### a\n\n#### b');
  });
});

describe('the sources of llms.txt', () => {
  it('reads the key facts at the top of the help, with everything an engine should quote', () => {
    const facts = keyFacts(sources.html);
    for (const fact of [
      'CPC 6128',
      'BASIC 1.1',
      '.dsk',
      '.cdt',
      '.tzx',
      'CRTC',
      '0 to 4',
      'offline',
      'PWA',
      'free',
      'MIT',
    ])
      expect(facts).toContain(fact);
  });

  it('has the key facts in every language, with the formats, the PWA and the licence', () => {
    for (const translation of Object.values(TRANSLATIONS)) {
      for (const fact of ['6128', '1.1', '.dsk', '.cdt', '.tzx', 'CRTC', '0', '4', 'PWA', 'MIT'])
        expect(translation['help.facts']).toContain(fact);
    }
  });

  it('reads every section of the help, with a one-line summary', () => {
    const sections = helpSections(sources.html);
    const ids = [...sources.html.matchAll(/<section id="(help-[\w-]+)"/g)].map((m) => m[1]);
    expect(sections.map((s) => s.id)).toEqual(ids);
    for (const section of sections) {
      expect(section.summary, section.id).toMatch(/^[^\n]{10,320}$/);
      expect(section.markdown, section.id).toMatch(new RegExp(`^## ${section.title.replace(/[&()]/g, '.')}`));
    }
    const faq = sections.find((s) => s.id === 'help-faq');
    expect(faq?.summary).toMatch(/^Is Ink6128 free\? .*\?$/);
  });

  it('reads the latest release of the changelog', () => {
    const release = latestRelease(
      '# Changelog\n\n## [Unreleased]\n\n## [2.0.0] - 2027-01-02\n\n### Added\n\n- x\n\n## [1.0.0] - 2026-01-01\n',
    );
    expect(release).toEqual({ version: '2.0.0', date: '2027-01-02', notes: '### Added\n\n- x' });
    expect(latestRelease('## [1.0.0] - 2026-01-01\n\n- y\n\n[1.0.0]: https://example.org')?.notes).toBe(
      '- y',
    );
    expect(latestRelease('# Nothing released')).toBeUndefined();
  });

  it('reads the BASIC examples of an index, skipping what is not one', () => {
    const entries = [
      { file: 'ball.bas', title: 'Bouncing ball', description: 'Animation', lines: 20 },
      { name: 'stars.bas', title: 'Star field' },
      { title: 'no file' },
      'junk',
      null,
    ];
    const expected = [
      { file: 'ball.bas', title: 'Bouncing ball', description: 'Animation' },
      { file: 'stars.bas', title: 'Star field', description: '' },
    ];
    expect(parseBasicExamples(entries)).toEqual(expected);
    expect(parseBasicExamples({ examples: entries })).toEqual(expected);
    expect(parseBasicExamples('nothing')).toEqual([]);
  });
});

describe('llms.txt', () => {
  const text = llmsTxt(sources);
  const lines = text.split('\n');

  it('follows the llms.txt format: an H1, a blockquote, then sections of links', () => {
    expect(lines[0]).toBe('# Ink6128');
    expect(lines[1]).toBe('');
    expect(lines[2]).toMatch(/^> Ink6128 is a free Amstrad CPC 6128 emulator/);
    expect(lines.filter((line) => line.startsWith('# '))).toHaveLength(1);
    const sections = lines.filter((line) => line.startsWith('## '));
    expect(sections).toEqual(['## Emulator', '## Documentation', '## Discs', '## Languages', '## Source']);
    // After the first section, every line is a heading, a blank line or a link with its description.
    for (const line of lines.slice(lines.indexOf('## Emulator'))) {
      if (line === '' || line.startsWith('## ')) continue;
      expect(line).toMatch(/^- \[[^\]]+\]\((https:\/\/|mailto:)[^)\s]+\): \S.*$/);
    }
  });

  it('links the emulator, the help, the full text, every disc, every language and the source', () => {
    const links = markdownLinks(text);
    for (const url of [
      'https://ink6128.com/',
      'https://ink6128.com/#help',
      'https://ink6128.com/llms-full.txt',
      `${REPOSITORY}/blob/main/CHANGELOG.md`,
      REPOSITORY,
    ])
      expect(links).toContain(url);
    for (const code of Object.keys(LANGUAGES).filter((c) => c !== 'en'))
      expect(links).toContain(`https://ink6128.com/${code}/`);
    for (const disc of sources.discs) {
      expect(links).toContain(`https://ink6128.com/?disk=${disc.id}#emulator`);
      expect(text).toContain(`: ${disc.tagline}`);
    }
    expect(text).toContain(`Version ${pkg.version}`);
  });

  it('lists the BASIC examples when there are some', () => {
    const withExamples: LlmsSources = {
      ...sources,
      basicExamples: [{ file: 'ball.bas', title: 'Bouncing ball', description: 'A ball bounces' }],
    };
    expect(llmsTxt(withExamples)).toContain(
      '## BASIC examples\n\n- [Bouncing ball](https://ink6128.com/basic/ball.bas): A ball bounces',
    );
    expect(llmsFullTxt(withExamples)).toContain('- [Bouncing ball](https://ink6128.com/basic/ball.bas)');
  });

  it('gives the release date only when the changelog has the version released', () => {
    expect(llmsTxt({ ...sources, version: '99.0.0' })).toContain('Version 99.0.0. Site:');
  });
});

describe('llms-full.txt', () => {
  const text = llmsFullTxt(sources);

  it('holds the whole English help, the features, the discs, the changes, the licence and the version', () => {
    expect(text.startsWith('# Ink6128\n\n> ')).toBe(true);
    for (const section of helpSections(sources.html)) expect(text).toContain(section.markdown);
    for (const heading of [
      '## Features',
      '## Discs on the Disks screen',
      '## Licence',
      "## What's new in version",
    ])
      expect(text).toContain(heading);
    for (const title of [
      'Getting started',
      'Keyboard',
      'Discs',
      'Cassettes',
      'BASIC editor',
      'Debugger',
      'Frequently asked questions',
    ])
      expect(text).toContain(`## ${title}\n`);
    expect(text).toContain('### Emulator shortcuts');
    expect(text).toContain('### Is Ink6128 free?');
    for (const disc of sources.discs) expect(text).toContain(`[${disc.title}](`);
    expect(text).toContain('MIT licence');
    expect(text).toContain(`Version ${pkg.version}`);
    expect(text).not.toMatch(/<\/?(p|b|code|kbd|td|h\d)>/);
  });

  it('is written without em dashes, as the rest of the site', () => {
    expect(text.includes('—')).toBe(false);
    expect(llmsTxt(sources).includes('—')).toBe(false);
  });
});

describe('the links of llms.txt and llms-full.txt', () => {
  it('maps an address of the site to the files it needs', () => {
    expect(siteFiles('https://ink6128.com/')).toEqual(['index.html']);
    expect(siteFiles('https://ink6128.com/fr/')).toEqual(['fr/index.html']);
    expect(siteFiles('https://ink6128.com/#help-keyboard')).toEqual(['index.html']);
    expect(siteFiles('https://ink6128.com/llms-full.txt')).toEqual(['llms-full.txt']);
    expect(siteFiles('https://ink6128.com/?disk=aurora#emulator')).toEqual([
      'index.html',
      'disks/aurora.dsk',
    ]);
    expect(siteFiles(REPOSITORY)).toEqual([]);
  });

  it('finds the links to files a build would not have', () => {
    const built = new Set([
      'index.html',
      'llms-full.txt',
      ...Object.keys(LANGUAGES).map((code) => `${code}/index.html`),
      ...sources.discs.map((disc) => `disks/${disc.id}.dsk`),
    ]);
    const exists = (file: string): boolean => built.has(file);
    expect(brokenLinks(llmsTxt(sources), exists)).toEqual([]);
    expect(brokenLinks(llmsFullTxt(sources), exists)).toEqual([]);
    built.delete(`disks/${sources.discs[0].id}.dsk`);
    expect(brokenLinks(llmsTxt(sources), exists)).toEqual([
      `https://ink6128.com/?disk=${sources.discs[0].id}#emulator`,
    ]);
  });

  it('links outside the site only to the repository, CPCWiki and the contact address', () => {
    const outside = [...markdownLinks(llmsTxt(sources)), ...markdownLinks(llmsFullTxt(sources))].filter(
      (url) => !url.startsWith('https://ink6128.com/'),
    );
    for (const url of outside)
      expect(url).toMatch(
        /^(https:\/\/github\.com\/ltoinel\/ink6128|https:\/\/www\.cpcwiki\.eu\/|mailto:contact@ink6128\.com)/,
      );
  });

  it('are written by the build next to the pages and discs they point to, and stop a build that lacks one', () => {
    // The build plugin itself, on a folder laid out as the build leaves dist/: no dist/ needed, none stale.
    const outDir = mkdtempSync(join(tmpdir(), 'llms-'));
    try {
      const html = readFileSync('index.html', 'utf8');
      writeFileSync(join(outDir, 'index.html'), html);
      for (const code of Object.keys(TRANSLATIONS)) {
        mkdirSync(join(outDir, code));
        writeFileSync(join(outDir, code, 'index.html'), translatePage(html, code as 'fr'));
      }
      mkdirSync(join(outDir, 'disks'));
      for (const disc of sources.discs) writeFileSync(join(outDir, 'disks', `${disc.id}.dsk`), '');
      const plugin = llmsFiles();
      (plugin.configResolved as (config: unknown) => void)({ root: '.', build: { outDir } });
      const closeBundle = (plugin.closeBundle as { handler: () => void }).handler;
      closeBundle();
      for (const name of ['llms.txt', 'llms-full.txt']) {
        const markdown = readFileSync(join(outDir, name), 'utf8');
        expect(markdown, name).toContain('https://ink6128.com/');
        expect(
          brokenLinks(markdown, (file) => existsSync(join(outDir, file))),
          name,
        ).toEqual([]);
      }
      rmSync(join(outDir, 'disks', `${sources.discs[0].id}.dsk`));
      expect(closeBundle).toThrow(/links to files the build does not have/);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});

describe('crawlers', () => {
  it('robots.txt welcomes every crawler, names the AI crawlers, and points to the sitemap and llms.txt', () => {
    const robots = readFileSync('public/robots.txt', 'utf8');
    expect(robots).toMatch(/^User-agent: \*\nAllow: \/$/m);
    for (const bot of [
      'GPTBot',
      'OAI-SearchBot',
      'ChatGPT-User',
      'ClaudeBot',
      'Claude-SearchBot',
      'Claude-User',
      'PerplexityBot',
      'Google-Extended',
      'Applebot-Extended',
      'CCBot',
    ])
      expect(robots).toMatch(new RegExp(`^User-agent: ${bot}$`, 'm'));
    expect(robots).not.toMatch(/Disallow/);
    expect(robots).toContain('Sitemap: https://ink6128.com/sitemap.xml');
    expect(robots).toContain('https://ink6128.com/llms.txt');
  });

  it('links llms.txt from the head of every language page', () => {
    const html = readFileSync('index.html', 'utf8');
    const link = '<link rel="alternate" type="text/markdown" href="/llms.txt"';
    expect(html).toContain(link);
    for (const code of Object.keys(TRANSLATIONS)) expect(translatePage(html, code as 'fr')).toContain(link);
  });

  it('the service worker neither precaches nor keeps llms.txt and llms-full.txt', () => {
    const worker = readFileSync('public/sw.js', 'utf8');
    const shell = /const SHELL = \[([\s\S]*?)\];/.exec(worker)?.[1] ?? '';
    expect(shell).not.toContain('llms');
    const pattern = /const NOT_CACHED = \/(.+)\/;/.exec(worker)?.[1] ?? '$^';
    const notCached = new RegExp(pattern);
    expect(notCached.test('/llms.txt')).toBe(true);
    expect(notCached.test('/llms-full.txt')).toBe(true);
    expect(notCached.test('/roms/cpc6128.rom')).toBe(false);
    expect(worker).toMatch(/NOT_CACHED\.test\(url\.pathname\)\)\s*return;/);
  });
});
