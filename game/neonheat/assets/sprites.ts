/**
 * Sprites of the game, drawn as shapes in "units" (a mode 0 pixel is 2 units
 * wide, a line 1 unit tall) and rasterised for each direction. Pen 0 (the
 * asphalt blue) is transparent.
 */
import { encodeRow, PEN } from './common';

const P = PEN;
const T = 0; // transparent

export interface Sprite {
  name: string;
  /** Width in pixels (even) and height in lines. */
  width: number;
  height: number;
  pens: number[];
}

/** Directions, in the game's order. */
export const DIRS = ['up', 'right', 'down', 'left'] as const;

/** A shape seen with its front up: (across, along) in units → pen, or T. */
type Shape = (across: number, along: number) => number;

/**
 * Draws a shape in the four directions. Width and length in units; the
 * vertical sprites are width/2 pixels wide, the horizontal ones length/2.
 */
function rotations(name: string, width: number, length: number, shape: Shape): Sprite[] {
  const out: Sprite[] = [];
  for (const dir of DIRS) {
    const vertical = dir === 'up' || dir === 'down';
    const w = (vertical ? width : length) / 2;
    const h = vertical ? length : width;
    const pens: number[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ux = x * 2 + 1;
        const uy = y + 0.5;
        let across: number;
        let along: number;
        if (dir === 'up') [across, along] = [ux, uy];
        else if (dir === 'down') [across, along] = [width - ux, length - uy];
        else if (dir === 'right') [across, along] = [uy, length - ux];
        else [across, along] = [width - uy, ux];
        pens.push(shape(across, along));
      }
    }
    out.push({ name: `${name}_${dir}`, width: w, height: h, pens });
  }
  return out;
}

interface CarLook {
  body: number;
  light: number;
  dark: number;
  /** Open top: seats instead of a roof. */
  convertible?: boolean;
  roofSign?: number;
  /** Police light bar: the two colours swap between the frames. */
  lights?: [number, number];
  stripe?: number;
}

export const CAR_W = 12;
export const CAR_L = 20;

function carShape(look: CarLook): Shape {
  return (a, l) => {
    const x = Math.floor(a);
    const y = Math.floor(l);
    const edgeX = x === 0 || x === CAR_W - 1;
    const corner = (y < 2 || y > CAR_L - 3) && (x < 2 || x > CAR_W - 3);
    if (corner) return y === 0 || y === CAR_L - 1 ? T : P.black;
    if (y === 0 || y === CAR_L - 1) return P.black;
    // Wheels stick out a little at the sides.
    if (edgeX) return (y >= 3 && y <= 5) || (y >= 14 && y <= 16) ? P.black : look.dark;
    if (y <= 2) return x >= 2 && x <= 3 ? P.white : x >= 8 && x <= 9 ? P.white : look.light;
    if (y >= CAR_L - 3) return (x >= 2 && x <= 3) || (x >= 8 && x <= 9) ? P.red : look.dark;
    if (y === 3 || y === 4) return look.light;
    if (y >= 5 && y <= 7) return x === 3 && y === 5 ? P.cyan : P.black; // windscreen
    if (look.convertible) {
      if (y >= 8 && y <= 14) return x <= 1 || x >= 10 ? look.body : y === 9 || y === 12 ? P.black : P.violet;
    } else {
      if (look.lights && y >= 10 && y <= 11) return x < 6 ? look.lights[0] : look.lights[1];
      if (look.roofSign !== undefined && y >= 10 && y <= 11 && x >= 4 && x <= 7) return look.roofSign;
      if (y >= 8 && y <= 13) {
        if (look.stripe !== undefined && x >= 5 && x <= 6) return look.stripe;
        return x <= 1 || x >= 10 ? look.dark : look.body;
      }
      if (y === 14 || y === 15) return P.black; // rear window
    }
    if (look.stripe !== undefined && x >= 5 && x <= 6) return look.stripe;
    return look.body;
  };
}

/** Car models, in the game's order. */
export const CAR_MODELS: [string, CarLook][] = [
  ['convertible', { body: P.neon, light: P.white, dark: P.rose, convertible: true }],
  ['taxi', { body: P.yellow, light: P.white, dark: P.orange, roofSign: P.black }],
  ['sedan', { body: P.cyan, light: P.white, dark: P.sea }],
  ['muscle', { body: P.orange, light: P.yellow, dark: P.red, stripe: P.black }],
  ['coupe', { body: P.white, light: P.white, dark: P.grey }],
  ['van', { body: P.mint, light: P.white, dark: P.green }],
  ['police', { body: P.white, light: P.white, dark: P.black, lights: [P.red, P.cyan] }],
  ['police2', { body: P.white, light: P.white, dark: P.black, lights: [P.cyan, P.red] }],
];
export const POLICE_MODEL = 6;

interface PersonLook {
  hair: number;
  shirt: number;
  legs: number;
  skin: number;
}

