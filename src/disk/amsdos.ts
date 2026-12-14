/**
 * Writes and reads files on AMSDOS discs (the CP/M 2.2 file system of the CPC):
 * 1K blocks, a 64-entry directory in blocks 0-1, extents of 16K.
 */
import { detectFormat, type DiskImage, type Sector } from './dsk';

const BLOCK_SIZE = 1024;
const RECORD_SIZE = 128;
const SECTOR_SIZE = 512;
const SECTORS_PER_TRACK = 9;
const DIRECTORY_ENTRIES = 64;
const ENTRY_SIZE = 32;
const DIRECTORY_BLOCKS = 2;
const BLOCKS_PER_EXTENT = 16;
const RECORDS_PER_EXTENT = (BLOCKS_PER_EXTENT * BLOCK_SIZE) / RECORD_SIZE;
const DELETED = 0xe5;
/** End of an ASCII file. */
const EOF = 0x1a;
const HEADER_SIZE = 128;

/**
 * The two formats of AMSDOS's fixed disc parameter blocks. `blocks` is DSM + 1
 * (DATA: DSM 179, SYSTEM: DSM 170): AMSDOS uses no other block, whatever the
 * image's track count, so a block number always fits the one-byte pointers of a
 * directory entry (CP/M 2.2 switches to 16-bit pointers only when DSM > 255).
 */
const LAYOUT = {
  data: { firstSector: 0xc1, reservedTracks: 0, blocks: 180 },
  system: { firstSector: 0x41, reservedTracks: 2, blocks: 171 },
} as const;

/** File types of the AMSDOS header (bit 0 of the type byte marks a protected file). */
export const FILE_TYPE = { basic: 0, protectedBasic: 1, binary: 2 } as const;
/** Offsets in the 128-byte header (the AMSDOS manual's file header layout). */
const HEADER_TYPE = 18;
const HEADER_LOAD = 21;
const HEADER_LENGTH = 24;
const HEADER_EXEC = 26;
const HEADER_FILE_LENGTH = 64;
const HEADER_CHECKSUM = 67;

export interface AmsdosHeader {
  type: number;
  load: number;
  /** Entry point, for binary files run with RUN"name. */
  exec?: number;
}

function layout(disk: DiskImage): (typeof LAYOUT)[keyof typeof LAYOUT] {
  const format = detectFormat(disk);
  if (format === 'unknown') throw new Error('Not an AMSDOS disc (data or system format)');
  return LAYOUT[format];
}

/** Number of 1K blocks available for directory and files: the DPB's, or fewer on a shorter image. */
function blockCount(disk: DiskImage): number {
  const { reservedTracks, blocks } = layout(disk);
  const onImage = Math.floor(
    ((disk.trackCount - reservedTracks) * SECTORS_PER_TRACK * SECTOR_SIZE) / BLOCK_SIZE,
  );
  return Math.min(blocks, onImage);
}

function sectorOf(disk: DiskImage, logical: number): Sector {
  const { firstSector, reservedTracks } = layout(disk);
  const cylinder = reservedTracks + Math.floor(logical / SECTORS_PER_TRACK);
  const track = disk.tracks[0].at(cylinder);
  if (!track) throw new Error(`Track ${cylinder} missing`);
  const r = firstSector + (logical % SECTORS_PER_TRACK);
  const sector = track.sectors.find((s) => s.r === r);
  if (!sector) throw new Error(`Sector &${r.toString(16)} missing`);
  return sector;
}

/** Reads or writes 1K block n (two 512-byte sectors). */
function blockSectors(disk: DiskImage, block: number): [Sector, Sector] {
  if (block >= blockCount(disk)) throw new Error(`Corrupted directory: block ${block} is beyond the disc`);
  return [sectorOf(disk, block * 2), sectorOf(disk, block * 2 + 1)];
}

function directory(disk: DiskImage): Uint8Array {
  const bytes = new Uint8Array(DIRECTORY_ENTRIES * ENTRY_SIZE);
  for (let block = 0; block < DIRECTORY_BLOCKS; block++) {
    blockSectors(disk, block).forEach((sector, i) => {
      bytes.set(sector.data.subarray(0, SECTOR_SIZE), (block * 2 + i) * SECTOR_SIZE);
    });
  }
  return bytes;
}

function writeDirectory(disk: DiskImage, bytes: Uint8Array): void {
  for (let block = 0; block < DIRECTORY_BLOCKS; block++) {
    blockSectors(disk, block).forEach((sector, i) => {
      const start = (block * 2 + i) * SECTOR_SIZE;
      sector.data = bytes.slice(start, start + SECTOR_SIZE);
    });
  }
}

