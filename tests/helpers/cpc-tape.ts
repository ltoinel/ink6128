/**
 * Writes files in the format of the CPC firmware's cassette routines, wrapped
 * in a .CDT (TZX turbo data blocks), so tape tests need no real software.
 */

/** Half-period of a "0" bit at the firmware's 1000 baud, in TZX T-states (3.5 MHz): 333 µs. */
const ZERO = 1167;
const ONE = 2 * ZERO;
const PILOT_PULSES = 4096; // 2048 "1" bits
const HEADER_SYNC = 0x2c;
const DATA_SYNC = 0x16;
const SEGMENT = 256;
const BLOCK = 2048;

export const TAPE_FILE_TYPE = { basic: 0, binary: 2 } as const;

/** CRC-16 CCITT as computed by the firmware: initial 0xFFFF, stored inverted. */
function crc(data: Uint8Array): number {
  let value = 0xffff;
  for (const byte of data) {
    value ^= byte << 8;
    for (let bit = 0; bit < 8; bit++)
      value = value & 0x8000 ? ((value << 1) ^ 0x1021) & 0xffff : (value << 1) & 0xffff;
  }
  return ~value & 0xffff;
}

/** A record: sync byte, 256-byte segments each followed by its CRC, then a trailer of "1" bits. */
function record(sync: number, data: Uint8Array): number[] {
  const out = [sync];
  for (let offset = 0; offset < Math.max(data.length, 1); offset += SEGMENT) {
    const segment = new Uint8Array(SEGMENT);
    segment.set(data.subarray(offset, offset + SEGMENT));
    const check = crc(segment);
    out.push(...segment, check >> 8, check & 0xff);
  }
  out.push(0xff, 0xff, 0xff, 0xff);
  return out;
}

/** TZX block 0x11 with the firmware's timings. */
function turboBlock(bytes: number[], pauseMs: number): number[] {
  const word = (v: number): number[] => [v & 0xff, v >> 8];
  const length = bytes.length;
  return [
    0x11,
    ...word(ONE),
    ...word(ZERO),
    ...word(ZERO),
    ...word(ZERO),
    ...word(ONE),
    ...word(PILOT_PULSES),
    8,
    ...word(pauseMs),
    length & 0xff,
    (length >> 8) & 0xff,
    length >> 16,
    ...bytes,
  ];
}

export interface TapeFile {
  name: string;
  type: number;
  data: Uint8Array;
  load: number;
  exec?: number;
}

/** A .CDT image holding one file, split into 2K blocks with their headers. */
export function buildCdt(file: TapeFile): Uint8Array {
  // A blank stretch first, as on a real tape: the firmware waits ~2 s for the motor to reach speed.
  const out: number[] = [...Array.from('ZXTape!', (c) => c.charCodeAt(0)), 0x1a, 1, 20, 0x20, 0xb8, 0x0b];
  const blocks = Math.max(1, Math.ceil(file.data.length / BLOCK));
  for (let b = 0; b < blocks; b++) {
    const data = file.data.subarray(b * BLOCK, (b + 1) * BLOCK);
    const header = new Uint8Array(64);
    header.set(Array.from(file.name.slice(0, 16), (c) => c.charCodeAt(0)));
    header[16] = b + 1;
    header[17] = b === blocks - 1 ? 0xff : 0;
    header[18] = file.type;
    header.set([data.length & 0xff, data.length >> 8], 19);
    const load = file.load + b * BLOCK;
    header.set([load & 0xff, load >> 8], 21);
    header[23] = b === 0 ? 0xff : 0;
    header.set([file.data.length & 0xff, file.data.length >> 8], 24);
    header.set([(file.exec ?? 0) & 0xff, (file.exec ?? 0) >> 8], 26);
    out.push(...turboBlock(record(HEADER_SYNC, header), 20));
    out.push(...turboBlock(record(DATA_SYNC, data), 1000));
  }
  return Uint8Array.from(out);
}
