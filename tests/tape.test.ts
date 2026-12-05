import { describe, expect, it } from 'vitest';
import { TapeDeck } from '../src/tape/tape';
import { parseTzx } from '../src/tape/tzx';

const word = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff];
const triple = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff, v >> 16];
const tzx = (...blocks: number[][]): Uint8Array =>
  Uint8Array.from([...Array.from('ZXTape!', (c) => c.charCodeAt(0)), 0x1a, 1, 20, ...blocks.flat()]);
/** TZX T-states (3.5 MHz) to CPC T-states (4 MHz). */
const cpc = (t: number): number => Math.round((t * 4) / 3.5);

describe('TZX / CDT parser', () => {
  it('rejects files that are not tapes, and unknown blocks', () => {
    expect(() => parseTzx(new Uint8Array(20))).toThrow(/Not a tape image/);
    expect(() => parseTzx(tzx([0x99]))).toThrow(/Unsupported tape block &99/);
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
