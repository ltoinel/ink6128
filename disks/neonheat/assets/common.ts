/**
 * Shared by the asset generators: the game's palette, the CPC mode 0 byte
 * format and PNG previews in the game's pens.
 */
import { FIRMWARE_TO_HARDWARE, firmwareRgb, png } from '../../lib/png';

export { png };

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
export const GATE_ARRAY_COLOURS = PEN_NAMES.map((n) => 0x40 | FIRMWARE_TO_HARDWARE[PENS[n]]);

const penRgb = (pen: number): readonly [number, number, number] => firmwareRgb(PENS[PEN_NAMES[pen]]);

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
