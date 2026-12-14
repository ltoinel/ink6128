import { describe, expect, it } from 'vitest';
import { TapeDeck } from '../src/tape/tape';
import { parseTzx } from '../src/tape/tzx';

const word = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff];
const triple = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff, v >> 16];
const dword = (v: number): number[] => [...word(v & 0xffff), ...word(v >>> 16)];
const tzx = (...blocks: number[][]): Uint8Array =>
  Uint8Array.from([...Array.from('ZXTape!', (c) => c.charCodeAt(0)), 0x1a, 1, 20, ...blocks.flat()]);
/** TZX T-states (3.5 MHz) to CPC T-states (4 MHz). */
const cpc = (t: number): number => Math.round((t * 4) / 3.5);

describe('TZX / CDT parser', () => {
  it('rejects files that are not tapes', () => {
    expect(() => parseTzx(new Uint8Array(20))).toThrow(/Not a tape image/);
  });

  it('skips unknown blocks by their 32-bit length, and the deprecated emulation info and snapshot', () => {
    const image = parseTzx(
      tzx(
        [0x34, 1, 2, 3, 4, 5, 6, 7, 8],
        [0x40, 0, ...triple(3), 0x12, 0x12, 0x12],
        [0x4b, ...dword(5), 0x12, 0x12, 0x12, 0x12, 0x12],
        [0x12, ...word(100), ...word(1)],
      ),
    );
    expect(Array.from(image.durations)).toEqual([cpc(100)]);
    expect(image.skippedBlocks).toEqual([0x4b]);
    // A block cut short ends the tape without an error.
    expect(parseTzx(tzx([0x99])).skippedBlocks).toEqual([0x99]);
  });

  it('plays turbo data blocks: pilot, sync, two pulses per bit, then a pause', () => {
    const image = parseTzx(
      tzx([
        0x11,
        ...word(2000),
        ...word(600),
        ...word(700),
        ...word(800),
        ...word(1600),
        ...word(3),
        2,
        ...word(1),
        ...triple(1),
        0b10_000000,
      ]),
    );
    expect(Array.from(image.durations)).toEqual([
      cpc(2000),
      cpc(2000),
      cpc(2000),
      cpc(600),
      cpc(700),
      cpc(1600),
      cpc(1600),
      cpc(800),
      cpc(800),
      4000,
    ]);
    expect(Array.from(image.levels)).toEqual([0, 1, 0, 1, 0, 1, 0, 1, 0, 1]);
    expect(image.blockStarts).toEqual([0]);
  });

  it('uses the ROM timings for standard data blocks', () => {
    const header = parseTzx(tzx([0x10, ...word(0), ...word(1), 0x00]));
    expect(header.durations.length).toBe(8063 + 2 + 16);
    const data = parseTzx(tzx([0x10, ...word(0), ...word(1), 0xff]));
    expect(data.durations.length).toBe(3223 + 2 + 16);
    expect(data.durations[0]).toBe(cpc(2168));
  });

  it('plays tones, pulse sequences and pure data', () => {
    const image = parseTzx(
      tzx(
        [0x12, ...word(100), ...word(2)],
        [0x13, 2, ...word(300), ...word(400)],
        [0x14, ...word(500), ...word(1000), 1, ...word(0), ...triple(1), 0x80],
      ),
    );
    expect(Array.from(image.durations)).toEqual([
      cpc(100),
      cpc(100),
      cpc(300),
      cpc(400),
      cpc(1000),
      cpc(1000),
    ]);
  });

  it('turns direct recordings into levels', () => {
    const image = parseTzx(tzx([0x15, ...word(350), ...word(0), 4, ...triple(1), 0b1010_0000]));
    expect(Array.from(image.levels)).toEqual([1, 0, 1, 0]);
    expect(image.durations[0]).toBe(400);
  });

  it('makes one segment of each run of equal samples, and keeps the last level after the block', () => {
    // 1 1 0 0 0 1 1 1, then a pulse: TZX 1.20 says the current level stays the last sample's.
    const image = parseTzx(
      tzx([0x15, ...word(350), ...word(0), 8, ...triple(1), 0b1100_0111], [0x12, ...word(350), ...word(2)]),
    );
    expect(Array.from(image.levels)).toEqual([1, 0, 1, 1, 0]);
    expect(Array.from(image.durations)).toEqual([800, 1200, 1200, 400, 400]);
  });

  it('reads a direct recording of several minutes', () => {
    // 2.5 MB sampled at 44.1 kHz (79 T-states): about 7.5 minutes, a level change every byte.
    const samples = Array.from({ length: 2_500_000 }, (_, i) => (i & 1 ? 0x00 : 0xff));
    const image = parseTzx(tzx([0x15, ...word(79), ...word(0), 8, ...triple(samples.length), ...samples]));
    expect(image.durations.length).toBe(samples.length);
    // Rounded from the block's start: the total does not drift.
    const total = image.durations.reduce((sum, d) => sum + d, 0);
    expect(total).toBe(Math.round(samples.length * 8 * ((79 * 4_000_000) / 3_500_000)));
  });

  it('plays CSW recordings: pulse lengths in samples, a 0 byte before a long one', () => {
    const csw = (compression: number, rate: number, data: number[], pause = 0): number[] => [
      0x18,
      ...dword(10 + data.length),
      ...word(pause),
      ...triple(rate),
      compression,
      ...dword(0),
      ...data,
    ];
    const image = parseTzx(
      tzx(csw(1, 3_000_000, [1, 1, 1, 0, ...dword(70_000)]), [0x12, ...word(350), ...word(1)]),
    );
    // At 3 MHz a sample is 4/3 CPC T-states, rounded from the block's start: 1, 3, 4.
    expect(Array.from(image.durations)).toEqual([1, 2, 1, Math.round((70_003 * 4) / 3) - 4, 400]);
    // The pulse after the block goes on at the last level played (TZX 1.20).
    expect(Array.from(image.levels)).toEqual([0, 1, 0, 1, 1]);
    expect(image.skippedBlocks).toEqual([]);
    // Z-RLE (zlib) is not inflated: the block is skipped and listed, its pause still plays.
    const zrle = parseTzx(tzx(csw(2, 44_100, [0x78, 0x9c], 1)));
    expect(zrle.skippedBlocks).toEqual([0x18]);
    expect(Array.from(zrle.durations)).toEqual([4000]);
  });

  it('plays the blocks between a loop start and end the given number of times', () => {
    const tone = [0x12, ...word(100), ...word(1)];
    const loop = (times: number): number[] => [0x24, ...word(times)];
    const image = parseTzx(tzx(loop(3), tone, [0x25], tone, [0x25]));
    expect(image.durations.length).toBe(4);
    expect(Array.from(image.levels)).toEqual([0, 1, 0, 1]);
  });

  it('plays generalized data: pilot runs of symbols, then data symbols of NB bits', () => {
    const symbol = (flags: number, ...pulses: number[]): number[] => [flags, ...pulses.flatMap(word)];
    const body = [
      ...word(1), // pause
      ...dword(2), // TOTP
      2, // NPP
      2, // ASP
      ...dword(3), // TOTD
      2, // NPD
      2, // ASD: NB = 1
      ...symbol(0, 350, 0), // a single pulse, ended by a zero-length one
      ...symbol(0, 700, 1050),
      0,
      ...word(3), // symbol 0 three times
      1,
      ...word(1),
      ...symbol(0, 1400, 1400),
      ...symbol(3, 1750, 0), // forced high
      0b010_00000,
    ];
    const image = parseTzx(tzx([0x19, ...dword(body.length), ...body]));
    expect(Array.from(image.durations)).toEqual([
      400, 400, 400, 800, 1200, 1600, 1600, 2000, 1600, 1600, 4000,
    ]);
    expect(Array.from(image.levels)).toEqual([0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0]);
    expect(image.blockStarts).toEqual([0]);
  });

  it('starts each generalized data symbol at the level its flags give', () => {
    const body = [
      ...word(0),
      ...dword(0),
      0,
      0,
      ...dword(4),
      1,
      4, // ASD: NB = 2
      0, // edge
      ...word(350),
      1, // no edge: the previous pulse goes on
      ...word(350),
      2, // forced low
      ...word(350),
      3, // forced high
      ...word(350),
      0b00_01_10_11,
    ];
    const image = parseTzx(tzx([0x19, ...dword(body.length), ...body]));
    expect(Array.from(image.levels)).toEqual([0, 0, 0, 1]);
    // A block whose tables do not fit in its length is skipped and listed.
    const damaged = parseTzx(tzx([0x19, ...dword(4), ...body.slice(0, 4)], [0x12, ...word(100), ...word(1)]));
    expect(damaged.skippedBlocks).toEqual([0x19]);
    expect(Array.from(damaged.durations)).toEqual([cpc(100)]);
  });

  it('reads zero-length tones without time, keeping their flips', () => {
    const image = parseTzx(tzx([0x12, ...word(0), ...word(3)], [0x12, ...word(350), ...word(1)]));
    expect(Array.from(image.levels)).toEqual([1]);
    expect(Array.from(image.durations)).toEqual([400]);
  });

  it('reads a tape of zero-length tones and pilots quickly', () => {
    // 20,000 zero-length tones of 65535 pulses: 100 KB that once took over a second.
    const tones = Array.from({ length: 20_000 }, () => [0x12, 0, 0, 0xff, 0xff]);
    const start = performance.now();
    expect(parseTzx(tzx(...tones)).durations.length).toBe(0);
    // Zero-length pilots of turbo blocks.
    const pilots = Array.from({ length: 20_000 }, () => [
      0x11,
      ...new Array<number>(10).fill(0),
      0xff,
      0xff,
      8,
      0,
      0,
      0,
      0,
      0,
    ]);
    expect(parseTzx(tzx(...pilots)).durations.length).toBe(0);
    expect(performance.now() - start).toBeLessThan(500);
  });

  it(
    'refuses a tape whose loops ask for billions of steps, after a bounded amount of work',
    () => {
      // Without the bound on the reader's work, this would run for hours: the test would time out.
      // Loops of 65535 repetitions around 255 zero-length pulses: billions of steps asked.
      const loop = [0x24, 0xff, 0xff, 0x13, 255, ...new Array<number>(510).fill(0), 0x25];
      expect(() => parseTzx(tzx(...Array.from({ length: 100 }, () => loop)))).toThrow(/Tape too long/);
      // Loops around a block that plays nothing.
      expect(() =>
        parseTzx(tzx(...Array.from({ length: 1000 }, () => [0x24, 0xff, 0xff, 0x22, 0x25]))),
      ).toThrow(/Tape too long/);
    },
    // A fraction of a second each, several times longer when coverage is measured.
    30_000,
  );

  it('handles pauses, signal level and the blocks that carry no signal', () => {
    const text = (id: number, ...body: number[]): number[] => [id, ...body];
    const image = parseTzx(
      tzx(
        text(0x30, 2, 65, 66),
        text(0x21, 1, 65),
        text(0x22),
        text(0x24, ...word(3)),
        text(0x25),
        text(0x31, 5, 1, 65),
        text(0x32, ...word(1), 0),
        text(0x33, 1, 0, 0, 0),
        text(0x35, ...new Array<number>(16).fill(65), 1, 0, 0, 0, 0),
        text(0x5a, ...new Array<number>(9).fill(0)),
        text(0x2a, 0, 0, 0, 0),
        text(0x23, ...word(0)),
        text(0x26, ...word(1), ...word(0)),
        text(0x27),
        text(0x28, ...word(1), 0),
        text(0x19, 1, 0, 0, 0, 0),
        text(0x2b, 1, 0, 0, 0, 1),
        text(0x12, ...word(100), ...word(1)),
        text(0x20, ...word(0)),
      ),
    );
    expect(Array.from(image.levels)).toEqual([1, 0]);
    expect(Array.from(image.durations)).toEqual([cpc(100), 4000]);
    // The generalized data block is too short for its tables: skipped, and said.
    expect(image.skippedBlocks).toEqual([0x19]);
  });
});

