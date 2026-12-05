/**
 * The music and the sound effects, written as assembly data for
 * src/music.asm. "Neon Heat" is an original synthwave tune in A minor:
 * octave bass, chord arpeggios, a lead melody and a drum machine.
 */

/** Frames per sixteenth note: 50 / 7 per second, about 107 beats a minute. */
const TICK = 7;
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

export const INSTRUMENTS: Instrument[] = [
  { name: 'lead', flags: 1, env: [13, 14, 13, 12, 11, 11, 10, 10, 9, 9, 9, 8, 8, 8, 7] },
  { name: 'bass', flags: 1, env: [15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2] },
  {
    name: 'minor',
    flags: 1,
    env: [11, 12, 11, 10, 10, 9, 9, 9, 8, 8, 8, 7],
    arp: [0, 0, 3, 3, 7, 7, 12, 12],
  },
  {
    name: 'major',
    flags: 1,
    env: [11, 12, 11, 10, 10, 9, 9, 9, 8, 8, 8, 7],
    arp: [0, 0, 4, 4, 7, 7, 12, 12],
  },
  { name: 'kick', flags: 5, slide: 30, env: [15, 15, 13, 11, 8, 5, 2, 0] },
  { name: 'snare', flags: 3, noise: 7, env: [14, 13, 11, 9, 7, 5, 3, 1, 0] },
  { name: 'hat', flags: 2, noise: 1, env: [9, 6, 3, 0] },
  { name: 'echo', flags: 1, env: [12, 10, 8, 10, 9, 7, 8, 7, 6, 7, 6, 5, 6, 5, 4] },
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
 * A pattern in text: "@lead" picks an instrument, "a4/4" is A4 for four
 * sixteenths, "r/2" a rest, "k/2" "s/2" "h/2" drums.
 */
function pattern(text: string): { bytes: number[]; sixteenths: number } {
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

/** The patterns of the song, by name. */
const PATTERNS: Record<string, string> = {
  // Lead: chords spelled by arpeggios, then the tune.
  arps: '@minor a4/16 @major f4/16 c5/16 g4/16',
  arps2: '@minor a4/8 e5/8 @major f4/8 c5/8 c5/8 g5/8 g4/8 d5/8',
  tune1: `@lead a4/4 c5/2 e5/4 d5/2 c5/2 b4/2
          a4/4 c5/2 f5/4 e5/2 c5/2 a4/2
          g4/4 c5/2 e5/4 g5/2 e5/2 c5/2
          d5/4 b4/2 g4/4 a4/2 b4/2 d5/2`,
  tune2: `@lead e5/6 d5/2 c5/4 a4/4
          f5/6 e5/2 c5/4 a4/4
          g5/6 e5/2 c5/4 e5/4
          d5/8 b4/4 g4/4`,
  tune3: `@echo a5/2 g5/2 e5/2 a5/2 g5/2 e5/2 c5/2 e5/2
          f5/2 e5/2 c5/2 f5/2 e5/2 c5/2 a4/2 c5/2
          e5/2 g5/2 c6/4 b5/2 g5/2 e5/4
          d5/2 g5/2 b5/4 a5/2 g5/2 d5/4`,
  // Bass: octaves in eighths, on the roots.
  bass: `@bass ${repeat('a2/2 a3/2', 4)} ${repeat('f2/2 f3/2', 4)} ${repeat('c3/2 c4/2', 4)} ${repeat('g2/2 g3/2', 4)}`,
  // Drums: kick and snare on the beats, hats in between.
  hats: repeat('h/2 h/2 h/2 h/2', 4 * 4),
  beat: repeat('k/2 h/2 s/2 h/2', 2 * 4),
  fill: `${repeat('k/2 h/2 s/2 h/2', 2 * 3)} k/2 h/2 s/2 s/1 s/1 k/2 s/2 s/2 s/2`,
};

/** The three voices of the song: patterns in order, looped. */
const SONG: [string[], string[], string[]] = [
  ['arps', 'arps2', 'tune1', 'tune2', 'tune3', 'tune2'],
  ['bass', 'bass', 'bass', 'bass', 'bass', 'bass'],
  ['hats', 'beat', 'fill', 'beat', 'fill'],
];

/** One sound effect frame: tone period, noise period, volume, 1 tone / 2 noise. */
type Frame = [number, number, number, number];

const periodOf = (note: string): number =>
  Math.round(1_000_000 / (16 * 440 * 2 ** ((noteNumber(note) - 45) / 12)));

const SFX: Record<string, Frame[]> = {
  door: [
    [0, 14, 13, 2],
    [0, 18, 9, 2],
    [900, 0, 10, 1],
    [900, 0, 6, 1],
    [0, 20, 4, 2],
  ],
  scream: Array.from({ length: 16 }, (_, i): Frame => [
    Math.round(70 + 40 * Math.abs(Math.sin(i / 2.5))),
    0,
    13 - (i >> 1),
    1,
  ]),
  crash: Array.from({ length: 16 }, (_, i): Frame => [1200 + i * 80, 12 + i, 15 - Math.floor(i * 0.9), 3]),
  hit: Array.from({ length: 8 }, (_, i): Frame => [600 + i * 120, 20, 14 - i * 2, 3]),
  horn: Array.from({ length: 14 }, (_, i): Frame => [i % 2 ? 240 : 200, 0, 13, 1]),
  siren: Array.from({ length: 40 }, (_, i): Frame => [Math.floor(i / 10) % 2 ? 90 : 120, 0, 11, 1]),
  pickup: ['c6', 'e6', 'g6', 'c7'].flatMap((n): Frame[] => [
    [periodOf(n), 0, 13, 1],
    [periodOf(n), 0, 11, 1],
    [periodOf(n), 0, 9, 1],
  ]),
  objective: ['g5', 'c6'].flatMap((n): Frame[] =>
    Array.from({ length: 5 }, (_, i): Frame => [periodOf(n), 0, 13 - i, 1]),
  ),
  passed: ['c5', 'e5', 'g5', 'c6', 'e6', 'g6'].flatMap((n, k): Frame[] =>
    Array.from({ length: k === 5 ? 20 : 5 }, (_, i): Frame => [
      periodOf(n),
      0,
      Math.max(4, 14 - (k === 5 ? i >> 1 : i)),
      1,
    ]),
  ),
  brief: ['e5', 'a5'].flatMap((n): Frame[] =>
    Array.from({ length: 6 }, (_, i): Frame => [periodOf(n), 0, 11 - i, 1]),
  ),
  spray: Array.from({ length: 30 }, (_, i): Frame => [0, 1 + (i % 3), i < 25 ? 11 : 30 - i, 2]),
};
export const SFX_NAMES = Object.keys(SFX);

/** The music and effects as assembly source. */
export function musicAsm(): string {
  const lines: string[] = ['; Generated by games/neonheat/assets/music.ts', ''];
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
  const lengths = SONG.map((voice) =>
    voice.reduce((sum, name) => sum + pattern(PATTERNS[name]).sixteenths, 0),
  );
  if (new Set(lengths).size !== 1) throw new Error(`Voices of different lengths: ${lengths.join(', ')}`);
  SONG.forEach((voice, v) => {
    lines.push(`voice${v}:`);
    for (const name of voice) lines.push(`        db 250`, `        dw pat_${name}`);
    lines.push(`        db 252`, `        dw voice${v}`);
  });
  lines.push('song_theme:', '        dw voice0,voice1,voice2');
  lines.push('songs:', '        dw song_theme,song_theme');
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
  MUSIC_RADIO: 1,
  ...Object.fromEntries(SFX_NAMES.map((n, i) => [`SFX_${n.toUpperCase()}`, i])),
};
