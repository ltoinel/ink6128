/**
 * Shared by the asset generators: the game's palette, the CPC mode 0 byte
 * format and a PNG writer for previews.
 */
import { deflateSync } from 'node:zlib';
import { HARDWARE_PALETTE } from '../../../src/cpc/palette';

/** Firmware colour number → Gate Array hardware number. */
const HARDWARE = [
  20, 4, 21, 28, 24, 29, 12, 5, 13, 22, 6, 23, 30, 0, 31, 14, 7, 15, 18, 2, 19, 26, 25, 27, 10, 3, 11,
];

/** The 16 pens of the game (firmware colours): dusk on a neon coast. */
export const PENS = {
  asphalt: 1, // blue (navy): roads; transparent in sprites
  black: 0,
  violet: 5, // #8000FF
  pink: 16, // salmon: sidewalks
  neon: 8, // bright magenta
  orange: 15,
  yellow: 24, // bright yellow
  sand: 25, // pastel yellow
  cyan: 20, // bright cyan
  sea: 11, // sky blue
  green: 9,
  mint: 19, // sea green
  white: 26,
  grey: 13,
  red: 6,
  rose: 7, // #FF0080
} as const;

export type PenName = keyof typeof PENS;
export const PEN_NAMES = Object.keys(PENS) as PenName[];
/** Pen number of each name. */
export const PEN = Object.fromEntries(PEN_NAMES.map((n, i) => [n, i])) as Record<PenName, number>;

/** Gate Array colour values (&40 + hardware number) of the 16 pens. */
export const GATE_ARRAY_COLOURS = PEN_NAMES.map((n) => 0x40 | HARDWARE[PENS[n]]);

export const penRgb = (pen: number): readonly [number, number, number] =>
  HARDWARE_PALETTE[HARDWARE[PENS[PEN_NAMES[pen]]]];

/** Mode 0: two pixels per byte, the bits of the pens interleaved. */
export function mode0Byte(left: number, right: number): number {
  const bits = (pen: number, shift: number): number =>
    (((pen >> 0) & 1) << (7 - shift)) |
    (((pen >> 1) & 1) << (3 - shift)) |
    (((pen >> 2) & 1) << (5 - shift)) |
    (((pen >> 3) & 1) << (1 - shift));
  return bits(left, 0) | bits(right, 1);
}

/** Pens of a row of pixels → mode 0 bytes. */
export function encodeRow(pens: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let x = 0; x < pens.length; x += 2) out.push(mode0Byte(pens[x], pens[x + 1] ?? 0));
  return out;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** An RGB image as PNG. */
export function png(width: number, height: number, rgb: (x: number, y: number) => readonly number[]): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b] = rgb(x, y);
      const o = y * (width * 3 + 1) + 1 + x * 3;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A pen image previewed as PNG, mode 0 pixels doubled in width. */
export function penPng(
  width: number,
  height: number,
  pen: (x: number, y: number) => number,
  scale = 2,
): Buffer {
  return png(width * 2 * scale, height * scale, (x, y) =>
    penRgb(pen(Math.floor(x / (2 * scale)), Math.floor(y / scale))),
  );
}
