/**
 * The sprites, drawn as text: one character per pixel (see PEN_CHARS), mode 0
 * pixels, an even number of them on each row. The game draws them with XOR
 * over a black sky, so black pixels leave the screen as it is.
 */
import { encodeRow, PEN, PEN_CHARS } from './palette';

export interface Sprite {
  name: string;
  /** Width in bytes (two pixels each) and height in lines. */
  width: number;
  height: number;
  bytes: number[];
}

/** The guardian ship, facing right: a swept hull, cockpit and engine glow. */
const SHIP = [
  '..cc........', //
  '.bkkcw......',
  'obbkkkwwww..',
  'yobbkkkkkkww',
  'obbkkkwwww..',
  '.bkkcw......',
  '..cc........',
];

/** A raider: a pod with eyes and grabbing tendrils, which takes colonists away. */
const RAIDER = [
  '...GGGG...', //
  '.GGyGGyGG.',
  'GGGGGGGGGG',
  'sGsGsGsGsG',
  '.g.g..g.g.',
  '.g..gg..g.',
  'g...gg...g',
  '....gg....',
];

/** A raider that carried a colonist away: wild and fast. */
const HUNTER = [
  'm...rr...m', //
  '.m.rrrr.m.',
  '..rryyrr..',
  'mrrrrrrrrm',
  '..rryyrr..',
  '.m.rrrr.m.',
  'm...rr...m',
  '..........',
];

/** A drifter: a slow crystal that sows mines. */
const DRIFTER = [
  '...oo...', //
  '..oppo..',
  '.opvvpo.',
  'opv..vpo',
  'opv..vpo',
  '.opvvpo.',
  '..oppo..',
  '...oo...',
];

/** A colonist in a yellow helmet and a blue suit. */
const COLONIST = [
  '.yy.', //
  '.yy.',
  'bbbb',
  'bbbb',
  '.bb.',
  '.bb.',
  'b..b',
];

function sprite(name: string, rows: string[]): Sprite {
  const width = rows[0].length;
  if (width % 2 || rows.some((row) => row.length !== width)) throw new Error(`Sprite ${name}: uneven rows`);
  const bytes = rows.flatMap((row) =>
    encodeRow(
      [...row].map((ch) => {
        const pen = PEN_CHARS[ch] as keyof typeof PEN | undefined;
        if (pen === undefined) throw new Error(`Sprite ${name}: no pen "${ch}"`);
        return PEN[pen];
      }),
    ),
  );
  return { name, width: width / 2, height: rows.length, bytes };
}

const mirror = (rows: string[]): string[] => rows.map((row) => [...row].reverse().join(''));

export function allSprites(): Sprite[] {
  return [
    sprite('ship_right', SHIP),
    sprite('ship_left', mirror(SHIP)),
    sprite('raider', RAIDER),
    sprite('hunter', HUNTER),
    sprite('drifter', DRIFTER),
    sprite('colonist', COLONIST),
  ];
}
