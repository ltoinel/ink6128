/**
 * Builds every disc of disks/ for the emulator page: its .dsk and its label
 * picture go to public/disks/, listed in public/disks/index.json.
 *
 * Usage: npm run disks [-- --out public/disks]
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
import type { GameListing } from '../src/ui/game-list';

export const DISKS = 'disks';

/** A disc folder, read and checked. */
export interface DiskFolder extends DiskManifest {
  /** The .dsk bytes. */
  disk(): Uint8Array;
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
  const { build } = module;
  if (typeof build !== 'function') throw new Error(`${join(dir, BUILD_FILE)} exports no build()`);
  return { ...manifest, label, disk: () => build() };
}

/** Every disc of disks/, by folder name. */
export async function loadDisks(root = DISKS): Promise<Map<string, DiskFolder>> {
  const disks = new Map<string, DiskFolder>();
  for (const id of diskIds(root)) disks.set(id, await loadDisk(root, id));
  return disks;
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { out: { type: 'string', default: 'public/disks' } } });
  // Files are rewritten in place, so that a running dev server keeps serving the folder.
  mkdirSync(values.out, { recursive: true });
  const stale = new Set(readdirSync(values.out));
  const listing: GameListing[] = [];
  for (const [id, disk] of await loadDisks()) {
    writeFileSync(join(values.out, `${id}.dsk`), disk.disk());
    writeFileSync(join(values.out, `${id}.png`), disk.label);
    stale.delete(`${id}.dsk`);
    stale.delete(`${id}.png`);
    listing.push({
      id,
      title: disk.title,
      tagline: disk.tagline,
      labelColour: disk.labelColour,
      disk: `${id}.dsk`,
      label: `${id}.png`,
    });
    console.log(`${values.out}/${id}.dsk: ${disk.title}`);
  }
  writeFileSync(join(values.out, 'index.json'), `${JSON.stringify(listing, null, 2)}\n`);
  stale.delete('index.json');
  for (const name of stale) rmSync(join(values.out, name), { force: true });
}

if (process.argv[1]?.endsWith('build-disks.ts')) await main();