/** People in three-quarter view, 4 pixels by 12 lines: h hair, s skin, c shirt, l legs, k shoes. */
const PERSON_ART: Record<string, [string[], string[]]> = {
  down: [
    ['.hh.', 'hhhh', 'hssh', '.ss.', 'cccc', 'sccs', 'sccs', '.cc.', '.ll.', '.ll.', '.l.l', '.k.k'],
    ['.hh.', 'hhhh', 'hssh', '.ss.', 'cccc', 'sccs', 'sccs', '.cc.', '.ll.', '.ll.', 'l.l.', 'k.k.'],
  ],
  up: [
    ['.hh.', 'hhhh', 'hhhh', '.hh.', 'cccc', 'sccs', 'sccs', '.cc.', '.ll.', '.ll.', '.l.l', '.k.k'],
    ['.hh.', 'hhhh', 'hhhh', '.hh.', 'cccc', 'sccs', 'sccs', '.cc.', '.ll.', '.ll.', 'l.l.', 'k.k.'],
  ],
  right: [
    ['.hh.', 'hhhs', '.hss', '..s.', '.cc.', '.cc.', '.cs.', '.cc.', '.ll.', '.ll.', 'l..l', 'k..k'],
    ['.hh.', 'hhhs', '.hss', '..s.', '.cc.', '.cc.', '.sc.', '.cc.', '.ll.', '.ll.', '.ll.', '.kk.'],
  ],
  left: [
    ['.hh.', 'shhh', 'ssh.', '.s..', '.cc.', '.cc.', '.sc.', '.cc.', '.ll.', '.ll.', 'l..l', 'k..k'],
    ['.hh.', 'shhh', 'ssh.', '.s..', '.cc.', '.cc.', '.cs.', '.cc.', '.ll.', '.ll.', '.ll.', '.kk.'],
  ],
};
const LYING = ['.hcc..', 'hhccll', 'hsccl.'];

function personSprite(name: string, look: PersonLook, art: string[]): Sprite {
  const pen: Record<string, number> = {
    '.': T,
    h: look.hair,
    s: look.skin,
    c: look.shirt,
    l: look.legs,
    k: P.black,
  };
  return {
    name,
    width: art[0].length,
    height: art.length,
    pens: art.flatMap((row) => [...row].map((c) => pen[c])),
  };
}

/** People, in the game's order: the player first. */
export const PEOPLE: [string, PersonLook][] = [
  ['hero', { hair: P.black, shirt: P.neon, legs: P.sea, skin: P.orange }],
  ['tourist', { hair: P.yellow, shirt: P.cyan, legs: P.white, skin: P.pink }],
  ['local', { hair: P.black, shirt: P.orange, legs: P.violet, skin: P.red }],
  ['surfer', { hair: P.sand, shirt: P.mint, legs: P.rose, skin: P.orange }],
];

/** The objective marker: a pulsing diamond, two frames. */
function markerFrames(): Sprite[] {
  return [0, 1].map((f) => {
    const w = 6;
    const h = 14;
    const pens: number[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = Math.abs(x * 2 + 1 - 6) + Math.abs(y + 0.5 - 7);
        const outer = 7 - f;
        pens.push(d < outer - 2.5 ? (f ? P.white : P.yellow) : d < outer ? (f ? P.yellow : P.neon) : T);
      }
    }
    return { name: `marker${f}`, width: w, height: h, pens };
  });
}

/** The cash bag or package to pick up. */
function packageSprite(): Sprite {
  const art = ['..KK..', '.KYYK.', 'KOOOOK', 'KOYYOK', 'KOYYOK', 'KOOOOK', '.KKKK.'];
  const pen: Record<string, number> = { '.': T, K: P.black, Y: P.yellow, O: P.orange };
  return { name: 'package', width: 6, height: 7, pens: art.flatMap((row) => [...row].map((c) => pen[c])) };
}

export function allSprites(): Sprite[] {
  const sprites: Sprite[] = [];
  for (const [name, look] of CAR_MODELS) sprites.push(...rotations(name, CAR_W, CAR_L, carShape(look)));
  for (const [name, look] of PEOPLE) {
    for (const step of [0, 1]) {
      for (const dir of DIRS)
        sprites.push(personSprite(`${name}${step}_${dir}`, look, PERSON_ART[dir][step]));
    }
    sprites.push(personSprite(`${name}_down`, look, LYING));
  }
  sprites.push(...markerFrames(), packageSprite());
  return sprites;
}

/** A sprite as the game stores it: width in bytes, height, then the mode 0 bytes. */
export function spriteBytes(s: Sprite): number[] {
  const out = [s.width / 2, s.height];
  for (let y = 0; y < s.height; y++) out.push(...encodeRow(s.pens.slice(y * s.width, (y + 1) * s.width)));
  return out;
}
