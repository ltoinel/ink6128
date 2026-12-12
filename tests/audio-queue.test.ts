import { describe, expect, it } from 'vitest';
import {
  MAX_LATENCY_S,
  MAX_RATE_ADJUST,
  PRE_ROLL_S,
  RateSteer,
  SampleQueue,
  type QueueReport,
} from '../src/ui/audio-queue';

/** A small sample rate keeps the numbers readable: 1000 frames a second. */
const RATE = 1000;
/** Web Audio's render quantum. */
const BLOCK = 128;

/** Interleaved stereo frames numbered from `first`: left = n, right = -n. */
function burst(frames: number, first = 1): Float32Array {
  const samples = new Float32Array(frames * 2);
  for (let i = 0; i < frames; i++) {
    samples[i * 2] = first + i;
    samples[i * 2 + 1] = -(first + i);
  }
  return samples;
}

function render(queue: SampleQueue, frames = BLOCK): { left: Float32Array; right: Float32Array } {
  const left = new Float32Array(frames).fill(99);
  const right = new Float32Array(frames).fill(99);
  queue.fill(left, right);
  return { left, right };
}

const PRE_ROLL = Math.round(PRE_ROLL_S * RATE);

describe('SampleQueue', () => {
  it('pre-rolls two to three CPC frames before it plays', () => {
    expect(PRE_ROLL_S).toBeGreaterThanOrEqual(2 / 50);
    expect(PRE_ROLL_S).toBeLessThanOrEqual(3 / 50);
    const queue = new SampleQueue(RATE);
    queue.push(burst(PRE_ROLL - 1));
    const silent = render(queue);
    expect(queue.playing).toBe(false);
    expect([...silent.left].every((v) => v === 0)).toBe(true);
    expect([...silent.right].every((v) => v === 0)).toBe(true);
    // Nothing was consumed while waiting.
    expect(queue.level).toBeCloseTo((PRE_ROLL - 1) / RATE);
    queue.push(burst(1, PRE_ROLL));
    const { left, right } = render(queue, 4);
    expect(queue.playing).toBe(true);
    expect([...left]).toEqual([1, 2, 3, 4]);
    expect([...right]).toEqual([-1, -2, -3, -4]);
    expect(queue.level).toBeCloseTo((PRE_ROLL - 4) / RATE);
  });

  it('plays across chunks in order', () => {
    const queue = new SampleQueue(RATE);
    queue.push(burst(30, 1));
    queue.push(burst(30, 31));
    const { left } = render(queue, 50);
    expect([...left]).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    expect(queue.level).toBeCloseTo(10 / RATE);
  });

  it('ignores an empty burst', () => {
    const queue = new SampleQueue(RATE);
    queue.push(new Float32Array(0));
    expect(queue.level).toBe(0);
  });

  it('fills the rest of a block with silence when it runs dry, then pre-rolls again', () => {
    const queue = new SampleQueue(RATE);
    queue.push(burst(PRE_ROLL));
    render(queue, 4);
    queue.push(burst(6, PRE_ROLL + 1));
    render(queue, PRE_ROLL - 4);
    const { left } = render(queue, 16);
    expect([...left.subarray(0, 6)]).toEqual(Array.from({ length: 6 }, (_, i) => PRE_ROLL + i + 1));
    expect([...left.subarray(6)].every((v) => v === 0)).toBe(true);
    expect(queue.playing).toBe(false);
    expect(queue.report().underruns).toBe(1);
    // A late burst smaller than the pre-roll stays queued, so the sound does not stutter.
    queue.push(burst(10));
    expect(render(queue, 4).left.every((v) => v === 0)).toBe(true);
    render(queue);
    expect(queue.report().underruns).toBe(1);
  });

  it('counts an underrun only when it was playing', () => {
    const queue = new SampleQueue(RATE);
    render(queue);
    render(queue);
    expect(queue.report()).toEqual({ level: 0, playing: false, underruns: 0, drops: 0 });
  });

  it('drops the oldest sound down to the pre-roll when the latency exceeds its limit', () => {
    const queue = new SampleQueue(RATE);
    const max = Math.round(MAX_LATENCY_S * RATE);
    queue.push(burst(PRE_ROLL));
    render(queue, 5);
    expect(queue.report().drops).toBe(0);
    // Partly played chunk, then two more: the oldest go, the newest stay.
    queue.push(burst(max - PRE_ROLL - 30, 1001));
    expect(queue.report().drops).toBe(0);
    queue.push(burst(40, 2001));
    expect(queue.report().drops).toBe(1);
    expect(queue.level).toBeCloseTo(PRE_ROLL / RATE);
    // What is left ends with the newest bursts, intact.
    const { left } = render(queue, PRE_ROLL);
    expect(left[PRE_ROLL - 1]).toBe(2040);
    expect(left[PRE_ROLL - 40]).toBe(2001);
    expect(left[PRE_ROLL - 41]).toBe(1000 + max - PRE_ROLL - 30);
  });

  it('drops inside a chunk when the cut falls there', () => {
    const queue = new SampleQueue(RATE);
    const max = Math.round(MAX_LATENCY_S * RATE);
    queue.push(burst(PRE_ROLL));
    render(queue, 10);
    queue.push(burst(max, 1001));
    expect(queue.report().drops).toBe(1);
    expect(queue.level).toBeCloseTo(PRE_ROLL / RATE);
    expect(render(queue, 1).left[0]).toBe(1000 + max - PRE_ROLL + 1);
  });

  it('keeps only the newest pre-roll while the audio device has not started', () => {
    const queue = new SampleQueue(RATE);
    queue.push(burst(PRE_ROLL - 10, 1));
    queue.push(burst(PRE_ROLL, 1001));
    expect(queue.level).toBeCloseTo(PRE_ROLL / RATE);
    expect(queue.report().drops).toBe(0);
    expect(render(queue, 1).left[0]).toBe(1001);
  });
});

