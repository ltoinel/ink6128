/**
 * What every folder of disks/ holds. A disc is a folder disks/<id>/ with:
 *
 *   disk.json   its card on the Disks screen: title, tagline, label colour
 *   label.png   the picture on the disc's paper label (512 x 208)
 *   build.ts    exports build(), which returns the .dsk bytes
 *   README.md   what it is, how to play, how it is made
 *   src/        the sources: BASIC listings (.bas), Z80 assembly (.asm)
 *
 * and, when it needs them, assets/ (generators of graphics, music, data) and
 * tools/ (scripts for its author, such as a headless play-through).
 * scripts/build-disks.ts builds them all into public/disks/;
 * scripts/new-disk.ts creates a new one.
 */

export const MANIFEST_FILE = 'disk.json';
export const LABEL_FILE = 'label.png';
export const BUILD_FILE = 'build.ts';
export const README_FILE = 'README.md';
export const SOURCE_DIR = 'src';

/** Folders of disks/ that are not discs. */
export const SHARED_DIR = 'lib';

/** A disc's folder name, which is also its name in links (?disk=<id>). */
export const DISK_ID = /^[a-z][a-z0-9-]{0,31}$/;

/** disk.json */
export interface DiskManifest {
  title: string;
  /** One line under the disc. */
  tagline: string;
  /** The label's paper colour (CSS), around the picture. */
  labelColour: string;
}

/** What build.ts exports. */
export interface DiskBuild {
  /** The disc image (.dsk bytes). Its BASIC loader is what the page runs. */
  build(): Uint8Array;
}

/** A CSS colour as disk.json may give it: #rgb or #rrggbb. */
const COLOUR = /^#(?:[0-9a-f]{3}){1,2}$/i;

/** Checks a parsed disk.json; `where` names it in errors. */
export function parseManifest(json: unknown, where: string): DiskManifest {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    throw new Error(`${where}: expected an object with title, tagline and labelColour`);
  }
  const fields = json as Record<string, unknown>;
  const text = (name: keyof DiskManifest): string => {
    const value = fields[name];
    if (typeof value !== 'string' || value.trim() === '') throw new Error(`${where}: ${name} must be a text`);
    return value;
  };
  const manifest = { title: text('title'), tagline: text('tagline'), labelColour: text('labelColour') };
  if (!COLOUR.test(manifest.labelColour)) {
    throw new Error(`${where}: labelColour must be a colour such as #f7f6f2`);
  }
  const unknown = Object.keys(fields).filter((key) => !(key in manifest));
  if (unknown.length > 0) throw new Error(`${where}: unknown field ${unknown.join(', ')}`);
  return manifest;
}
