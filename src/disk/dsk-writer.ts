/**
 * Writes disk images back to the "EXTENDED CPC DSK" format, which keeps
 * everything the emulator knows about a disk (sizes, FDC status, weak sectors),
 * and creates blank formatted disks.
 */
import {
  MAX_SECTORS_PER_TRACK,
  MAX_TRACK_ENTRIES,
  MAX_TRACK_SIZE,
  TRACK_SIZE_UNIT,
  sectorSize,
  type DiskImage,
  type Sector,
  type Track,
} from './dsk';

const HEADER_SIZE = 0x100;
const SECTOR_INFO_OFFSET = 0x18;
const SECTOR_INFO_SIZE = 8;
/** EXTENDED images store the track count in one byte. */
const MAX_TRACK_COUNT = 0xff;
const GAP3 = 0x4e;
export const FILLER = 0xe5;
const CREATOR = 'Ink6128';

/** AMSDOS formats: 40 tracks of nine 512-byte sectors. */
const AMSDOS_TRACKS = 40;
const AMSDOS_SECTORS = 9;
const AMSDOS_SIZE_CODE = 2;
const FIRST_SECTOR = { data: 0xc1, system: 0x41 } as const;

function writeAscii(target: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) target[offset + i] = text.charCodeAt(i);
}

function storedData(sector: Sector): Uint8Array[] {
  return sector.copies ?? [sector.data];
}

/** Throws rather than write an image the format cannot describe. */
function trackBlock(track: Track, cylinder: number, side: number): Uint8Array {
  const sectors = track.sectors;
  if (sectors.length > MAX_SECTORS_PER_TRACK) {
    throw new Error(
      `Track ${cylinder} side ${side} has ${sectors.length} sectors, more than a .DSK track holds`,
    );
  }
  const dataSize = sectors.reduce(
    (total, s) => total + storedData(s).reduce((sum, d) => sum + d.length, 0),
    0,
  );
  const blockSize = Math.ceil((HEADER_SIZE + dataSize) / TRACK_SIZE_UNIT) * TRACK_SIZE_UNIT;
  if (blockSize > MAX_TRACK_SIZE) {
    throw new Error(`Track ${cylinder} side ${side} holds ${dataSize} bytes, more than a .DSK track holds`);
  }
  const block = new Uint8Array(blockSize);
  writeAscii(block, 0, 'Track-Info\r\n');
  block[0x10] = cylinder;
  block[0x11] = side;
  block[0x14] = sectors[0]?.n ?? AMSDOS_SIZE_CODE;
  block[0x15] = sectors.length;
  block[0x16] = GAP3;
  block[0x17] = FILLER;
  let offset = HEADER_SIZE;
  sectors.forEach((sector, i) => {
    const info = SECTOR_INFO_OFFSET + i * SECTOR_INFO_SIZE;
    const parts = storedData(sector);
    const length = parts.reduce((sum, d) => sum + d.length, 0);
    block.set(
      [sector.c, sector.h, sector.r, sector.n, sector.st1, sector.st2, length & 0xff, length >> 8],
      info,
    );
    for (const part of parts) {
      block.set(part, offset);
      offset += part.length;
    }
  });
  return block;
}

/** Serialises a disk to the extended .DSK format. */
export function serializeDsk(disk: DiskImage): Uint8Array {
  if (disk.trackCount > MAX_TRACK_COUNT || disk.trackCount * disk.sides > MAX_TRACK_ENTRIES) {
    throw new Error(`${disk.trackCount} tracks: more than a .DSK image holds`);
  }
  const header = new Uint8Array(HEADER_SIZE);
  writeAscii(header, 0, 'EXTENDED CPC DSK File\r\nDisk-Info\r\n');
  writeAscii(header, 0x22, CREATOR);
  header[0x30] = disk.trackCount;
  header[0x31] = disk.sides;
  const blocks: Uint8Array[] = [];
  for (let cylinder = 0; cylinder < disk.trackCount; cylinder++) {
    for (let side = 0; side < disk.sides; side++) {
      const track = disk.tracks[side][cylinder] as Track | undefined;
      const block = track && track.sectors.length > 0 ? trackBlock(track, cylinder, side) : new Uint8Array(0);
      // Track sizes are stored in units of 256 bytes.
      header[0x34 + cylinder * disk.sides + side] = block.length / TRACK_SIZE_UNIT;
      blocks.push(block);
    }
  }
  const out = new Uint8Array(blocks.reduce((total, b) => total + b.length, HEADER_SIZE));
  out.set(header);
  let offset = HEADER_SIZE;
  for (const block of blocks) {
    out.set(block, offset);
    offset += block.length;
  }
  return out;
}

/**
 * Bytes a double density track holds: 250 kbit/s for one turn of 200 ms.
 * No more sector data than this can be on a track, gaps aside.
 */
export const TRACK_CAPACITY = (250_000 / 8) * 0.2;

/**
 * A track as the µPD765 Format Track command leaves it: every sector filled.
 * What does not fit on a real track is not kept: the IDs past the 29th (the
 * most a .DSK track holds), and the data past TRACK_CAPACITY bytes, the last
 * sectors being cut short as EXTENDED images store 8 KB sectors. The real
 * chip writes on past the index over the start of the track; that overlap is
 * not modelled.
 */
export function formattedTrack(ids: readonly (readonly number[])[], filler = FILLER): Track {
  let room = TRACK_CAPACITY;
  return {
    sectors: ids.slice(0, MAX_SECTORS_PER_TRACK).map(([c, h, r, n]) => {
      const length = Math.min(sectorSize(n), room);
      room -= length;
      return { c, h, r, n, st1: 0, st2: 0, data: new Uint8Array(length).fill(filler) };
    }),
  };
}

/** A blank 40-track AMSDOS disk, as FORMAT on the CP/M system disc would make it. */
export function createBlankDisk(format: keyof typeof FIRST_SECTOR = 'data'): DiskImage {
  const first = FIRST_SECTOR[format];
  const tracks = Array.from({ length: AMSDOS_TRACKS }, (_, cylinder) =>
    formattedTrack(
      Array.from({ length: AMSDOS_SECTORS }, (_, i) => [cylinder, 0, first + i, AMSDOS_SIZE_CODE]),
    ),
  );
  return { tracks: [tracks], sides: 1, trackCount: AMSDOS_TRACKS };
}
