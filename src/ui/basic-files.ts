import { readListing } from '../basic/listing';
import { basicSource, FILE_TYPE, fileContents, readFile, writeFile } from '../disk/amsdos';
import { listFiles, type DiskImage } from '../disk/dsk';

/** The name used when the editor's file name is left empty. */
export const DEFAULT_FILENAME = 'PROGRAM';
/** SAVE"NAME" gives a tokenised BASIC file this extension. */
const BASIC_EXTENSION = '.BAS';
/** Bit 0 of the header's file type marks a protected file. */
const PROTECTED = 0x01;

/**
 * The BASIC files of a disc the editor can open, in alphabetical order: files
 * whose AMSDOS header says BASIC, and ASCII files named .BAS or without an
 * extension (SAVE"NAME",A writes NAME without one). A file that cannot be read
 * (a corrupted directory entry) is left out rather than hiding the others.
 */
export function basicFiles(disk: DiskImage | undefined): string[] {
  if (!disk) return [];
  return listFiles(disk)
    .filter((name) => {
      let file: Uint8Array | undefined;
      try {
        file = readFile(disk, fileName(name));
      } catch {
        return false;
      }
      const { header } = fileContents(file ?? new Uint8Array());
      if (header) return (header.type & ~PROTECTED) === FILE_TYPE.basic;
      return name.endsWith(BASIC_EXTENSION) || !name.includes('.');
    })
    .sort();
}

/**
 * The disc file a name stands for, as AMSDOS completes it when saving:
 * "game" → "GAME.BAS", while "game." keeps a name without extension.
 */
export function discFileName(name: string): string {
  const upper = (name.trim() || DEFAULT_FILENAME).toUpperCase();
  return upper.includes('.') ? upper : `${upper}${BASIC_EXTENSION}`;
}

/** A name as the disc lists it ("ASC") in the form discFileName keeps as it is ("ASC."). */
export function fileName(listed: string): string {
  return listed.includes('.') ? listed : `${listed}.`;
}

/** A file name as the disc lists it: "ASC." → "ASC". */
export function listedName(file: string): string {
  return file.endsWith('.') ? file.slice(0, -1) : file;
}

/** The file holds something already: saving over it must be confirmed. */
export function hasFile(disk: DiskImage, name: string): boolean {
  return readFile(disk, discFileName(name)) !== undefined;
}

/** The listing of a BASIC file of the disc, tokenised or ASCII, as LIST shows it. */
export function openBasicFile(disk: DiskImage, name: string): string {
  const file = readFile(disk, discFileName(name));
  if (!file) throw new Error(`${listedName(discFileName(name))} is not on the disc`);
  return readListing(file);
}

/**
 * Writes the listing to the disc as an ASCII file (as SAVE"NAME",A does),
 * replacing a file of the same name: RUN"NAME loads it like a tokenised one.
 * Returns the file's name as the disc lists it.
 */
export function saveBasicFile(disk: DiskImage, name: string, listing: string): string {
  const file = discFileName(name);
  writeFile(disk, file, basicSource(listing));
  return listedName(file);
}

/** Where the listing in the editor comes from: a file of drive A, a listing kept in the browser or an example. */
export interface EditorSource {
  kind: 'disc' | 'browser' | 'example';
  name: string;
}

/** What the editor remembers between visits, beside the listing itself. */
export interface EditorState {
  /** Undefined for a new listing, linked to no file. */
  source: EditorSource | undefined;
  /** The listing was changed since it was opened or saved. */
  changed: boolean;
  /** The name of the file on the disc. */
  filename: string;
}

/** The editor's state saved by a previous visit; anything unreadable gives a new listing. */
export function readEditorState(saved: string | null): EditorState {
  const state: EditorState = { source: undefined, changed: false, filename: DEFAULT_FILENAME };
  let parsed: unknown;
  try {
    parsed = JSON.parse(saved ?? '{}');
  } catch {
    return state;
  }
  if (typeof parsed !== 'object' || parsed === null) return state;
  const { source, changed, filename } = parsed as Record<string, unknown>;
  if (typeof filename === 'string') state.filename = filename;
  state.changed = changed === true;
  if (typeof source === 'object' && source !== null) {
    const { kind, name } = source as Record<string, unknown>;
    if ((kind === 'disc' || kind === 'browser' || kind === 'example') && typeof name === 'string')
      state.source = { kind, name };
  }
  return state;
}

/** The .dsk file holding a program built by the editor: its name before the extension, in lower case (PROGRAM.BAS gives program.dsk). */
export function discImageName(file: string): string {
  return `${file.split('.')[0].toLowerCase()}.dsk`;
}
