/**
 * The sprites, drawn as text: the blobs in each state, the splitter's count,
 * the halves of a split blob, the pointer, the jar and the pot, and the icons
 * of the bar. One character a pixel (palette.ts PEN_CHARS); "." is
 * transparent, "_" an opaque black pixel.
 *
 * A blob sprite is placed by an offset from the blob: dx columns from its
 * middle, its last row on the blob's feet unless dy says otherwise.
 */
import { mode0Byte, PEN, PEN_CHARS } from './palette';

export interface SpriteArt {
  rows: string[];
  dx: number;
  /** The top row's line from the feet; by default the last row is on the feet. */
  dy?: number;
}

const mirror = (art: SpriteArt): SpriteArt => {
  const width = art.rows[0].length;
  // a blob's middle is column dx + 2 of a 4 wide sprite: mirrored round it
  return { ...art, rows: art.rows.map((r) => [...r].reverse().join('')), dx: -art.dx - width };
};

/** The pen of a sprite character, or -1 for transparent. */
function penOf(ch: string): number {
  if (ch === '.') return -1;
  if (ch === '_') return 0;
  const name = PEN_CHARS[ch] as string | undefined;
  if (name === undefined) throw new Error(`Unknown pen character "${ch}"`);
  return PEN[name as keyof typeof PEN];
}

function checkRows(name: string, rows: string[]): void {
  const width = rows[0].length;
  rows.forEach((r, i) => {
    if (r.length !== width) throw new Error(`${name}: row ${i} is ${r.length} wide, not ${width}`);
  });
}

/** A masked shape for a first pixel at an even (0) or odd (1) column: width, lines, (mask, byte) pairs. */
export function maskedShape(rows: string[], shift: number): number[] {
  const width = rows[0].length;
  const bytes = Math.ceil((width + shift) / 2);
  const out = [bytes, rows.length];
  for (const row of rows)
    for (let b = 0; b < bytes; b++) {
      let mask = 0;
      let data = 0;
      for (let side = 0; side < 2; side++) {
        const x = 2 * b + side - shift;
        const pen = x >= 0 && x < width ? penOf(row[x]) : -1;
        const bits = side ? 0x55 : 0xaa;
        if (pen < 0) mask |= bits;
        else data |= (side ? mode0Byte(0, pen) : mode0Byte(pen, 0)) & bits;
      }
      out.push(mask, data);
    }
  return out;
}

/** An XOR shape (the pointer): width, lines, bytes. */
export function xorShape(rows: string[], shift: number): number[] {
  const width = rows[0].length;
  const bytes = Math.ceil((width + shift) / 2);
  const out = [bytes, rows.length];
  for (const row of rows)
    for (let b = 0; b < bytes; b++) {
      let data = 0;
      for (let side = 0; side < 2; side++) {
        const x = 2 * b + side - shift;
        const pen = x >= 0 && x < width ? penOf(row[x]) : -1;
        if (pen > 0) data |= side ? mode0Byte(0, pen) : mode0Byte(pen, 0);
      }
      out.push(data);
    }
  return out;
}

// ---- The blobs ----------------------------------------------------------------

