/**
 * Reader for CPC disk images: the standard "MV - CPC" format and the
 * "EXTENDED CPC DSK" format, which also preserves copy protections
 * (non-standard sector sizes, deleted data marks, FDC error flags).
 */

/** A sector as found on the track, with its ID field and FDC status. */
export interface Sector {
  /** ID field: cylinder, head, record (sector number) and size code. */
  readonly c: number;
  readonly h: number;
  readonly r: number;
  readonly n: number;
  /**
   * FDC status registers 1 and 2 recorded when the disk was dumped. A write
   * clears the recorded errors and sets or clears the deleted data mark.
   */
  st1: number;
  st2: number;
  data: Uint8Array;
  /**
   * Weak (random) sectors: the different versions read from the original disk.
   * A protection reads the sector several times and expects the data to change.
   */
  copies?: Uint8Array[] | undefined;
}

export interface Track {
  readonly sectors: Sector[];
}

export interface DiskImage {
  /** tracks[side][track]; an unformatted track has no sectors. */
  readonly tracks: Track[][];
  readonly sides: number;
  /** Grows when the CPC formats a track beyond the end of the image. */
  trackCount: number; /** The write-protect tab: writes and formats fail with "not writable". */
  writeProtected?: boolean;
}

const DISK_INFO_SIZE = 0x100;
const TRACK_INFO_SIZE = 0x100;
const SECTOR_INFO_OFFSET = 0x18;
const SECTOR_INFO_SIZE = 8;
const STANDARD_SIGNATURE = 'MV - CPC';
const EXTENDED_SIGNATURE = 'EXTENDED CPC DSK';
const TRACK_SIGNATURE = 'Track-Info';
/** The EXTENDED track size table starts at &34 and fills the rest of the 256-byte header. */
const TRACK_SIZE_TABLE = 0x34;
export const MAX_TRACK_ENTRIES = DISK_INFO_SIZE - TRACK_SIZE_TABLE;
/** The 256-byte track header holds the IDs of at most 29 sectors (8 bytes each from &18). */
export const MAX_SECTORS_PER_TRACK = (TRACK_INFO_SIZE - SECTOR_INFO_OFFSET) / SECTOR_INFO_SIZE;
/** EXTENDED track sizes are one byte, in units of 256 bytes: at most &FF00 bytes. */
export const TRACK_SIZE_UNIT = 0x100;
export const MAX_TRACK_SIZE = 0xff * TRACK_SIZE_UNIT;

