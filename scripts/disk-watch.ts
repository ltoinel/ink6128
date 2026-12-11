/**
 * Rebuilds a disc of disks/ while `npm run dev` runs: when a file of
 * disks/<id>/ is saved (but its build/ folder, which the build writes),
 * scripts/build-disks.ts --only <id> rebuilds that disc into public/disks/, and
 * the page hears of it through a custom HMR event (src/ui/disc-reload.ts): it
 * boots the disc again if it is the one running, or shows the build's error.
 * A change in disks/lib/ rebuilds every disc. Dev server only: nothing of it
 * is in `npm run build`.
 */
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin, ViteDevServer } from 'vite';
import { DISC_BUILT_EVENT, DISC_FAILED_EVENT, type DiscBuilt, type DiscFailed } from '../src/ui/disc-reload';

/** What build-disks.ts --only prints before the message of a failed build. */
export const BUILD_ERROR_PREFIX = 'error: ';
/** Folders and files of disks/ (see disks/lib/manifest.ts, not imported: a change to it would restart the server). */
const SHARED_DIR = 'lib';
const BUILD_FILE = 'build.ts';
/** What a disc's build writes inside its own folder, and must not start another build. */
const OUTPUT_DIR = 'build';
/** Editors write a few files for one save: they are built once, this long after the last. */
const SETTLE_MS = 150;

/** Every disc of a disks/ folder: the folders holding a build.ts. */
export function discIds(root: string): string[] {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, BUILD_FILE)))
    .map((entry) => entry.name)
    .sort();
}

/**
 * The discs a changed file asks to rebuild, from its path relative to disks/:
 * its own disc, all of them for disks/lib, none for the build's output,
 * files beside the discs, and editors' hidden or backup files.
 */
export function discsOfChange(path: string, all: () => string[]): string[] {
  const parts = path.split(/[\\/]/);
  // A file beside the discs (disks/README.md) or outside disks/.
  if (parts.length < 2 || parts[0] === '..') return [];
  const [folder, inside] = parts;
  const name = parts[parts.length - 1];
  if (name.startsWith('.') || name.endsWith('~') || folder.startsWith('.')) return [];
  if (folder === SHARED_DIR) return all();
  return inside === OUTPUT_DIR ? [] : [folder];
}

/**
 * Runs builds one at a time. A disc asked for again while it builds is built
 * once more afterwards, however many times it was asked: quick saves do not
 * pile up builds.
 */
export class BuildQueue {
  private readonly pending = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | undefined;

  constructor(
    private readonly build: (id: string) => Promise<void>,
    private readonly settleMs = SETTLE_MS,
  ) {}

  request(ids: readonly string[]): void {
    if (ids.length === 0) return;
    for (const id of ids) this.pending.add(id);
    if (this.running) return; // the running drain picks them up
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.running = this.drain();
    }, this.settleMs);
  }

  /** Resolves once nothing is waiting or building. */
  async idle(): Promise<void> {
    while (this.running ?? this.pending.size > 0) {
      await (this.running ?? new Promise((resolve) => setTimeout(resolve, this.settleMs)));
    }
  }

  private async drain(): Promise<void> {
    while (this.pending.size > 0) {
      const [id] = this.pending;
      this.pending.delete(id);
      await this.build(id).catch(() => undefined);
    }
    this.running = undefined;
  }
}

/** The error a failed build printed: its "error: " line, else the end of what it wrote. */
export function buildError(output: string): string {
  const lines = output.split('\n').map((line) => line.trim());
  const marked = lines.find((line) => line.startsWith(BUILD_ERROR_PREFIX));
  if (marked !== undefined) return marked.slice(BUILD_ERROR_PREFIX.length);
  return lines.filter(Boolean).slice(-3).join(' ') || 'The build failed';
}

/** Builds one disc in a fresh process, so that every source and generator is read again. */
function buildDisc(root: string, id: string): Promise<DiscBuilt | DiscFailed> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', join('scripts', 'build-disks.ts'), '--only', id],
      { cwd: root, stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let output = '';
    child.stderr.on('data', (chunk: Buffer) => {
      output += chunk.toString();
    });
    child.on('error', (error) => {
      resolve({ id, message: error.message });
    });
    child.on('close', (code) => {
      resolve(code === 0 ? { id } : { id, message: buildError(output) });
    });
  });
}

/** Watches disks/ on a dev server, rebuilds what changed and tells the page. */
export function watchDisks(server: ViteDevServer): void {
  const root = server.config.root;
  const disks = join(root, 'disks');
  const log = server.config.logger;
  const queue = new BuildQueue(async (id) => {
    const started = Date.now();
    const result = await buildDisc(root, id);
    if ('message' in result) {
      log.error(`disks/${id}: ${result.message}`, { timestamp: true });
      server.ws.send({ type: 'custom', event: DISC_FAILED_EVENT, data: result });
    } else {
      log.info(`disks/${id} rebuilt in ${Date.now() - started} ms`, { timestamp: true });
      server.ws.send({ type: 'custom', event: DISC_BUILT_EVENT, data: result });
    }
  });
  server.watcher.add(disks);
  server.watcher.on('all', (event, file) => {
    if (event !== 'add' && event !== 'change' && event !== 'unlink') return;
    queue.request(discsOfChange(relative(disks, file), () => discIds(disks)));
  });
}

/** The Vite plugin, for the dev server alone (apply: 'serve'). */
export function diskWatch(): Plugin {
  return { name: 'ink6128-disk-watch', apply: 'serve', configureServer: watchDisks };
}