/** "game.bas" → the 11 upper-case characters of a directory entry. */
function directoryName(name: string): number[] {
  const [base = '', extension = ''] = name.toUpperCase().split('.');
  if (!/^[A-Z0-9_\-$#@!%&'(){}~^]{1,8}$/.test(base) || !/^[A-Z0-9_\-$]{0,3}$/.test(extension)) {
    throw new Error(`Invalid AMSDOS file name: ${name} (8 characters, a 3-character extension)`);
  }
  return Array.from(base.padEnd(8) + extension.padEnd(3), (c) => c.charCodeAt(0));
}

/**
 * A file name as a key: upper case, without the final dot of a name without
 * extension ("asc." gives "ASC"), as listFiles shows it.
 */
function nameKey(name: string): string {
  const upper = name.toUpperCase();
  return upper.endsWith('.') ? upper.slice(0, -1) : upper;
}

/**
 * The directory entries of a file, found by the name listFiles shows for their
 * raw bytes (bit 7 holds attributes), so any name the disc lists can be read,
 * even one AMSDOS's own SAVE refuses (`A+.BAS`, a space in the name).
 */
function entriesOf(dir: Uint8Array, name: string): number[] {
  const key = nameKey(name);
  const offsets: number[] = [];
  for (let offset = 0; offset < dir.length; offset += ENTRY_SIZE) {
    if (dir[offset] === DELETED) continue;
    const chars = Array.from(dir.subarray(offset + 1, offset + 12), (byte) =>
      String.fromCharCode(byte & 0x7f),
    );
    const base = chars.slice(0, 8).join('').trimEnd();
    const extension = chars.slice(8).join('').trimEnd();
    if (nameKey(extension ? `${base}.${extension}` : base) === key) offsets.push(offset);
  }
  return offsets;
}

function freeEntries(dir: Uint8Array): number[] {
  const offsets: number[] = [];
  for (let offset = 0; offset < dir.length; offset += ENTRY_SIZE) {
    if (dir[offset] === DELETED) offsets.push(offset);
  }
  return offsets;
}

function usedBlocks(dir: Uint8Array): Set<number> {
  const used = new Set<number>([0, 1]);
  for (let offset = 0; offset < dir.length; offset += ENTRY_SIZE) {
    if (dir[offset] === DELETED) continue;
    for (let i = 0; i < BLOCKS_PER_EXTENT; i++) {
      const block = dir[offset + 16 + i];
      if (block) used.add(block);
    }
  }
  return used;
}

/** The 128-byte header AMSDOS puts in front of BASIC and binary files. */
export function amsdosHeader(name: string, length: number, header: AmsdosHeader): Uint8Array {
  const bytes = new Uint8Array(HEADER_SIZE);
  bytes.set(directoryName(name), 1);
  bytes[HEADER_TYPE] = header.type;
  const word = (offset: number, value: number): void => {
    bytes[offset] = value & 0xff;
    bytes[offset + 1] = (value >> 8) & 0xff;
  };
  word(HEADER_LOAD, header.load);
  word(HEADER_LENGTH, length);
  word(HEADER_EXEC, header.exec ?? 0);
  word(HEADER_FILE_LENGTH, length);
  word(HEADER_CHECKSUM, headerChecksum(bytes));
  return bytes;
}

/** The sum of the header's first 67 bytes, which AMSDOS stores after them. */
function headerChecksum(bytes: Uint8Array): number {
  let checksum = 0;
  for (let i = 0; i < HEADER_CHECKSUM; i++) checksum += bytes[i];
  return checksum & 0xffff;
}

export interface FileContents {
  /** The AMSDOS header, absent from ASCII files (SAVE"NAME",A). */
  header?: AmsdosHeader;
  /** The data after the header, or the ASCII text up to its end-of-file mark. */
  data: Uint8Array;
}

/**
 * Splits a file read from the disc into its header and its data. As AMSDOS
 * does, a file has a header when the checksum of its first 128 bytes matches.
 */
export function fileContents(file: Uint8Array): FileContents {
  const word = (offset: number): number => file[offset] | (file[offset + 1] << 8);
  const hasHeader =
    file.length >= HEADER_SIZE &&
    file.subarray(0, HEADER_CHECKSUM).some((byte) => byte !== 0) &&
    word(HEADER_CHECKSUM) === headerChecksum(file);
  if (!hasHeader) {
    const end = file.indexOf(EOF);
    return { data: file.slice(0, end < 0 ? file.length : end) };
  }
  const length = word(HEADER_FILE_LENGTH) | (file[HEADER_FILE_LENGTH + 2] << 16);
  return {
    header: { type: file[HEADER_TYPE], load: word(HEADER_LOAD), exec: word(HEADER_EXEC) },
    data: file.slice(HEADER_SIZE, HEADER_SIZE + length),
  };
}

/**
 * Writes a file to an AMSDOS disc, replacing a file of the same name.
 * Without a header, the file is a plain ASCII file (as saved with SAVE"name",A).
 * A file that does not fit leaves the disc as it was, old copy included.
 */
export function writeFile(disk: DiskImage, name: string, data: Uint8Array, header?: AmsdosHeader): void {
  const entryName = directoryName(name);
  const contents = header ? concat(amsdosHeader(name, data.length, header), data) : asciiFile(data);
  const dir = directory(disk);
  // The old copy is dropped from this copy of the directory only, so its blocks
  // and entries count as free without touching the disc before the checks.
  for (const offset of entriesOf(dir, name)) dir[offset] = DELETED;
  const used = usedBlocks(dir);
  const free = Array.from({ length: blockCount(disk) }, (_, b) => b).filter((b) => !used.has(b));
  const blocksNeeded = Math.max(1, Math.ceil(contents.length / BLOCK_SIZE));
  if (blocksNeeded > free.length) throw new Error(`Disc full: ${name} needs ${blocksNeeded}K`);
  const entries = freeEntries(dir);
  if (Math.ceil(blocksNeeded / BLOCKS_PER_EXTENT) > entries.length) {
    throw new Error(`Directory full (${DIRECTORY_ENTRIES} entries)`);
  }
  const blocks = free.slice(0, blocksNeeded);
  blocks.forEach((block, i) => {
    const chunk = new Uint8Array(BLOCK_SIZE).fill(EOF);
    chunk.set(contents.subarray(i * BLOCK_SIZE, (i + 1) * BLOCK_SIZE));
    blockSectors(disk, block).forEach((sector, half) => {
      sector.data = chunk.slice(half * SECTOR_SIZE, (half + 1) * SECTOR_SIZE);
    });
  });
  writeExtents(dir, entries, entryName, blocks, Math.ceil(contents.length / RECORD_SIZE));
  writeDirectory(disk, dir);
}

/** Fills free directory entries (enough of them, as writeFile checks) with the file's extents. */
function writeExtents(
  dir: Uint8Array,
  free: number[],
  name: number[],
  blocks: number[],
  records: number,
): void {
  const extents = Math.ceil(blocks.length / BLOCKS_PER_EXTENT);
  for (let extent = 0; extent < extents; extent++) {
    const offset = free[extent];
    const entry = new Uint8Array(ENTRY_SIZE);
    entry.set(name, 1);
    entry[12] = extent;
    entry[15] = Math.min(RECORDS_PER_EXTENT, records - extent * RECORDS_PER_EXTENT);
    entry.set(blocks.slice(extent * BLOCKS_PER_EXTENT, (extent + 1) * BLOCKS_PER_EXTENT), 16);
    dir.set(entry, offset);
  }
}

/** Removes a file; does nothing if it does not exist. */
export function deleteFile(disk: DiskImage, name: string): void {
  const dir = directory(disk);
  for (const offset of entriesOf(dir, name)) dir[offset] = DELETED;
  writeDirectory(disk, dir);
}

/**
 * Reads a file back: its raw contents (header included), or undefined if absent.
 * Throws "Corrupted directory" when one of its entries points beyond the disc.
 */
export function readFile(disk: DiskImage, name: string): Uint8Array | undefined {
  const dir = directory(disk);
  const extents = entriesOf(dir, name).map((offset) => ({ extent: dir[offset + 12], offset }));
  if (extents.length === 0) return undefined;
  extents.sort((a, b) => a.extent - b.extent);
  const parts: Uint8Array[] = [];
  let records = 0;
  for (const { offset } of extents) {
    records += dir[offset + 15];
    for (let i = 0; i < BLOCKS_PER_EXTENT; i++) {
      const block = dir[offset + 16 + i];
      if (block) parts.push(...blockSectors(disk, block).map((s) => s.data));
    }
  }
  return concat(...parts).slice(0, records * RECORD_SIZE);
}

const LINE_NUMBER = /^\s*\d+/;
/** The step between the numbers given to a listing without line numbers. */
export const AUTO_NUMBER_STEP = 10;

/** A listing none of whose lines starts with a number is numbered 10, 20, 30… (see basicSource). */
export function isAutoNumbered(lines: readonly string[]): boolean {
  return !lines.some((line) => LINE_NUMBER.test(line));
}

/**
 * BASIC source as an ASCII file, with CR LF line endings. A listing without
 * any line number is numbered 10, 20, 30… so it can be typed like a script.
 */
export function basicSource(text: string): Uint8Array {
  let lines = text
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0);
  if (isAutoNumbered(lines)) {
    lines = lines.map((line, i) => `${(i + 1) * AUTO_NUMBER_STEP} ${line.trim()}`);
  }
  return Uint8Array.from(`${lines.join('\r\n')}\r\n`, (c) => c.charCodeAt(0) & 0xff);
}

function asciiFile(data: Uint8Array): Uint8Array {
  return concat(data, Uint8Array.of(EOF));
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((total, p) => total + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
