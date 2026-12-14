/**
 * Stamps the built service worker (dist/sw.js) with the id of the build and
 * the list of the page's bundled assets. Each deployment keeps its files in a
 * cache of its own and the new worker deletes the old ones (public/sw.js), so
 * the new worker must precache everything the new page needs (its hashed
 * scripts, styles and audio worklet), and its id must change whenever any
 * file it serves does: the page, an asset, a disc, a ROM, a BASIC example.
 */
import type { Plugin, ResolvedConfig } from 'vite';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

/** The lines of public/sw.js the build rewrites. */
const BUILD_LINE = /^const BUILD = '[^']*';$/m;
const ASSETS_LINE = /^const ASSETS = \[\];$/m;

/** The built files the worker never serves from its cache: itself, and the files for crawlers. */
const NOT_SERVED = /^(?:sw\.js|llms(?:-full)?\.txt)$/;

/** A built file: its path from the output folder (with /), and its content. */
export interface BuiltFile {
  path: string;
  content: Uint8Array | string;
}

/** The id of a build: the version, then a short hash of every file the worker serves (path and content). */
export function buildId(version: string, files: readonly BuiltFile[]): string {
  const hash = createHash('sha256');
  for (const file of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    if (NOT_SERVED.test(file.path)) continue;
    hash.update(`\n${file.path}\n`);
    hash.update(createHash('sha256').update(file.content).digest('hex'));
  }
  return `${version}-${hash.digest('hex').slice(0, 12)}`;
}

/** The worker's source with its BUILD set to `id` and its ASSETS to `assets`. Throws if a line is missing. */
export function stampServiceWorker(source: string, id: string, assets: readonly string[] = []): string {
  if (!BUILD_LINE.test(source)) throw new Error("sw.js: no `const BUILD = '…';` line to stamp");
  if (!ASSETS_LINE.test(source)) throw new Error('sw.js: no `const ASSETS = [];` line to stamp');
  return source
    .replace(BUILD_LINE, `const BUILD = '${id}';`)
    .replace(ASSETS_LINE, `const ASSETS = ${JSON.stringify([...assets].sort())};`);
}

/** Every file under `dir`, its path relative to `dir` with / as separator. */
export function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
}

export function serviceWorkerBuild(): Plugin {
  let outDir = 'dist';
  let root = '.';
  return {
    name: 'ink6128-service-worker',
    apply: 'build',
    configResolved(config: ResolvedConfig) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    // Last, once the language pages and the sitemap are written.
    closeBundle: {
      order: 'post',
      handler() {
        const worker = join(outDir, 'sw.js');
        const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
          version: string;
        };
        const files = listFiles(outDir).map((path) => ({ path, content: readFileSync(join(outDir, path)) }));
        const assets = listFiles(join(outDir, 'assets')).map((name) => `./assets/${name}`);
        writeFileSync(
          worker,
          stampServiceWorker(readFileSync(worker, 'utf8'), buildId(version, files), assets),
        );
      },
    },
  };
}
