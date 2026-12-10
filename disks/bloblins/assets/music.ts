/**
 * The music and the sound effects, written as assembly data for
 * src/music.asm (the player of Neon Heat and Aurora Rescue). Two original
 * tunes: "Jelly Jaunt", a bouncy march in F major for the title, and
 * "Wobble Walk", a lighter loop in C major for the levels. The third voice
 * carries the drums, and the sound effects take it over while they play.
 */

/** Frames per sixteenth note: 50 / 6 per second, 125 beats a minute. */
const TICK = 6;
const NOTES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
const REST = 96;

interface Instrument {
  name: string;
  flags: number; // 1 tone, 2 noise, 4 pitch drop
  noise?: number;
  slide?: number;
  env: number[];
  arp?: number[];
}

const INSTRUMENTS: Instrument[] = [
  // a plucked, rubbery lead: loud at once, then a quick fall and a long tail
  { name: 'pluck', flags: 1, env: [14, 12, 11, 10, 9, 9, 8, 8, 7, 7, 6, 6, 5] },
  { name: 'bass', flags: 1, env: [15, 13, 11, 9, 7, 5, 3, 1, 0] },
  { name: 'soft', flags: 1, env: [9, 11, 12, 11, 10, 10, 9, 9, 8, 8, 7] },
  {
    name: 'bright',
    flags: 1,
    env: [10, 11, 10, 9, 9, 8, 8, 7, 7, 6],
    arp: [0, 4, 7, 12, 7, 4],
  },
  {
    name: 'dark',
    flags: 1,
    env: [10, 11, 10, 9, 9, 8, 8, 7, 7, 6],
    arp: [0, 3, 7, 12, 7, 3],
  },
  { name: 'kick', flags: 5, slide: 24, env: [15, 14, 12, 9, 6, 3, 0] },
  { name: 'snare', flags: 3, noise: 9, env: [13, 11, 9, 7, 5, 3, 1, 0] },
  { name: 'hat', flags: 2, noise: 2, env: [8, 5, 2, 0] },
];
const INSTRUMENT = Object.fromEntries(INSTRUMENTS.map((ins, i) => [ins.name, i]));

/** Drum sounds: instrument and the note it plays. */
const DRUMS: Record<string, [string, string]> = { k: ['kick', 'c3'], s: ['snare', 'g4'], h: ['hat', 'c7'] };