describe('Tape deck', () => {
  const image = parseTzx(tzx([0x12, ...word(350), ...word(4)])); // 4 pulses of 400 CPC T-states (100 µs)

  it('plays only while PLAY is pressed and the motor runs', () => {
    const deck = new TapeDeck();
    expect(deck.level).toBe(false);
    deck.advance(10);
    deck.insert(image);
    expect(deck.loaded).toBe(true);
    deck.advance(150);
    expect(deck.progress).toBe(0); // not playing
    deck.playing = true;
    deck.advance(150);
    expect(deck.progress).toBe(0); // motor off
    deck.motorOn = true;
    expect(deck.level).toBe(false);
    deck.advance(150);
    expect(deck.level).toBe(true);
    expect(deck.progress).toBe(0.25);
  });

  it('stops at the end of the tape and rewinds', () => {
    const deck = new TapeDeck();
    deck.insert(image);
    deck.playing = deck.motorOn = true;
    deck.advance(1000);
    expect(deck.atEnd).toBe(true);
    expect(deck.playing).toBe(false);
    expect(deck.level).toBe(false);
    expect(deck.progress).toBe(1);
    deck.rewind();
    expect(deck.progress).toBe(0);
    deck.insert(undefined);
    expect(deck.progress).toBe(0);
    expect(deck.atEnd).toBe(true);
  });
});
