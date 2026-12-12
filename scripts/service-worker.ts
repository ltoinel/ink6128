/**
 * Gives the built service worker (dist/sw.js) the id of the build, so that
 * each deployment keeps its files in a cache of its own and the new worker
 * deletes the old ones (public/sw.js). The id changes whenever the page or
 * one of its bundled assets does: their names carry a hash of their content.
 */
import type { Plugin, ResolvedConfig } from 'vite';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** The line of public/sw.js the build rewrites. */
const PLACEHOLDER = /^const BUILD = '[^']*';$/m;

/** The id of a build: the version, then a short hash of the page and the asset names. */
export function buildId(version: string, page: string, assets: readonly string[]): string {
  const hash = createHash('sha256');
  hash.update(page);
  for (const name of [...assets].sort()) hash.update(`\n${name}`);
  return `${version}-${hash.digest('hex').slice(0, 12)}`;
}

/** The worker's source with its BUILD set to `id`. Throws if the line is missing. */
export function stampServiceWorker(source: string, id: string): string {
  if (!PLACEHOLDER.test(source)) throw new Error("sw.js: no `const BUILD = '…';` line to stamp");
  return source.replace(PLACEHOLDER, `const BUILD = '${id}';`);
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
    closeBundle() {
      const worker = join(outDir, 'sw.js');
      const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
      const assetsDir = join(outDir, 'assets');
      const assets = existsSync(assetsDir) ? readdirSync(assetsDir) : [];
      const id = buildId(version, readFileSync(join(outDir, 'index.html'), 'utf8'), assets);
      writeFileSync(worker, stampServiceWorker(readFileSync(worker, 'utf8'), id));
    },
  };
}
