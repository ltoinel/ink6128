import { beforeEach, describe, expect, it } from 'vitest';
import { KeyboardMatrix } from '../src/cpc/keyboard';
import { Psg } from '../src/cpc/psg';

const TONE_A_LOW = 0;
const TONE_A_HIGH = 1;
const TONE_B_LOW = 2;
const NOISE = 6;
const MIXER = 7;
const AMPLITUDE_A = 8;
const AMPLITUDE_B = 9;
const AMPLITUDE_C = 10;
const ENVELOPE_LOW = 11;
const ENVELOPE_SHAPE = 13;
const USE_ENVELOPE = 0x10;

/** Mixer value enabling only the tone of the given channels. */
const tonesOnly = (...channels: number[]): number => 0x3f & ~channels.reduce((m, c) => m | (1 << c), 0);

describe('Psg sound generation', () => {
  let psg: Psg;

  /** Samples channel A's level every microsecond-step for a duration. */
  const trace = (channel: number, us: number, stepUs = 8): number[] => {
    const levels: number[] = [];
    for (let t = 0; t < us; t += stepUs) {
      psg.advance(stepUs);
      levels.push(psg.channelLevels()[channel]);
    }
    return levels;
  };
  /** Number of low-to-high transitions in a trace. */
  const risingEdges = (levels: number[]): number =>
    levels.filter((level, i) => i > 0 && level > 0 && levels[i - 1] === 0).length;

  beforeEach(() => {
    psg = new Psg(new KeyboardMatrix());
  });

  it('masks registers to their significant bits', () => {
    psg.writeRegister(TONE_A_HIGH, 0xff);
    psg.writeRegister(NOISE, 0xff);
    psg.writeRegister(AMPLITUDE_A, 0xff);
    expect([psg.regs[TONE_A_HIGH], psg.regs[NOISE], psg.regs[AMPLITUDE_A]]).toEqual([0x0f, 0x1f, 0x1f]);
  });

  it('is silent after a reset', () => {
    psg.advance(10_000);
    expect(psg.channelLevels()).toEqual([0, 0, 0]);
  });

  it('starts again from the same state after a reset, whatever it was doing', () => {
    const noiseOnA = (generator: Psg): void => {
      generator.writeRegister(MIXER, 0x3f & ~0x08); // noise only, on channel A
      generator.writeRegister(NOISE, 1);
      generator.writeRegister(AMPLITUDE_A, 15);
    };
    const fresh = new Psg(new KeyboardMatrix());
    psg.enableOutput(48_000);
    fresh.enableOutput(48_000);
    noiseOnA(psg);
    psg.control(3, 0x12); // a latched address
    let us = 0;
    while (psg.channelLevels()[0] === 0) {
      psg.advance(1);
      us++;
    }
    psg.advance(3 + (us % 8 === 0 ? 1 : 0)); // part of a step left over
    psg.reset();
    expect(psg.selectedRegister).toBe(0);
    noiseOnA(psg);
    noiseOnA(fresh);
    expect(psg.channelLevels()).toEqual(fresh.channelLevels());
    for (let i = 0; i < 300; i++) {
      psg.advance(5);
      fresh.advance(5);
      expect(psg.channelLevels()).toEqual(fresh.channelLevels());
    }
    expect(psg.takeSamples()).toEqual(fresh.takeSamples());
  });

  it('produces a square wave of 1 MHz / (16 x period)', () => {
    psg.writeRegister(TONE_A_LOW, 125); // 500 Hz: one cycle every 2000 µs
    psg.writeRegister(MIXER, tonesOnly(0));
    psg.writeRegister(AMPLITUDE_A, 15);
    const levels = trace(0, 20_000);
    expect(risingEdges(levels)).toBe(10);
    expect(Math.max(...levels)).toBe(1);
    expect(levels.filter((l) => l > 0).length / levels.length).toBeCloseTo(0.5, 1);
  });

  it('uses a 12-bit tone period', () => {
    psg.writeRegister(TONE_A_LOW, 0x00);
    psg.writeRegister(TONE_A_HIGH, 0x01); // period 256: 244 Hz
    psg.writeRegister(MIXER, tonesOnly(0));
    psg.writeRegister(AMPLITUDE_A, 15);
    expect(risingEdges(trace(0, 41_000))).toBe(10);
  });

  it('follows the logarithmic volume curve', () => {
    psg.writeRegister(MIXER, 0x3f); // everything off: output stays high
    const levels = [15, 14, 13, 8, 1, 0].map((volume) => {
      psg.writeRegister(AMPLITUDE_B, volume);
      return psg.channelLevels()[1];
    });
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeLessThan(levels[i - 1]);
    expect(levels.at(-1)).toBe(0);
  });

  it('gates the tone with pseudo-random noise', () => {
    psg.writeRegister(MIXER, 0x3f & ~(8 << 2)); // noise only on channel C
    psg.writeRegister(NOISE, 1);
    psg.writeRegister(AMPLITUDE_C, 15);
    const levels = trace(2, 32_000, 16);
    const high = levels.filter((l) => l > 0).length;
    expect(high).toBeGreaterThan(levels.length * 0.3);
    expect(high).toBeLessThan(levels.length * 0.7);
  });

  /** Envelope level sequence over n envelope steps (period 1 = 16 µs per step). */
  const envelope = (shape: number, steps: number): number[] => {
    psg.writeRegister(MIXER, 0x3f);
    psg.writeRegister(AMPLITUDE_A, USE_ENVELOPE);
    psg.writeRegister(ENVELOPE_LOW, 1);
    psg.writeRegister(ENVELOPE_SHAPE, shape);
    const toStep = (level: number): number => Math.round(Math.log2(level || 1 / 1024) * 10) / 10;
    const out: number[] = [toStep(psg.channelLevels()[0])];
    for (let i = 1; i < steps; i++) {
      psg.advance(16);
      out.push(toStep(psg.channelLevels()[0]));
    }
    return out;
  };
  const decays = (levels: number[]): boolean => levels.every((l, i) => i === 0 || l < levels[i - 1]);
  const rises = (levels: number[]): boolean => levels.every((l, i) => i === 0 || l > levels[i - 1]);

  it('decays once then stays silent with shape 0 (\\___)', () => {
    const levels = envelope(0x00, 40);
    expect(decays(levels.slice(0, 16))).toBe(true);
    expect(new Set(levels.slice(16)).size).toBe(1);
    expect(levels[15]).toBe(levels.at(-1)); // the ramp ends on silence
  });

  it('rises once then drops to silence with shape 4 (/|___)', () => {
    const levels = envelope(0x04, 40);
    expect(rises(levels.slice(0, 16))).toBe(true);
    expect(levels[16]).toBeLessThan(levels[15]);
    expect(new Set(levels.slice(16)).size).toBe(1);
  });

  it('repeats a sawtooth with shape 8 (\\\\\\\\)', () => {
    const levels = envelope(0x08, 48);
    expect(levels.slice(16, 32)).toEqual(levels.slice(0, 16));
    expect(levels.slice(32, 48)).toEqual(levels.slice(0, 16));
  });

  it('alternates into a triangle with shape 14 (/\\/\\)', () => {
    const levels = envelope(0x0e, 64);
    expect(rises(levels.slice(0, 16))).toBe(true);
    expect(decays(levels.slice(16, 32))).toBe(true);
    expect(levels.slice(32, 48)).toEqual(levels.slice(0, 16));
  });

  it('holds the maximum after a decay with shape 11 (\\‾‾‾)', () => {
    const levels = envelope(0x0b, 40);
    expect(decays(levels.slice(0, 16))).toBe(true);
    expect(levels.slice(16).every((l) => l === 0)).toBe(true); // log2(1) = 0: full volume
  });

  it('holds the maximum after an attack with shape 13 (/‾‾‾)', () => {
    const levels = envelope(0x0d, 40);
    expect(rises(levels.slice(0, 16))).toBe(true);
    expect(levels.slice(15).every((l) => l === 0)).toBe(true);
  });

  it('restarts the envelope whenever the shape register is written', () => {
    const first = envelope(0x00, 8);
    const again = envelope(0x00, 8);
    expect(again).toEqual(first);
  });

  it('produces no samples until output is enabled', () => {
    psg.advance(100_000);
    expect(psg.takeSamples().length).toBe(0);
  });

  it('produces interleaved stereo samples at the requested rate', () => {
    psg.enableOutput(48_000);
    psg.writeRegister(MIXER, 0x3f);
    psg.writeRegister(AMPLITUDE_A, 15); // channel A: left only
    psg.advance(100_000); // 0.1 s
    const samples = psg.takeSamples();
    expect(samples.length / 2).toBeCloseTo(4800, -1);
    expect(samples[0]).toBeGreaterThan(0);
    expect(samples[1]).toBe(0);
    expect(psg.takeSamples().length).toBe(0);
  });

  it('puts channel B in the middle of the stereo image', () => {
    psg.enableOutput(48_000);
    psg.writeRegister(MIXER, 0x3f);
    psg.writeRegister(AMPLITUDE_B, 15);
    psg.advance(1000);
    const samples = psg.takeSamples();
    expect(samples[0]).toBeGreaterThan(0);
    expect(samples[0]).toBe(samples[1]);
  });

  it('never clips with all channels at full volume', () => {
    psg.enableOutput(44_100);
    psg.writeRegister(MIXER, 0x3f);
    for (const reg of [AMPLITUDE_A, AMPLITUDE_B, AMPLITUDE_C]) psg.writeRegister(reg, 15);
    psg.advance(10_000);
    expect(Math.max(...psg.takeSamples())).toBeLessThanOrEqual(1);
  });

  it('drops samples rather than growing without bound if nobody collects them', () => {
    psg.enableOutput(48_000);
    psg.advance(10_000_000); // 10 s
    expect(psg.takeSamples().length).toBeLessThanOrEqual(65_536);
  });

  it('keeps the tone of channel B independent from channel A', () => {
    psg.writeRegister(TONE_B_LOW, 250);
    psg.writeRegister(MIXER, tonesOnly(1));
    psg.writeRegister(AMPLITUDE_B, 15);
    expect(risingEdges(trace(1, 40_000))).toBe(10);
  });
});