function playing(level: number): QueueReport {
  return { level, playing: true, underruns: 0, drops: 0 };
}

describe('RateSteer', () => {
  it('runs at real time until the queue plays', () => {
    const steer = new RateSteer();
    expect(steer.rate).toBe(1);
    steer.update({ level: 0.01, playing: false, underruns: 0, drops: 0 });
    expect(steer.rate).toBe(1);
  });

  it('runs at real time with the queue at its pre-roll level', () => {
    const steer = new RateSteer();
    steer.update(playing(PRE_ROLL_S));
    expect(steer.rate).toBeCloseTo(1, 10);
  });

  it('slows the CPC when sound piles up and speeds it when the queue runs low', () => {
    const steer = new RateSteer();
    steer.update(playing(PRE_ROLL_S + 0.01));
    expect(steer.rate).toBeLessThan(1);
    expect(steer.rate).toBeGreaterThan(1 - MAX_RATE_ADJUST);
    steer.reset();
    steer.update(playing(PRE_ROLL_S - 0.01));
    expect(steer.rate).toBeGreaterThan(1);
    expect(steer.rate).toBeLessThan(1 + MAX_RATE_ADJUST);
  });

  it('keeps the adjustment within bounds', () => {
    const steer = new RateSteer();
    steer.update(playing(1));
    expect(steer.rate).toBe(1 - MAX_RATE_ADJUST);
    steer.reset();
    steer.update(playing(0));
    expect(steer.rate).toBe(1 + MAX_RATE_ADJUST);
    expect(MAX_RATE_ADJUST).toBeLessThanOrEqual(0.01);
  });

  it('smooths the level, which swings by a burst between reports', () => {
    const steer = new RateSteer();
    steer.update(playing(PRE_ROLL_S));
    steer.update(playing(PRE_ROLL_S + 0.02));
    const once = steer.rate;
    expect(once).toBeLessThan(1);
    // One high report moves the rate less than a level that stays high.
    const settled = new RateSteer();
    settled.update(playing(PRE_ROLL_S + 0.02));
    expect(settled.rate).toBeLessThan(once);
  });

  it('forgets the level when the queue stops playing', () => {
    const steer = new RateSteer();
    steer.update(playing(0));
    steer.update({ level: 0, playing: false, underruns: 1, drops: 0 });
    expect(steer.rate).toBe(1);
  });
});

describe('queue and steering together', () => {
  /** A real sound card's rate, so that a render block is short against the frames. */
  const SIM_RATE = 48_000;

  /**
   * The page's clock runs 0.3 % fast against the audio clock: without steering the queue
   * grows until sound is dropped; with it, the level settles near the pre-roll.
   */
  function simulate(steered: boolean, seconds: number): { report: QueueReport; level: number } {
    const queue = new SampleQueue(SIM_RATE);
    const steer = new RateSteer();
    const frameS = 1 / 60;
    const pageSpeed = 1.003;
    let produced = 0;
    let consumed = 0;
    let made = 0;
    let lastReport = 0;
    for (let t = 0; t < seconds; t += frameS) {
      // The page: one burst per animation frame.
      made += frameS * pageSpeed * SIM_RATE * (steered ? steer.rate : 1);
      const frames = Math.floor(made) - produced;
      produced += frames;
      queue.push(burst(frames));
      // The audio thread: render blocks up to time t, reporting every 50 ms.
      while (consumed + BLOCK <= (t + frameS) * SIM_RATE) {
        render(queue);
        consumed += BLOCK;
        if (consumed - lastReport >= 0.05 * SIM_RATE) {
          lastReport = consumed;
          steer.update(queue.report());
        }
      }
    }
    return { report: queue.report(), level: queue.level };
  }

  it('drifts until it drops without steering', () => {
    expect(simulate(false, 120).report.drops).toBeGreaterThan(0);
  });

  it('holds the latency near the pre-roll with steering', () => {
    const { report, level } = simulate(true, 600);
    expect(report.drops).toBe(0);
    expect(report.underruns).toBe(0);
    expect(Math.abs(level - PRE_ROLL_S)).toBeLessThan(0.03);
  });
});
