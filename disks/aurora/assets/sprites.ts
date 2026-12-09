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

/**
 * Each sprite has two frames of the same size, the second right after the
 * first; the game shows them in turn (pick_frame in draw.asm).
 */

/** The guardian ship, facing right: a swept hull, cockpit and an engine flame that flickers. */
const SHIP = [
  [
    '..cc........', //
    '.bkkcw......',
    'obbkkkwwww..',
    'yobbkkkkkkww',
    'obbkkkwwww..',
    '.bkkcw......',
    '..cc........',
  ],
  [
    '..cc........', //
    '.bkkcw......',
    'rbbkkkwwww..',
    'oybbkkkkkkww',
    'rbbkkkwwww..',
    '.bkkcw......',
    '..cc........',
  ],
];

/** A raider: a pod with blinking eyes and grabbing tendrils that sway. */
const RAIDER = [
  [
    '...GGGG...', //
    '.GGyGGyGG.',
    'GGGGGGGGGG',
    'sGsGsGsGsG',
    '.g.g..g.g.',
    '.g..gg..g.',
    'g...gg...g',
    '....gg....',
  ],
  [
    '...GGGG...', //
    '.GGwGGwGG.',
    'GGGGGGGGGG',
    'GsGsGsGsGs',
    '..g.gg.g..',
    '.g..gg..g.',
    '.g..gg..g.',
    '...g..g...',
  ],
];

/** A raider that carried a colonist away: wild and fast, its spikes spinning. */
const HUNTER = [
  [
    'm...rr...m', //
    '.m.rrrr.m.',
    '..rryyrr..',
    'mrrrrrrrrm',
    '..rryyrr..',
    '.m.rrrr.m.',
    'm...rr...m',
    '..........',
  ],
  [
    '....mm....', //
    '...rrrr...',
    '..rrwwrr..',
    'mmrrrrrrmm',
    '..rrwwrr..',
    '...rrrr...',
    '....mm....',
    '..........',
  ],
];

/** A drifter: a slow crystal that sows mines, its heart pulsing. */
const DRIFTER = [
  [
    '...oo...', //
    '..oppo..',
    '.opvvpo.',
    'opv..vpo',
    'opv..vpo',
    '.opvvpo.',
    '..oppo..',
    '...oo...',
  ],
  [
    '...yy...', //
    '..yooy..',
    '.yoppoy.',
    'yopwwpoy',
    'yopwwpoy',
    '.yoppoy.',
    '..yooy..',
    '...yy...',
  ],
];

/** A colonist in a yellow helmet and a blue suit, walking. */
const COLONIST = [
  [
    '.yy.', //
    '.yy.',
    'bbbb',
    'bbbb',
    '.bb.',
    '.bb.',
    'b..b',
  ],
  [
    '.yy.', //
    '.yy.',
    '.bb.',
    'bbbb',
    '.bb.',
    '.bb.',
    '.bb.',
  ],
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

/** Both frames of a sprite: the first named `name`, the second `name_2`. */
const frames = (name: string, both: string[][]): Sprite[] => [
  sprite(name, both[0]),
  sprite(`${name}_2`, both[1]),
];

export function allSprites(): Sprite[] {
  return [
    ...frames('ship_right', SHIP),
    ...frames('ship_left', SHIP.map(mirror)),
    ...frames('raider', RAIDER),
    ...frames('hunter', HUNTER),
    ...frames('drifter', DRIFTER),
    ...frames('colonist', COLONIST),
  ];
}

/** Bytes from a sprite's first frame to its second: SPR_<NAME>_NEXT in the game. */
export function frameSteps(): Record<string, number> {
  const steps: Record<string, number> = {};
  for (const s of allSprites())
    if (!s.name.endsWith('_2')) steps[`SPR_${s.name.toUpperCase()}_NEXT`] = 2 + s.width * s.height;
  return steps;
}
