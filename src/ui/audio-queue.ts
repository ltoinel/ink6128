/**
 * The sound's queue and the emulation's pace, without Web Audio: the audio worklet
 * (src/audio-worklet.ts) plays the PSG's samples through a SampleQueue, and the page
 * steers the emulation rate with a RateSteer fed by the queue level the worklet reports.
 *
 * The emulator makes its samples in bursts, one per animation frame, on the page's clock;
 * the sound card takes them on its own clock. The queue starts playing only once it holds
 * a few frames of sound (the pre-roll), so that the next burst arrives before it runs dry,
 * and the page runs the CPC very slightly faster or slower to keep that level steady.
 */

/** One frame of the CPC: 50 frames a second. */
export const CPC_FRAME_S = 1 / 50;
/** Sound held before playback starts, and the level the page keeps it at: 3 CPC frames. */
export const PRE_ROLL_S = 3 * CPC_FRAME_S;
/** Latency above which the oldest sound is dropped to catch up (the old worklet's limit). */
export const MAX_LATENCY_S = 0.15;
/** How often the worklet reports its level, in seconds of played sound. */
export const REPORT_INTERVAL_S = 0.05;
/** Samples per frame of sound: the queue holds interleaved stereo (left, right). */
const CHANNELS = 2;

/** What the worklet tells the page, at most every REPORT_INTERVAL_S. */
export interface QueueReport {
  /** Sound queued, in seconds. */
  readonly level: number;
  /** False while the queue waits for its pre-roll (at start, after running dry). */
  readonly playing: boolean;
  /** Times the queue has run dry while playing, since it was made. */
  readonly underruns: number;
  /** Times sound being played was cut because the latency exceeded MAX_LATENCY_S. */
  readonly drops: number;
}

/**
 * A queue of interleaved stereo chunks, played out one render block at a time.
 * Lengths are in sample frames (one left and one right sample).
 */
export class SampleQueue {
  private readonly chunks: Float32Array[] = [];
  /** Read position in the first chunk, in samples (two per frame). */
  private offset = 0;
  /** Sample frames queued, the part of the first chunk already played excluded. */
  private queuedFrames = 0;
  private readonly preRollFrames: number;
  private readonly maxFrames: number;
  private isPlaying = false;
  private underrunCount = 0;
  private dropCount = 0;

  constructor(readonly sampleRate: number) {
    this.preRollFrames = Math.round(PRE_ROLL_S * sampleRate);
    this.maxFrames = Math.round(MAX_LATENCY_S * sampleRate);
  }

  /** Sound queued, in seconds. */
  get level(): number {
    return this.queuedFrames / this.sampleRate;
  }

  get playing(): boolean {
    return this.isPlaying;
  }

  report(): QueueReport {
    return {
      level: this.level,
      playing: this.isPlaying,
      underruns: this.underrunCount,
      drops: this.dropCount,
    };
  }

  /**
   * Queues a burst. When the latency then exceeds MAX_LATENCY_S, the oldest sound goes,
   * down to the pre-roll level: one jump, rather than a small cut at every burst. Before
   * playback starts (the audio device can take a moment to open), the queue keeps only
   * the newest pre-roll: nothing has been heard yet, so nothing is cut.
   */
  push(samples: Float32Array): void {
    const frames = samples.length / CHANNELS;
    if (frames < 1) return;
    this.chunks.push(samples);
    this.queuedFrames += frames;
    if (!this.isPlaying && this.queuedFrames > this.preRollFrames) {
      this.skip(this.queuedFrames - this.preRollFrames);
    } else if (this.queuedFrames > this.maxFrames) {
      this.dropCount++;
      this.skip(this.queuedFrames - this.preRollFrames);
    }
  }

  /**
   * Fills a render block. Silence until the pre-roll is queued; when the queue runs dry,
   * the rest of the block is silent and the pre-roll starts again.
   */
  fill(left: Float32Array, right: Float32Array): void {
    let i = 0;
    if (!this.isPlaying && this.queuedFrames >= this.preRollFrames) this.isPlaying = true;
    if (this.isPlaying) i = this.copy(left, right);
    if (i < left.length) {
      // Ran dry in this block (or still waiting): count it once, wait for the pre-roll again.
      if (this.isPlaying) this.underrunCount++;
      this.isPlaying = false;
      left.fill(0, i);
      right.fill(0, i);
    }
  }

  /** Copies queued sound into the block; returns the number of sample frames written. */
  private copy(left: Float32Array, right: Float32Array): number {
    let i = 0;
    while (i < left.length && this.chunks.length > 0) {
      const chunk = this.chunks[0];
      const count = Math.min(left.length - i, (chunk.length - this.offset) / CHANNELS);
      for (let n = 0; n < count; n++, i++) {
        left[i] = chunk[this.offset++];
        right[i] = chunk[this.offset++];
      }
      this.queuedFrames -= count;
      if (this.offset >= chunk.length) {
        this.chunks.shift();
        this.offset = 0;
      }
    }
    return i;
  }

  /** Drops the given number of sample frames from the front of the queue. */
  private skip(frames: number): void {
    let left = frames;
    while (left > 0) {
      const chunk = this.chunks[0];
      const available = (chunk.length - this.offset) / CHANNELS;
      if (available > left) {
        this.offset += left * CHANNELS;
        this.queuedFrames -= left;
        return;
      }
      this.chunks.shift();
      this.offset = 0;
      this.queuedFrames -= available;
      left -= available;
    }
  }
}

/** The most the emulation rate moves away from real time: 0.5 %, a twelfth of a semitone. */
export const MAX_RATE_ADJUST = 0.005;
/** Rate change per second of level away from PRE_ROLL_S: the full 0.5 % at 25 ms off. */
const RATE_GAIN = MAX_RATE_ADJUST / 0.025;
/** Weight of a new report in the smoothed level: the level swings by a burst between reports. */
const SMOOTHING = 0.2;

/**
 * Steers the emulation rate from the worklet's reports: a queue above the pre-roll level
 * slows the CPC down a little, one below speeds it up, so the latency stays where it
 * started instead of drifting until sound is dropped. The adjustment is bounded by
 * MAX_RATE_ADJUST, too small to hear in the pitch or to see in the game's speed.
 */
export class RateSteer {
  private smoothed: number | undefined;

  /** Takes a report from the worklet. While the queue waits for its pre-roll, the CPC runs at real time. */
  update(report: QueueReport): void {
    if (!report.playing) {
      this.smoothed = undefined;
      return;
    }
    this.smoothed =
      this.smoothed === undefined ? report.level : this.smoothed + SMOOTHING * (report.level - this.smoothed);
  }

  /** Forgets the level, when the sound stops (muted, paused). */
  reset(): void {
    this.smoothed = undefined;
  }

  /** Factor for the T-states run each frame: 1 is real time. */
  get rate(): number {
    if (this.smoothed === undefined) return 1;
    const adjust = RATE_GAIN * (PRE_ROLL_S - this.smoothed);
    return 1 + Math.max(-MAX_RATE_ADJUST, Math.min(MAX_RATE_ADJUST, adjust));
  }
}
