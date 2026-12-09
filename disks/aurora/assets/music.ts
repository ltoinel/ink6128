/**
 * The music and the sound effects, written as assembly data for
 * src/music.asm (the player of Neon Heat). "Aurora" is an original tune in
 * E minor for the title screen: a pulsing bass, shimmering arpeggios, a slow
 * lead and light drums. The game itself plays only sound effects.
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

const INSTRUMENTS: Instrument[] = [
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

function noteNumber(name: string): number {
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
  // Shimmer: chords spelled by fast arpeggios, Em C G D.
  arps: '@minor e4/16 @major c4/16 g4/16 d4/16',
  arps2: '@minor e4/8 b4/8 @major c4/8 g4/8 g4/8 d5/8 d4/8 a4/8',
  // The lead: a slow call over the sky, then an answer.
  tune1: `@lead e5/6 g5/2 b5/8
          c6/6 b5/2 g5/8
          d6/6 b5/2 g5/4 a5/4
          f#5/12 r/4`,
  tune2: `@echo b5/2 a5/2 g5/2 e5/2 g5/2 a5/2 b5/4
          c6/2 b5/2 g5/2 e5/2 g5/2 c6/2 e6/4
          d6/2 b5/2 g5/2 d5/2 g5/2 b5/2 d6/4
          a5/2 f#5/2 d5/2 f#5/2 a5/4 d6/4`,
  // Bass: a pulse in eighths on the roots.
  bass: `@bass ${repeat('e2/2 e2/2 e3/2 e2/2', 2)} ${repeat('c2/2 c2/2 c3/2 c2/2', 2)} ${repeat('g2/2 g2/2 g3/2 g2/2', 2)} ${repeat('d2/2 d2/2 d3/2 d2/2', 2)}`,
  // Drums: a soft kick, snare on two and four, hats.
  hats: repeat('h/2 h/2 h/2 h/2', 4 * 4),
  beat: repeat('k/2 h/2 s/2 h/2', 2 * 4),
  fill: `${repeat('k/2 h/2 s/2 h/2', 2 * 3)} k/2 h/2 s/2 s/1 s/1 k/2 s/2 s/2 s/2`,
};

/** The three voices of the song: patterns in order, looped. */
const SONG: [string[], string[], string[]] = [
  ['arps', 'arps2', 'tune1', 'tune2', 'tune1', 'arps2'],
  ['bass', 'bass', 'bass', 'bass', 'bass', 'bass'],
  ['hats', 'beat', 'fill', 'beat', 'fill'],
];

/** One sound effect frame: tone period, noise period, volume, 1 tone / 2 noise. */
type Frame = [number, number, number, number];

const periodOf = (note: string): number =>
  Math.round(1_000_000 / (16 * 440 * 2 ** ((noteNumber(note) - 45) / 12)));

const SFX: Record<string, Frame[]> = {
  // The laser: a fast falling whine.
  laser: Array.from({ length: 6 }, (_, i): Frame => [40 + i * 14, 0, 13 - i, 1]),
  // A raider blown up: noise and a dropping tone.
  boom: Array.from({ length: 14 }, (_, i): Frame => [700 + i * 90, 10 + i, 15 - i, 3]),
  // The smart bomb: a long roar.
  bomb: Array.from({ length: 30 }, (_, i): Frame => [0, 31 - (i % 6), i < 20 ? 15 : 45 - i, 2]),
  // A colonist taken: a wail going up.
  grab: Array.from({ length: 18 }, (_, i): Frame => [Math.round(220 - i * 8 + 20 * Math.sin(i)), 0, 12, 1]),
  // A raider turned hunter: a warble.
  mutate: Array.from({ length: 20 }, (_, i): Frame => [i % 2 ? 90 : 140, 0, 13 - (i >> 2), 1]),
  // A colonist caught in the air, or set down.
  catch: ['g5', 'b5', 'd6'].flatMap((n): Frame[] => [
    [periodOf(n), 0, 13, 1],
    [periodOf(n), 0, 10, 1],
  ]),
  land: ['c6', 'e6', 'g6', 'c7'].flatMap((n): Frame[] => [
    [periodOf(n), 0, 13, 1],
    [periodOf(n), 0, 11, 1],
    [periodOf(n), 0, 9, 1],
  ]),
  // Hyperspace: a sweep up.
  hyper: Array.from({ length: 16 }, (_, i): Frame => [400 - i * 24, 0, 13, 1]),
  // A wave over.
  wave: ['e5', 'g5', 'b5', 'e6', 'g6', 'b6'].flatMap((n, k): Frame[] =>
    Array.from({ length: k === 5 ? 20 : 5 }, (_, i): Frame => [
      periodOf(n),
      0,
      Math.max(4, 14 - (k === 5 ? i >> 1 : i)),
      1,
    ]),
  ),
  // The ship lost.
  die: Array.from({ length: 40 }, (_, i): Frame => [300 + i * 40, 8 + (i >> 1), 15 - (i >> 2), 3]),
  // A raider arriving.
  spawn: Array.from({ length: 8 }, (_, i): Frame => [60 + i * 6, 0, 8 - i, 1]),
  // A raider's shot.
  shot: Array.from({ length: 4 }, (_, i): Frame => [120 + i * 30, 0, 10 - 2 * i, 1]),
};
const SFX_NAMES = Object.keys(SFX);

/** The music and effects as assembly source. */
export function musicAsm(): string {
  const lines: string[] = ['; Generated by disks/aurora/assets/music.ts', ''];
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
  lines.push('songs:', '        dw song_theme');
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
  ...Object.fromEntries(SFX_NAMES.map((n, i) => [`SFX_${n.toUpperCase()}`, i])),
};
