/**
 * The music and the sound effects, for the engine's player (disks/lib/asm/
 * music.asm, its data written by disks/lib/music.ts). "Aurora" is an original
 * tune in E minor for the title screen: a pulsing bass, shimmering arpeggios,
 * a slow lead and light drums. The game itself plays only sound effects.
 */
import {
  type Instrument,
  type Music,
  musicAsm as engineMusicAsm,
  musicConstants,
  periodOf,
  type SfxFrame,
} from '../../lib/music';

/** Frames per sixteenth note: 50 / 7 per second, about 107 beats a minute. */
const TICK = 7;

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

/** Drum sounds: instrument and the note it plays. */
const DRUMS: Record<string, [string, string]> = { k: ['kick', 'c3'], s: ['snare', 'g4'], h: ['hat', 'c7'] };

const repeat = (text: string, times: number): string => Array.from({ length: times }, () => text).join(' ');

/** The patterns of the song, by name: lengths in sixteenths. */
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

/** The title's song: the patterns of each voice in order, looped. */
const TITLE: [string[], string[], string[]] = [
  ['arps', 'arps2', 'tune1', 'tune2', 'tune1', 'arps2'],
  ['bass', 'bass', 'bass', 'bass', 'bass', 'bass'],
  ['hats', 'beat', 'fill', 'beat', 'fill'],
];

const SFX: Record<string, SfxFrame[]> = {
  // The laser: a fast falling whine.
  laser: Array.from({ length: 6 }, (_, i): SfxFrame => [40 + i * 14, 0, 13 - i, 1]),
  // A raider blown up: noise and a dropping tone.
  boom: Array.from({ length: 14 }, (_, i): SfxFrame => [700 + i * 90, 10 + i, 15 - i, 3]),
  // The smart bomb: a long roar.
  bomb: Array.from({ length: 30 }, (_, i): SfxFrame => [0, 31 - (i % 6), i < 20 ? 15 : 45 - i, 2]),
  // A colonist taken: a wail going up.
  grab: Array.from({ length: 18 }, (_, i): SfxFrame => [
    Math.round(220 - i * 8 + 20 * Math.sin(i)),
    0,
    12,
    1,
  ]),
  // A raider turned hunter: a warble.
  mutate: Array.from({ length: 20 }, (_, i): SfxFrame => [i % 2 ? 90 : 140, 0, 13 - (i >> 2), 1]),
  // A colonist caught in the air, or set down.
  catch: ['g5', 'b5', 'd6'].flatMap((n): SfxFrame[] => [
    [periodOf(n), 0, 13, 1],
    [periodOf(n), 0, 10, 1],
  ]),
  land: ['c6', 'e6', 'g6', 'c7'].flatMap((n): SfxFrame[] => [
    [periodOf(n), 0, 13, 1],
    [periodOf(n), 0, 11, 1],
    [periodOf(n), 0, 9, 1],
  ]),
  // Hyperspace: a sweep up.
  hyper: Array.from({ length: 16 }, (_, i): SfxFrame => [400 - i * 24, 0, 13, 1]),
  // A wave over.
  wave: ['e5', 'g5', 'b5', 'e6', 'g6', 'b6'].flatMap((n, k): SfxFrame[] =>
    Array.from({ length: k === 5 ? 20 : 5 }, (_, i): SfxFrame => [
      periodOf(n),
      0,
      Math.max(4, 14 - (k === 5 ? i >> 1 : i)),
      1,
    ]),
  ),
  // The ship lost.
  die: Array.from({ length: 40 }, (_, i): SfxFrame => [300 + i * 40, 8 + (i >> 1), 15 - (i >> 2), 3]),
  // A raider arriving.
  spawn: Array.from({ length: 8 }, (_, i): SfxFrame => [60 + i * 6, 0, 8 - i, 1]),
  // A raider's shot.
  shot: Array.from({ length: 4 }, (_, i): SfxFrame => [120 + i * 30, 0, 10 - 2 * i, 1]),
};

/** The game's music and effects. */
export const MUSIC: Music = {
  tick: TICK,
  instruments: INSTRUMENTS,
  drums: DRUMS,
  patterns: PATTERNS,
  songs: { title: TITLE },
  sfx: SFX,
};

/** The music and effects as assembly source. */
export const musicAsm = (): string => engineMusicAsm(MUSIC, '; Generated by disks/aurora/assets/music.ts');

/** MUSIC_TITLE and SFX_<NAME>. */
export const MUSIC_CONSTANTS = musicConstants(MUSIC);
