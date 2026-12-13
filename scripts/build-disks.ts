/**
 * Builds every disc of disks/ for the emulator page: its .dsk and its label
 * picture go to public/disks/, listed in public/disks/index.json. A disc
 * assembled from Z80 sources also gets <id>.sym.json, its labels for the debugger.
 *
 * Usage: npm run disks [-- --out public/disks] [--only <id>]
 *
 * --only builds that disc alone (the others are left as they are, its entry in
 * index.json is updated) and prints a failure as one line, "error: <message>", for the dev server
 * (scripts/disk-watch.ts), which runs it each time a disc's file changes.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  BUILD_FILE,
  DISK_ID,
  LABEL_FILE,
  MANIFEST_FILE,
  parseManifest,
  README_FILE,
  SHARED_DIR,
  SOURCE_DIR,
  type DiskBuild,
  type DiskManifest,
} from '../disks/lib/manifest';
import { pngSize } from '../disks/lib/png';
import { SYMBOLS_EXTENSION, symbolsFile } from '../src/cpc/symbols';
import { errorText } from '../src/ui/fetch';
import type { GameListing } from '../src/ui/game-list';
import { BUILD_ERROR_PREFIX } from './disk-watch';

export const DISKS = 'disks';

/** A disc folder, read and checked. */
export interface DiskFolder extends DiskManifest {
  /** The .dsk bytes. */
  disk(): Uint8Array;
  /** The .dsk bytes and, for a disc with assembled code, its labels file (label: address). */
  build(): { disk: Uint8Array; symbols?: Record<string, number> };
  /** label.png */
  label: Uint8Array;
}

/** The folders of disks/ that hold a disc: all but lib/ and hidden ones. */
export function diskIds(root = DISKS): string[] {
  return readdirSync(root)
    .filter(
      (name) => name !== SHARED_DIR && !name.startsWith('.') && statSync(join(root, name)).isDirectory(),
    )
    .sort();
}

/** Reads one disc's folder; throws, naming what is missing, when it does not follow the layout. */
export async function loadDisk(root: string, id: string): Promise<DiskFolder> {
  const dir = join(root, id);
  if (!DISK_ID.test(id)) throw new Error(`${dir}: a disc's folder name is lower case letters, digits and -`);
  const missing = [MANIFEST_FILE, LABEL_FILE, BUILD_FILE, README_FILE, SOURCE_DIR].filter(
    (name) => !existsSync(join(dir, name)),
  );
  if (missing.length > 0) {
    throw new Error(`${dir}: missing ${missing.join(', ')} (npm run new-disk makes a folder with them all)`);
  }
  const manifestPath = join(dir, MANIFEST_FILE);
  const manifest = parseManifest(JSON.parse(readFileSync(manifestPath, 'utf8')) as unknown, manifestPath);
  const label = new Uint8Array(readFileSync(join(dir, LABEL_FILE)));
  if (!pngSize(label)) throw new Error(`${join(dir, LABEL_FILE)} is not a PNG`);
  const module = (await import(pathToFileURL(join(dir, BUILD_FILE)).href)) as Partial<DiskBuild>;
  const { build, buildWithSymbols } = module;
  if (typeof build !== 'function') throw new Error(`${join(dir, BUILD_FILE)} exports no build()`);
  return {
    ...manifest,
    label,
    disk: () => build(),
    build: () => {
      if (typeof buildWithSymbols !== 'function') return { disk: build() };
      const built = buildWithSymbols();
      return { disk: built.disk, symbols: symbolsFile(built.symbols, built.labels) };
    },
  };
}

/** Every disc of disks/, by folder name. */
export async function loadDisks(root = DISKS): Promise<Map<string, DiskFolder>> {
  const disks = new Map<string, DiskFolder>();
  for (const id of diskIds(root)) disks.set(id, await loadDisk(root, id));
  return disks;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { out: { type: 'string', default: 'public/disks' }, only: { type: 'string' } },
  });
  const { only } = values;
  // Files are rewritten in place, so that a running dev server keeps serving the folder.
  mkdirSync(values.out, { recursive: true });
  const stale = new Set(readdirSync(values.out));
  const listing: GameListing[] = [];
  const disks = only === undefined ? await loadDisks() : new Map([[only, await loadDisk(DISKS, only)]]);
  for (const [id, disk] of disks) {
    const built = disk.build();
    writeFileSync(join(values.out, `${id}.dsk`), built.disk);
    writeFileSync(join(values.out, `${id}.png`), disk.label);
    stale.delete(`${id}.dsk`);
    stale.delete(`${id}.png`);
    const symbols = `${id}${SYMBOLS_EXTENSION}`;
    if (built.symbols) {
      writeFileSync(join(values.out, symbols), `${JSON.stringify(built.symbols, null, 1)}\n`);
      stale.delete(symbols);
    } else if (only !== undefined) rmSync(join(values.out, symbols), { force: true });
    listing.push({
      id,
      title: disk.title,
      tagline: disk.tagline,
      labelColour: disk.labelColour,
      disk: `${id}.dsk`,
      label: `${id}.png`,
      ...(built.symbols && { symbols }),
    });
    console.log(`${values.out}/${id}.dsk: ${disk.title}`);
  }
  const index = join(values.out, 'index.json');
  if (only !== undefined) {
    // One disc rebuilt: the other discs stay as they are, its entry in the list is updated
    // (a new disc made while the dev server runs joins the list).
    const others = existsSync(index)
      ? (JSON.parse(readFileSync(index, 'utf8')) as GameListing[]).filter((game) => game.id !== only)
      : [];
    listing.push(...others);
    listing.sort((a, b) => (a.id < b.id ? -1 : 1));
  }
  writeFileSync(index, `${JSON.stringify(listing, null, 2)}\n`);
  if (only !== undefined) return;
  stale.delete('index.json');
  for (const name of stale) rmSync(join(values.out, name), { force: true });
}

if (process.argv[1]?.endsWith('build-disks.ts')) {
  await main().catch((error: unknown) => {
    // For the dev server: the message alone, on one line (an assembler error names file and line).
    if (process.argv.includes('--only')) {
      console.error(`${BUILD_ERROR_PREFIX}${errorText(error)}`);
      process.exit(1);
    }
    throw error;
  });
}