/** Size in bytes of a sector of size code n (128 << n), capped as on the µPD765. */
export function sectorSize(n: number): number {
  return 128 << Math.min(n, 8);
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

/** Parses a .DSK file. Throws if the data is not a CPC disk image, or a damaged one. */
export function parseDsk(bytes: Uint8Array): DiskImage {
  const extended = ascii(bytes, 0, EXTENDED_SIGNATURE.length) === EXTENDED_SIGNATURE;
  if (!extended && ascii(bytes, 0, STANDARD_SIGNATURE.length) !== STANDARD_SIGNATURE) {
    throw new Error('Not a CPC disk image (.DSK)');
  }
  if (bytes.length < DISK_INFO_SIZE) throw new Error('Truncated disk image header');
  const trackCount = bytes[0x30];
  const sides = bytes[0x31];
  if (sides < 1 || sides > 2) throw new Error(`Unsupported number of sides: ${sides}`);
  const entries = trackCount * sides;
  if (extended && entries > MAX_TRACK_ENTRIES)
    throw new Error(`Too many tracks in disk image: ${trackCount}`);
  const standardTrackSize = bytes[0x32] | (bytes[0x33] << 8);

  const tracks: Track[][] = Array.from({ length: sides }, () => []);
  let offset = DISK_INFO_SIZE;
  for (let index = 0; index < entries; index++) {
    const size = extended ? bytes[TRACK_SIZE_TABLE + index] * TRACK_SIZE_UNIT : standardTrackSize;
    const side = index % sides;
    if (size === 0) {
      tracks[side].push({ sectors: [] });
      continue;
    }
    // The last track may stop short of its declared size, as long as its
    // sectors' data is all there (parseTrack checks it).
    const last = index === entries - 1;
    if (offset + size > bytes.length && !last) throw new Error('Truncated disk image');
    tracks[side].push(parseTrack(bytes.subarray(offset, offset + size), extended));
    offset += size;
  }
  return { tracks, sides, trackCount };
}

function parseTrack(block: Uint8Array, extended: boolean): Track {
  if (block.length < TRACK_INFO_SIZE) throw new Error('Truncated disk image');
  if (ascii(block, 0, TRACK_SIGNATURE.length) !== TRACK_SIGNATURE) {
    throw new Error('Corrupted track header in disk image');
  }
  const count = block[0x15];
  if (count > MAX_SECTORS_PER_TRACK)
    throw new Error(`Too many sectors in a track of the disk image: ${count}`);
  const sectors: Sector[] = [];
  let dataOffset = TRACK_INFO_SIZE;
  for (let i = 0; i < count; i++) {
    const info = SECTOR_INFO_OFFSET + i * SECTOR_INFO_SIZE;
    const n = block[info + 3];
    // EXTENDED images give each sector's stored length; 0 means the sector
    // has no data stored (Caprice32 reads it so). Standard images store every
    // sector with the track's sector size.
    const length = extended ? block[info + 6] | (block[info + 7] << 8) : sectorSize(block[0x14]);
    if (dataOffset + length > block.length) throw new Error('Truncated sector data in disk image');
    const stored = block.slice(dataOffset, dataOffset + length);
    const copies = weakCopies(stored, n);
    sectors.push({
      c: block[info],
      h: block[info + 1],
      r: block[info + 2],
      n,
      st1: block[info + 4],
      st2: block[info + 5],
      data: copies?.[0] ?? stored,
      copies,
    });
    dataOffset += length;
  }
  return { sectors };
}

/**
 * Extended images store a weak sector as several copies one after the other:
 * the stored length is then a multiple of the declared size.
 */
function weakCopies(stored: Uint8Array, n: number): Uint8Array[] | undefined {
  const size = sectorSize(n);
  const count = stored.length / size;
  if (!Number.isInteger(count) || count < 2) return undefined;
  return Array.from({ length: count }, (_, i) => stored.slice(i * size, (i + 1) * size));
}

/** AMSDOS disk formats, with the number of their first sector. */
export type DiskFormat = 'system' | 'data' | 'unknown';

/** Bootable disks keep two tracks for CP/M and number their sectors &41-&49. */
const SYSTEM_FIRST_SECTOR = 0x41;
/** Data-only disks number their sectors &C1-&C9 and keep the directory on track 0. */
const DATA_FIRST_SECTOR = 0xc1;
const SYSTEM_RESERVED_TRACKS = 2;

export function detectFormat(disk: DiskImage): DiskFormat {
  const sectors = disk.tracks[0].at(0)?.sectors ?? [];
  const first = Math.min(...sectors.map((s) => s.r));
  if (first === SYSTEM_FIRST_SECTOR) return 'system';
  if (first === DATA_FIRST_SECTOR) return 'data';
  return 'unknown';
}

const DIRECTORY_SECTORS = 4;
const DIRECTORY_ENTRY_SIZE = 32;
const USER_0 = 0;

/** Lists the files of an AMSDOS disk, as "NAME.EXT" (user 0 only, no duplicates). */
export function listFiles(disk: DiskImage): string[] {
  const format = detectFormat(disk);
  if (format === 'unknown') return [];
  // The directory is in the first four sectors after the reserved tracks.
  const system = format === 'system';
  const track = disk.tracks[0].at(system ? SYSTEM_RESERVED_TRACKS : 0);
  const firstSector = system ? SYSTEM_FIRST_SECTOR : DATA_FIRST_SECTOR;
  const files = new Set<string>();
  for (let r = firstSector; r < firstSector + DIRECTORY_SECTORS; r++) {
    const sector = track?.sectors.find((s) => s.r === r);
    if (!sector) continue;
    for (let entry = 0; entry + DIRECTORY_ENTRY_SIZE <= sector.data.length; entry += DIRECTORY_ENTRY_SIZE) {
      // The first byte is the user number; 0xE5 marks a deleted entry.
      if (sector.data[entry] !== USER_0) continue;
      const name = fileName(sector.data.subarray(entry + 1, entry + 12));
      if (name) files.add(name);
    }
  }
  return [...files];
}

function fileName(raw: Uint8Array): string | undefined {
  // Bit 7 of the name characters holds attributes (read-only, system…).
  const chars = Array.from(raw, (byte) => String.fromCharCode(byte & 0x7f));
  if (chars.some((c) => c < ' ' || c > '~')) return undefined;
  const name = chars.slice(0, 8).join('').trimEnd();
  const extension = chars.slice(8).join('').trimEnd();
  if (!name) return undefined;
  return extension ? `${name}.${extension}` : name;
}

/**
 * Chooses the command that starts the software on a disk, as a user would
 * type it: RUN"file" for a program, or |CPM for a bootable disk without one.
 */
export function autostartCommand(disk: DiskImage): string | undefined {
  const files = listFiles(disk);
  const runnable =
    files.find((f) => /^DISC(\.|$)/.test(f)) ??
    files.find((f) => f.endsWith('.BAS')) ??
    files.find((f) => !f.includes('.') || f.endsWith('.BIN'));
  if (runnable) return `RUN"${runnable}`;
  if (detectFormat(disk) === 'system') return '|CPM';
  return undefined;
}