export function noteNumber(name: string): number {
  const m = /^([a-g]#?)(\d)$/.exec(name);
  if (!m) throw new Error(`Bad note ${name}`);
  return NOTES.indexOf(m[1]) + (Number(m[2]) - 1) * 12;
}

/**
 * A pattern in text: "@pluck" picks an instrument, "a4/4" is A4 for four
 * sixteenths, "r/2" a rest, "k/2" "s/2" "h/2" drums.
 */
export function pattern(text: string): { bytes: number[]; sixteenths: number } {
  const bytes: number[] = [];
  let sixteenths = 0;
  let instrument = -1;
  for (const token of text.trim().split(/\s+/)) {
    if (token.startsWith('@')) {
      const found = INSTRUMENT[token.slice(1)] as number | undefined;
      if (found === undefined) throw new Error(`Unknown instrument ${token}`);
      instrument = found;
      bytes.push(128 + instrument);
      continue;
    }
    const [what, length] = token.split('/');
    const n = Number(length);
    sixteenths += n;
    const frames = n * TICK;
    if (!Number.isInteger(n) || frames < 1 || frames > 255) throw new Error(`Bad length in "${token}"`);
    if (what === 'r') {
      bytes.push(REST, frames);
      continue;
    }
    const drum = DRUMS[what] as [string, string] | undefined;
    if (drum) {
      if (INSTRUMENT[drum[0]] !== instrument) {
        instrument = INSTRUMENT[drum[0]];
        bytes.push(128 + instrument);
      }
      bytes.push(noteNumber(drum[1]), frames);
    } else bytes.push(noteNumber(what), frames);
  }
  return { bytes, sixteenths };
}

const BAR = 16;
const repeat = (text: string, times: number): string => Array.from({ length: times }, () => text).join(' ');
/** Oom-pah: the root and the fifth on the beats, rests between. */
const oompah = (root: string, fifth: string): string => repeat(`${root}/2 r/2 ${fifth}/2 r/2`, 2);

/** The patterns of the songs, by name. */
const PATTERNS: Record<string, string> = {
  // Jelly Jaunt: a call that climbs and wobbles back, then its answer.
  jauntA: `@pluck c5/2 f5/2 a5/2 f5/2 c6/4 a5/4
           a#5/2 g5/2 e5/2 g5/2 c6/4 r/4
           d5/2 f5/2 a#5/2 f5/2 d6/4 a#5/4
           c6/2 a5/2 g5/2 e5/2 f5/6 r/2`,
  jauntB: `@pluck a5/2 a5/2 a#5/2 c6/2 d6/4 c6/4
           a#5/2 a5/2 g5/2 a5/2 f5/8
           g5/2 a5/2 a#5/2 g5/2 e5/4 c5/4
           f5/4 a5/4 f5/4 r/4`,
  jauntBassA: `@bass ${oompah('f2', 'c3')} ${oompah('c2', 'g2')} ${oompah('a#1', 'f2')} c2/2 r/2 g2/2 r/2 f2/2 r/2 c3/2 r/2`,
  jauntBassB: `@bass ${oompah('f2', 'c3')} a#1/2 r/2 f2/2 r/2 f2/2 r/2 c3/2 r/2 ${oompah('c2', 'g2')} ${oompah('f2', 'c3')}`,
  jauntDrums: repeat('k/4 h/2 h/2 s/4 h/2 h/2', 4),
  jauntFill: `${repeat('k/4 h/2 h/2 s/4 h/2 h/2', 3)} k/2 k/2 s/2 s/2 s/2 s/2 s/2 s/2`,
  // Wobble Walk: a gentle tune, then arpeggios of A minor, F, C and G.
  walkA: `@soft e5/4 g5/2 e5/2 d5/4 c5/4
          d5/2 e5/2 g5/4 a5/6 r/2
          g5/4 e5/2 c5/2 d5/4 e5/4
          d5/2 c5/2 a4/4 c5/6 r/2`,
  walkB: '@dark a4/16 @bright f4/16 c5/16 g4/16',
  walkBassA: `@bass c2/4 g2/4 c3/4 g2/4 f2/4 c3/4 f2/4 a2/4 c2/4 g2/4 c3/4 g2/4 g2/4 d3/4 g2/4 b2/4`,
  walkBassB: `@bass a1/4 e2/4 a2/4 e2/4 f1/4 c2/4 f2/4 c2/4 c2/4 g2/4 c3/4 g2/4 g1/4 d2/4 g2/4 d2/4`,
  walkDrums: repeat('k/4 h/4 s/4 h/4', 4),
};

/** The three voices of each song: patterns in order, looped. */
const SONGS: Record<string, [string[], string[], string[]]> = {
  title: [
    ['jauntA', 'jauntB', 'jauntA', 'jauntB'],
    ['jauntBassA', 'jauntBassB', 'jauntBassA', 'jauntBassB'],
    ['jauntDrums', 'jauntDrums', 'jauntDrums', 'jauntFill'],
  ],
  level: [
    ['walkA', 'walkB', 'walkA', 'walkB'],
    ['walkBassA', 'walkBassB', 'walkBassA', 'walkBassB'],
    ['walkDrums', 'walkDrums', 'walkDrums', 'walkDrums'],
  ],
};

/** One sound effect frame: tone period, noise period, volume, 1 tone / 2 noise. */
type Frame = [number, number, number, number];

const periodOf = (note: string): number =>
  Math.round(1_000_000 / (16 * 440 * 2 ** ((noteNumber(note) - 45) / 12)));

export const SFX: Record<string, Frame[]> = {
  // A blob out of the jar: a drop of water, high and falling.
  drop: Array.from({ length: 5 }, (_, i): Frame => [60 + i * 22, 0, 12 - i * 2, 1]),
  // A button: a short tick.
  select: [
    [40, 0, 11, 1],
    [30, 0, 6, 1],
  ],
  // A role given: a rubbery boing, down then up.
  assign: Array.from({ length: 8 }, (_, i): Frame => [
    Math.round(180 + 60 * Math.sin(i * 0.9)),
    0,
    13 - i,
    1,
  ]),
  // A fall from too high: a wet slap.
  splat: Array.from({ length: 9 }, (_, i): Frame => [300 + i * 40, 6 + i, 15 - i, 3]),
  // A split: a pop.
  pop: Array.from({ length: 7 }, (_, i): Frame => [90 + i * 50, 3 + i * 2, 15 - 2 * i, 3]),
  // Home in the pot: a glup going up.
  home: ['e6', 'g6', 'c7'].flatMap((n): Frame[] => [
    [periodOf(n), 0, 12, 1],
    [periodOf(n), 0, 8, 1],
  ]),
  // Into the hot syrup: a hiss.
  fizz: Array.from({ length: 14 }, (_, i): Frame => [0, 1 + (i % 3), 12 - Math.floor(i * 0.8), 2]),
  // A bridge starts: a stretch going up.
  stretch: Array.from({ length: 10 }, (_, i): Frame => [260 - i * 18, 0, 10, 1]),
  // A level won.
  win: ['c6', 'e6', 'g6', 'c7', 'g6', 'c7'].flatMap((n, k): Frame[] =>
    Array.from({ length: k === 5 ? 24 : 6 }, (_, i): Frame => [
      periodOf(n),
      0,
      Math.max(3, 14 - (k === 5 ? i >> 1 : i)),
      1,
    ]),
  ),
  // A level lost.
  lose: ['g5', 'f5', 'd#5', 'd5'].flatMap((n, k): Frame[] =>
    Array.from({ length: k === 3 ? 30 : 10 }, (_, i): Frame => [
      periodOf(n) + (k === 3 ? (i & 2) * 3 : 0),
      0,
      Math.max(2, 13 - (i >> 1)),
      1,
    ]),
  ),
};
const SFX_NAMES = Object.keys(SFX);

/** The music and effects as assembly source. */
export function musicAsm(): string {
  const lines: string[] = ['; Generated by disks/bloblins/assets/music.ts', ''];
  const db = (bytes: number[]): string[] => {
    const out: string[] = [];
    for (let i = 0; i < bytes.length; i += 16) out.push(`        db ${bytes.slice(i, i + 16).join(',')}`);
    return out;
  };
  // Note periods for the AY at 1 MHz, C1 to B8.
  lines.push('note_periods:');
  const periods: number[] = [];
  for (let n = 0; n < 96; n++) {
    const p = Math.min(4095, Math.round(1_000_000 / (16 * 440 * 2 ** ((n - 45) / 12))));
    periods.push(p & 0xff, p >> 8);
  }
  lines.push(...db(periods));
  lines.push('instruments:');
  for (const ins of INSTRUMENTS) {
    lines.push(`        db ${ins.flags},${ins.noise ?? 0},${ins.slide ?? 0}`);
    lines.push(`        dw env_${ins.name},${ins.arp ? `arp_${ins.name}` : 0}`);
  }
  for (const ins of INSTRUMENTS) {
    lines.push(`env_${ins.name}:`, ...db([...ins.env, 255]));
    if (ins.arp) lines.push(`arp_${ins.name}:`, ...db([...ins.arp, 128]));
  }
  for (const [name, text] of Object.entries(PATTERNS)) {
    const p = pattern(text);
    if (p.sixteenths % BAR) throw new Error(`Pattern ${name} is ${p.sixteenths} sixteenths long`);
    lines.push(`pat_${name}:`, ...db([...p.bytes, 251]));
  }
  for (const [song, voices] of Object.entries(SONGS)) {
    const lengths = voices.map((voice) =>
      voice.reduce((sum, name) => sum + pattern(PATTERNS[name]).sixteenths, 0),
    );
    if (new Set(lengths).size !== 1)
      throw new Error(`${song}: voices of different lengths: ${lengths.join(', ')}`);
    voices.forEach((voice, v) => {
      lines.push(`${song}_voice${v}:`);
      for (const name of voice) lines.push(`        db 250`, `        dw pat_${name}`);
      lines.push(`        db 252`, `        dw ${song}_voice${v}`);
    });
    lines.push(`song_${song}:`, `        dw ${song}_voice0,${song}_voice1,${song}_voice2`);
  }
  lines.push(
    'songs:',
    `        dw ${Object.keys(SONGS)
      .map((s) => `song_${s}`)
      .join(',')}`,
  );
  lines.push('sfx_table:', `        dw ${SFX_NAMES.map((n) => `fx_${n}`).join(',')}`);
  for (const [name, frames] of Object.entries(SFX)) {
    const bytes = frames.flatMap(([period, noise, volume, mix]) => {
      const p = Math.max(0, Math.min(4095, period));
      return [
        (p & 0xff) === 255 ? 254 : p & 0xff,
        p >> 8,
        noise & 31,
        Math.max(0, Math.min(15, volume)),
        mix,
      ];
    });
    lines.push(`fx_${name}:`, ...db([...bytes, 255]));
  }
  return lines.join('\n') + '\n';
}

export const MUSIC_CONSTANTS = {
  MUSIC_TITLE: 0,
  MUSIC_LEVEL: 1,
  ...Object.fromEntries(SFX_NAMES.map((n, i) => [`SFX_${n.toUpperCase()}`, i])),
};
