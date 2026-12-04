/** Builds .DSK files in memory, so that tests never depend on real software. */

export interface SectorSpec {
  c?: number;
  h?: number;
  r: number;
  n?: number;
  st1?: number;
  st2?: number;
  /** Sector contents; defaults to the "formatted" filler byte 0xE5. */
  data?: Uint8Array;
}

export type TrackSpec = SectorSpec[];

const FILLER = 0xe5;

function writeAscii(target: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) target[offset + i] = text.charCodeAt(i);
}

function sectorData(spec: SectorSpec): Uint8Array {
  return spec.data ?? new Uint8Array(128 << (spec.n ?? 2)).fill(FILLER);
}

/** Builds an EXTENDED CPC DSK image; tracks[side][track], an empty array is unformatted. */
export function buildExtendedDsk(tracks: TrackSpec[][]): Uint8Array {
  const sides = tracks.length;
  const trackCount = tracks[0].length;
  const blocks: Uint8Array[] = [];
  const header = new Uint8Array(0x100);
  writeAscii(header, 0, 'EXTENDED CPC DSK File\r\nDisk-Info\r\n');
  writeAscii(header, 0x22, 'ink6128 tests');
  header[0x30] = trackCount;
  header[0x31] = sides;
  for (let t = 0; t < trackCount; t++) {
    for (let side = 0; side < sides; side++) {
      const spec = tracks[side][t];
      const block = spec.length === 0 ? new Uint8Array(0) : trackBlock(spec, t, side, true);
      header[0x34 + t * sides + side] = block.length >> 8;
      blocks.push(block);
    }
  }
  return concat([header, ...blocks]);
}

/** Builds a standard "MV - CPC" image: every track must have the same sector size. */
export function buildStandardDsk(tracks: TrackSpec[]): Uint8Array {
  const header = new Uint8Array(0x100);
  writeAscii(header, 0, 'MV - CPCEMU Disk-File\r\nDisk-Info\r\n');
  header[0x30] = tracks.length;
  header[0x31] = 1;
  const blocks = tracks.map((spec, t) => trackBlock(spec, t, 0, false));
  const size = Math.max(...blocks.map((b) => b.length));
  header[0x32] = size & 0xff;
  header[0x33] = size >> 8;
  return concat([header, ...blocks.map((b) => padTo(b, size))]);
}

function trackBlock(spec: TrackSpec, track: number, side: number, extended: boolean): Uint8Array {
  const info = new Uint8Array(0x100);
  writeAscii(info, 0, 'Track-Info\r\n');
  info[0x10] = track;
  info[0x11] = side;
  info[0x14] = spec[0]?.n ?? 2;
  info[0x15] = spec.length;
  info[0x16] = 0x4e;
  info[0x17] = FILLER;
  const data = spec.map(sectorData);
  spec.forEach((sector, i) => {
    const o = 0x18 + i * 8;
    info.set(
      [sector.c ?? track, sector.h ?? side, sector.r, sector.n ?? 2, sector.st1 ?? 0, sector.st2 ?? 0],
      o,
    );
    if (extended) {
      info[o + 6] = data[i].length & 0xff;
      info[o + 7] = data[i].length >> 8;
    }
  });
  return padTo(concat([info, ...data]), 0x100);
}

function padTo(block: Uint8Array, multiple: number): Uint8Array {
  const size = Math.ceil(block.length / multiple) * multiple;
  if (size === block.length) return block;
  const padded = new Uint8Array(size);
  padded.set(block);
  return padded;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((total, p) => total + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Sectors numbered first..first+8, as AMSDOS formats them. */
export function amsdosTrack(firstSector: number): TrackSpec {
  return Array.from({ length: 9 }, (_, i) => ({ r: firstSector + i }));
}

/** A freshly formatted 40-track AMSDOS data disk. */
export function blankDataDisk(): Uint8Array {
  return buildExtendedDsk([Array.from({ length: 40 }, () => amsdosTrack(0xc1))]);
}

/** A 32-byte AMSDOS directory entry for user 0. */
export function directoryEntry(name: string, extension: string, attributes = 0): Uint8Array {
  const entry = new Uint8Array(32);
  const text = name.padEnd(8) + extension.padEnd(3);
  for (let i = 0; i < 11; i++) entry[1 + i] = text.charCodeAt(i);
  entry[9] |= attributes; // read-only bit on the first extension character
  return entry;
}

/** A directory sector holding the given entries, the rest marked as deleted. */
export function directorySector(...entries: Uint8Array[]): Uint8Array {
  const sector = new Uint8Array(512).fill(FILLER);
  entries.forEach((entry, i) => {
    sector.set(entry, i * 32);
  });
  return sector;
}
