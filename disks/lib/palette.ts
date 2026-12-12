/**
 * A game's 16 pens for the engine of disks/lib/asm: their Gate Array colours
 * (hw.asm's `palette`), the mode 0 byte format, the constants a game names
 * them by, and PNG pictures in those pens.
 */
import { FIRMWARE_TO_HARDWARE, firmwareRgb, png } from './png';
import { constantName } from './tables';

/** The Gate Array's command to set the selected pen to a colour: &40 + hardware colour number. */
const GATE_ARRAY_COLOUR = 0x40;

/** The Gate Array colour command for a firmware colour (0-26). */
export const gateArrayColour = (firmware: number): number =>
  GATE_ARRAY_COLOUR | FIRMWARE_TO_HARDWARE[firmware];

/**
 * Mode 0: two pixels a byte, the bits of their pens interleaved: left pixel
 * bits 0-3 in bits 7, 3, 5, 1, right pixel in 6, 2, 4, 0 (CPC 6128 manual,
 * chapter 9).
 */
export function mode0Byte(left: number, right: number): number {
  const bits = (pen: number, shift: number): number =>
    (((pen >> 0) & 1) << (7 - shift)) |
    (((pen >> 1) & 1) << (3 - shift)) |
    (((pen >> 2) & 1) << (5 - shift)) |
    (((pen >> 3) & 1) << (1 - shift));
  return bits(left, 0) | bits(right, 1);
}

/** A byte with both pixels in one pen: a colour for text.asm, a solid fill. */
export const solid = (pen: number): number => mode0Byte(pen, pen);

/** Pens of a row of pixels as mode 0 bytes (a last odd pixel pairs with pen 0). */
export function encodeRow(pens: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let x = 0; x < pens.length; x += 2)
    out.push(mode0Byte(pens[x], x + 1 < pens.length ? pens[x + 1] : 0));
  return out;
}

/** A game's 16 pens, by name. */
export interface Palette<Name extends string> {
  /** The names, in pen order. */
  names: Name[];
  /** Pen number of each name. */
  pen: Record<Name, number>;
  /** Firmware colour (0-26) of each name. */
  firmware: Record<Name, number>;
  /** Gate Array colour commands of pens 0-15: hw.asm's `palette`. */
  gateArray: number[];
  /** RGB of a pen number. */
  rgb: (pen: number) => readonly [number, number, number];
}

/** The pens of `firmware` (name → firmware colour 0-26), numbered in their order. */
export function palette<const P extends Record<string, number>>(firmware: P): Palette<keyof P & string> {
  type Name = keyof P & string;
  const names = Object.keys(firmware) as Name[];
  if (names.length > 16) throw new Error(`${names.length} pens: mode 0 has 16`);
  for (const name of names)
    if (!Number.isInteger(firmware[name]) || firmware[name] < 0 || firmware[name] > 26)
      throw new Error(`Pen ${name}: no firmware colour ${firmware[name]}`);
  const pen = Object.fromEntries(names.map((n, i) => [n, i])) as Record<Name, number>;
  return {
    names,
    pen,
    firmware,
    gateArray: names.map((n) => gateArrayColour(firmware[n])),
    rgb: (p) => firmwareRgb(firmware[names[p]]),
  };
}

/**
 * The constants of each pen for the game's source: PEN_<NAME> its number and
 * COLOUR_<NAME> a byte of two pixels in it (brightGreen → PEN_BRIGHT_GREEN).
 */
export function penConstants<Name extends string>(pens: Palette<Name>): Record<string, number> {
  const constants: Record<string, number> = {};
  for (const name of pens.names) {
    constants[`COLOUR_${constantName(name)}`] = solid(pens.pen[name]);
    constants[`PEN_${constantName(name)}`] = pens.pen[name];
  }
  return constants;
}

/** A picture in a palette's pens as PNG, mode 0 pixels twice as wide as high, then scaled. */
export function penPng<Name extends string>(
  pens: Palette<Name>,
  width: number,
  height: number,
  pen: (x: number, y: number) => number,
  scale = 2,
): Buffer {
  return png(width * 2 * scale, height * scale, (x, y) =>
    pens.rgb(pen(Math.floor(x / (2 * scale)), Math.floor(y / scale))),
  );
}
