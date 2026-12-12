/**
 * The sprites, drawn as text: one character per pixel (see PEN_CHARS), mode 0
 * pixels, an even number of them on each row (disks/lib/sprites.ts). The
 * game draws them with XOR over a black sky, so black pixels leave the screen
 * as it is.
 *
 * Each sprite has two frames of the same size, the second right after the
 * first; the game shows them in turn (pick_frame in draw.asm).
 */
import { frameSteps as engineFrameSteps, mirror, spriteFrames, type Sprite } from '../../lib/sprites';
import { PEN_CHARS } from './palette';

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

/** Both frames of a sprite: the first named `name`, the second `name_2`. */
const frames = (name: string, both: string[][]): Sprite[] => spriteFrames(name, both, PEN_CHARS);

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
export const frameSteps = (): Record<string, number> => engineFrameSteps(allSprites());