const WALK: SpriteArt[] = [
  { dx: -2, rows: ['.gg.', 'gggg', 'gwgw', 'gggg', 'Gggg', '.GG.'] },
  { dx: -2, rows: ['....', '.gg.', 'ggwg', 'gggw', 'gggg', 'GGGG'] },
];
const FALL: SpriteArt[] = [
  { dx: -2, rows: ['g..g', '.gg.', 'gwwg', 'gggg', 'gggg', '.GG.'] },
  { dx: -2, rows: ['.g.g', 'g.gg', 'gwwg', 'gggg', 'gggg', '.GG.'] },
];
const FLOAT: SpriteArt[] = [
  { dx: -3, rows: ['..cc..', '.c..c.', 'c....c', 'c.gg.c', 'cgwwgc', 'cggggc', '.gGGg.'] },
  { dx: -3, rows: ['.cc...', 'c..c..', 'c...c.', 'c.gg.c', 'cgwwgc', 'cggggc', '.gGGg.'] },
];
const CLIMB: SpriteArt[] = [
  { dx: -2, rows: ['..gg', '.ggw', '.ggg', 'gggw', 'gggg', '.ggG', '..G.'] },
  { dx: -2, rows: ['..g.', '.ggg', '.ggw', 'gggg', 'gggw', '.ggg', '..GG'] },
];
const BOUNCE: SpriteArt[] = [
  { dx: -3, rows: ['......', '.gggg.', 'wggggw', 'gggggg', 'GGGGGG'] },
  { dx: -2, rows: ['.gg.', 'gggg', 'wggw', 'gggg', 'gggg', 'gggg', '.GG.'] },
];
const STRETCH: SpriteArt[] = [
  { dx: -2, rows: ['......', '.ggg..', 'ggggwg', 'gggggw', 'GGGGGG'] },
  { dx: -2, rows: ['......', '..ggg.', 'ggggwg', 'gggggw', 'GGGGGG'] },
];
const MELT: SpriteArt[] = [
  { dx: -2, rows: ['.gg.', 'gwgw', 'gggg', 'gggg', 'gGgG', 'G.G.'] },
  { dx: -2, rows: ['.gg.', 'gwgw', 'gggg', 'gggg', 'GgGg', '.G.G'] },
];
const SQUEEZE: SpriteArt[] = [
  { dx: -2, rows: ['.gg.', 'ggwg', 'gggw', 'gggg', 'gggg', 'GGGG'] },
  { dx: -2, rows: ['..gg', '.ggw', 'gggg', 'gggw', 'gggg', '.GGG'] },
];
const SPLAT: SpriteArt[] = [
  { dx: -3, rows: ['g....g', '.gGgg.', 'GgggGg'] },
  { dx: -3, rows: ['......', 'g.gg.g', 'GgGGgG'] },
];
const HOME: SpriteArt[] = [
  { dx: -1, rows: ['.y.', 'ggg', 'GgG'] },
  { dx: -2, rows: ['.gg.', 'gwgw', 'gggg', '.GG.'] },
];
const FIZZ: SpriteArt[] = [
  { dx: -2, rows: ['y..y', '.y..', '.gg.', 'gGgG'] },
  { dx: -2, rows: ['.y..', '...y', 'y...', '.gG.'] },
];

/** The frames of each state, in the order of the S_ states of blobs.asm. */
export const STATE_FRAMES: [string, SpriteArt[]][] = [
  ['walk', WALK],
  ['fall', FALL],
  ['float', FLOAT],
  ['climb', CLIMB],
  ['bounce', BOUNCE],
  ['stretch', STRETCH],
  ['melt', MELT],
  ['squeeze', SQUEEZE],
  ['splat', SPLAT],
  ['home', HOME],
  ['fizz', FIZZ],
];

/** The splitter's count over its head: 1, 2, 3. */
const DIGITS: SpriteArt[] = [
  ['.y.', 'yy.', '.y.', '.y.', 'yyy'],
  ['yy.', '..y', '.y.', 'y..', 'yyy'],
  ['yy.', '..y', '.y.', '..y', 'yy.'],
].map((rows) => ({ rows, dx: -1, dy: -13 }));

/** The halves of a split blob. */
const HALVES: [string, SpriteArt][] = [
  ['half_l', { dx: -1, rows: ['.g', 'gw', 'gg', '.G'] }],
  ['half_r', { dx: -1, rows: ['g.', 'wg', 'gg', 'G.'] }],
];

/** The jar the blobs drop from, over the place they appear (its mouth). */
export const JAR: SpriteArt = {
  dx: -5,
  dy: -21,
  rows: [
    'yyyyyyyyyy',
    'yWWWWWWWWy',
    '.cccccccc.',
    'c........c',
    'c..gg..g.c',
    'c.gwwg.ggc',
    'c.gggg.ggc',
    'c..GG.gg.c',
    'c.gg.gwwgc',
    'cgggggggGc',
    '.cGggggGc.',
    '..cc..cc..',
    '...c..c...',
  ].map((r) => r.replace(/W/g, 'y')),
};

