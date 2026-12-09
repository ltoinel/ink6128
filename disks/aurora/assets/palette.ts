/**
 * The game's 16 pens, the CPC mode 0 byte format, and PNG pictures in those
 * pens. A night sky lit by an aurora: greens and cyans, a little mauve, warm
 * colours for the ground and the raiders' fire.
 */
import { FIRMWARE_TO_HARDWARE, firmwareRgb, png } from '../../lib/png';

/** Pen name → firmware colour (0-26), in pen order. */
export const PENS = {
  black: 0,
  blue: 1,
  brightBlue: 2,
  mauve: 5,
  magenta: 8, // bright magenta
  red: 6, // bright red
  orange: 15,
  yellow: 24, // bright yellow
  green: 9,
  brightGreen: 18,
  seaGreen: 19,
  cyan: 20, // bright cyan
  sky: 11, // sky blue
  grey: 13,
  white: 26,
  pink: 16,
} as const;

export type PenName = keyof typeof PENS;
export const PEN_NAMES = Object.keys(PENS) as PenName[];
/** Pen number of each name. */
export const PEN = Object.fromEntries(PEN_NAMES.map((n, i) => [n, i])) as Record<PenName, number>;

/** One character per pen, to draw sprites as text. */
export const PEN_CHARS: Record<string, PenName> = {
  '.': 'black',
  B: 'blue',
  b: 'brightBlue',
  v: 'mauve',
  m: 'magenta',
  r: 'red',
  o: 'orange',
  y: 'yellow',
  g: 'green',
  G: 'brightGreen',
  s: 'seaGreen',
  c: 'cyan',
  k: 'sky',
  x: 'grey',
  w: 'white',
  p: 'pink',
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
