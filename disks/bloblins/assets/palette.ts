/**
 * The game's 16 pens, the CPC mode 0 byte format, and PNG pictures in those
 * pens.
 *
 * The pens are laid out so that the game can read the ground from the bits of
 * a pixel: pens 8 to 15 (bit 3 set) are solid, pens 12 to 15 (bits 3 and 2
 * set) are hard, the others are air the blobs pass through (the sky, stars,
 * the jar and the pot, the hot syrup).
 */
import { FIRMWARE_TO_HARDWARE, firmwareRgb, png } from '../../lib/png';

/** Pen name → firmware colour (0-26), in pen order. */
export const PENS = {
  black: 0, // 0: the sky
  jelly: 18, // 1: bright green, the blobs
  jellyDark: 9, // 2: green, their shade
  white: 26, // 3: eyes, stars, text
  glass: 23, // 4: pastel cyan, the jar and bubbles
  pot: 8, // 5: bright magenta, the exit pot
  yellow: 24, // 6: bright yellow, text and the pointer
  syrup: 6, // 7: bright red, hot syrup: blobs that fall in are lost
  earthDark: 3, // 8: red, soft ground
  earth: 15, // 9: orange
  earthLight: 25, // 10: pastel yellow, the frosting on top
  bridge: 22, // 11: pastel green, jelly bridges (soft)
  steelDark: 1, // 12: blue, hard ground
  steel: 13, // 13: grey
  steelLight: 14, // 14: pastel blue
  steelShine: 2, // 15: bright blue
} as const;

export type PenName = keyof typeof PENS;
export const PEN_NAMES = Object.keys(PENS) as PenName[];
/** Pen number of each name. */
export const PEN = Object.fromEntries(PEN_NAMES.map((n, i) => [n, i])) as Record<PenName, number>;

/** The first solid pen, and the first hard one: the ground's kinds are bits of the pen. */
export const FIRST_SOLID = 8;
export const FIRST_HARD = 12;

/** One character per pen, to draw sprites as text. */
export const PEN_CHARS: Record<string, PenName> = {
  '.': 'black',
  g: 'jelly',
  G: 'jellyDark',
  w: 'white',
  c: 'glass',
  m: 'pot',
  y: 'yellow',
  r: 'syrup',
  e: 'earthDark',
  o: 'earth',
  l: 'earthLight',
  b: 'bridge',
  s: 'steelDark',
  x: 'steel',
  k: 'steelLight',
  K: 'steelShine',
};

/** Gate Array colour values (&40 + hardware number) of the 16 pens. */
export const GATE_ARRAY_COLOURS = PEN_NAMES.map((n) => 0x40 | FIRMWARE_TO_HARDWARE[PENS[n]]);

/** Mode 0: two pixels per byte, the bits of the pens interleaved (CPC 6128 manual, chapter 9). */
export function mode0Byte(left: number, right: number): number {
  const bits = (pen: number, shift: number): number =>
    (((pen >> 0) & 1) << (7 - shift)) |
    (((pen >> 1) & 1) << (3 - shift)) |
    (((pen >> 2) & 1) << (5 - shift)) |
    (((pen >> 3) & 1) << (1 - shift));
  return bits(left, 0) | bits(right, 1);
}

/** The pen of the left (0) or right (1) pixel of a mode 0 byte. */
export function pixelPen(byte: number, right: number): number {
  const b = right ? byte << 1 : byte;
  return ((b >> 7) & 1) | (((b >> 3) & 1) << 1) | (((b >> 5) & 1) << 2) | (((b >> 1) & 1) << 3);
}

/** Pens of a row of pixels → mode 0 bytes. */
export function encodeRow(pens: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let x = 0; x < pens.length; x += 2) out.push(mode0Byte(pens[x], pens[x + 1] ?? 0));
  return out;
}

const penRgb = (pen: number): readonly [number, number, number] => firmwareRgb(PENS[PEN_NAMES[pen]]);

/** A picture in the game's pens as PNG, mode 0 pixels twice as wide as high, then scaled. */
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