/** The pot the blobs go home to: its door is on their way. */
export const POT: SpriteArt = {
  dx: -5,
  rows: [
    '...yy.....',
    '....yy....',
    '.mmmmmmmm.',
    'mwmmmmmmmm',
    'mwmm..mmmm',
    '.mm....mm.',
    '.mm....mm.',
    '.wm....mm.',
    '.mm....mm.',
    '..m....m..',
  ],
};

export const POINTER_CROSS = ['...y...', '...y...', '.......', 'yy...yy', '.......', '...y...', '...y...'];
export const POINTER_BOX = ['yy...yy', 'y.....y', '.......', '.......', '.......', 'y.....y', 'yy...yy'];

// ---- The bar's icons: 12 pixels by 8 rows, each row two lines high ------------------

/** Icon rows; each is drawn on two lines, as mode 0 pixels are twice as wide as lines are high. */
export const ICON_ROWS = 8;

/** The bar's buttons, in order: slower, faster, the seven roles, pause, fast, give up. */
export const ICONS: [string, string[]][] = [
  [
    'slower',
    [
      '............',
      '..cccccccc..',
      '..c.gg...c..',
      '..cgggg..c..',
      '...cc..cc...',
      '............',
      '.wwwwwwwwww.',
      '............',
    ],
  ],
  [
    'faster',
    [
      '.....ww.....',
      '..cccccccc..',
      '..cgg.gg.c..',
      '..cggggggc..',
      '...cc..cc...',
      '.....ww.....',
      '.wwwwwwwwww.',
      '.....ww.....',
    ],
  ],
  [
    'bouncer',
    [
      '....gggg....',
      '...gggggg...',
      'y.wggggggw.y',
      'yyggggggggyy',
      'y.gggggggg.y',
      '...GGGGGG...',
      '.xxxxxxxxxx.',
      '.kxxkxxkxxk.',
    ],
  ],
  [
    'stretcher',
    [
      '............',
      '............',
      '.....gg.....',
      '..ggggwgwg..',
      'llggggggggll',
      'ooGGGGGGGGoo',
      'oo........oo',
      'oe........eo',
    ],
  ],
  [
    'sticky',
    [
      '..y......xk.',
      '.yyy..gg.xk.',
      '..y..gggwxk.',
      '..y..ggggxk.',
      '.....gggwxk.',
      '......gGgxk.',
      'llllll...xk.',
      'oooooo...xk.',
    ],
  ],
  [
    'bubble',
    [
      '...cccccc...',
      '.cc......cc.',
      'c...gggg...c',
      'c..gwggwg..c',
      'c..gggggg..c',
      '.c..GGGG..c.',
      '..cc....cc..',
      '....cccc....',
    ],
  ],
  [
    'melter',
    [
      '...gggggg...',
      '...gwggwg...',
      '...gggggg...',
      'llllggggllll',
      'ooooGggGoooo',
      'oeoo.G.Gooeo',
      'oooo.g..oooo',
      'oooooooooooo',
    ],
  ],
  [
    'squeezer',
    [
      '........oooo',
      '...gggg.oeoo',
      '..gggwgwg...',
      '..ggggggg.y.',
      '..ggggggg..y',
      '...GGGGG..y.',
      'llllllllllll',
      'oooooeoooooo',
    ],
  ],
  [
    'splitter',
    [
      '....y.y.....',
      '..y.yyy.y...',
      '.gg..y..gg..',
      'ggg.....ggg.',
      'gwg.....gwg.',
      'GGG.....GGG.',
      'llll...lllll',
      'oooo...ooeoo',
    ],
  ],
  [
    'pause',
    [
      '............',
      '...ww..ww...',
      '...ww..ww...',
      '...ww..ww...',
      '...ww..ww...',
      '...ww..ww...',
      '...ww..ww...',
      '............',
    ],
  ],
  [
    'fast',
    [
      '............',
      '..y....y....',
      '..yyy..yyy..',
      '..yyyyyyyyy.',
      '..yyy..yyy..',
      '..y....y....',
      '............',
      '............',
    ],
  ],
  [
    'give_up',
    [
      '..r..r..r...',
      '...r.r.r....',
      '....rgr.....',
      'rrrrgwgrrrr.',
      '....rgr.....',
      '...r.r.r....',
      '..r..r..r...',
      '............',
    ],
  ],
];

/** An icon as mode 0 bytes: 6 a line, each row on two lines. */
export function iconBytes(rows: string[]): number[] {
  checkRows('icon', rows);
  if (rows[0].length !== 12 || rows.length !== ICON_ROWS) throw new Error('An icon is 12 by 8');
  return rows.flatMap((row) => {
    const out: number[] = [];
    for (let x = 0; x < 12; x += 2)
      out.push(mode0Byte(Math.max(0, penOf(row[x])), Math.max(0, penOf(row[x + 1]))));
    return [...out, ...out];
  });
}

const signed = (n: number): number => n & 0xff;

/** A sprite as assembly: its offset, then its two shapes. */
function spriteAsm(label: string, art: SpriteArt): string[] {
  checkRows(label, art.rows);
  const dy = art.dy ?? -(art.rows.length - 1);
  const db = (bytes: number[]): string => `        db ${bytes.join(',')}`;
  return [
    `${label}:`,
    db([signed(art.dx), signed(dy)]),
    `        dw ${label}_0,${label}_1`,
    `${label}_0:`,
    db(maskedShape(art.rows, 0)),
    `${label}_1:`,
    db(maskedShape(art.rows, 1)),
  ];
}

/** Every sprite as assembly source for data.asm. */
export function spritesAsm(): string {
  const out: string[] = ['; Generated by disks/bloblins/assets/sprites.ts'];
  const frameLabels: string[] = [];
  for (const [state, frames] of STATE_FRAMES) {
    const right = frames.map((f, i) => [`spr_${state}_r${i}`, f] as const);
    const left = frames.map((f, i) => [`spr_${state}_l${i}`, mirror(f)] as const);
    for (const [label, art] of [...right, ...left]) out.push(...spriteAsm(label, art));
    out.push(`frames_${state}:`, `        dw ${[...right, ...left].map(([l]) => l).join(',')}`);
    frameLabels.push(`frames_${state}`);
  }
  out.push('frame_table:', `        dw ${frameLabels.join(',')}`);
  DIGITS.forEach((d, i) => out.push(...spriteAsm(`spr_digit${i + 1}`, d)));
  out.push('digit_sprites:', `        dw ${DIGITS.map((_, i) => `spr_digit${i + 1}`).join(',')}`);
  for (const [name, art] of HALVES) out.push(...spriteAsm(`spr_${name}`, art));
  out.push(...spriteAsm('spr_jar', JAR), ...spriteAsm('spr_pot', POT));
  for (const [name, rows] of [
    ['ptr_cross', POINTER_CROSS],
    ['ptr_box', POINTER_BOX],
  ] as const) {
    checkRows(name, rows);
    out.push(
      `${name}:`,
      `        dw ${name}_0,${name}_1`,
      `${name}_0:`,
      `        db ${xorShape(rows, 0).join(',')}`,
      `${name}_1:`,
      `        db ${xorShape(rows, 1).join(',')}`,
    );
  }
  return out.join('\n') + '\n';
}

/** The bar's icons as assembly (in bank 5). */
export function iconsAsm(): string {
  const out = ['; Generated by disks/bloblins/assets/sprites.ts', 'icons:'];
  for (const [, rows] of ICONS) {
    const bytes = iconBytes(rows);
    for (let i = 0; i < bytes.length; i += 24) out.push(`        db ${bytes.slice(i, i + 24).join(',')}`);
  }
  return out.join('\n') + '\n';
}
