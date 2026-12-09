/**
 * The decisions behind the machine sounds (disc drive and key clicks), kept
 * apart from Web Audio so that they run and are tested in Node: the setting,
 * when the motor hum starts and stops, when each head step clicks, and the
 * waveforms themselves. src/audio.ts plays them.
 */

/** Whether the machine sounds play is remembered between visits. */
export const MACHINE_SOUNDS_KEY = 'ink6128-machine-sounds';
const OFF = 'off';
const ON = 'on';

/** The part of localStorage the setting needs. */
export interface SettingStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** On unless turned off on an earlier visit: the sounds are what the option is for. */
export function loadMachineSounds(store: SettingStore): boolean {
  return store.getItem(MACHINE_SOUNDS_KEY) !== OFF;
}

export function saveMachineSounds(store: SettingStore, on: boolean): void {
  store.setItem(MACHINE_SOUNDS_KEY, on ? ON : OFF);
}

/** A head movement, as the FDC reports it (see HeadStep in src/disk/fdc.ts). */
export interface StepEvent {
  readonly tracks: number;
  readonly stepUs: number;
}

/** What the motor hum must do after a frame. */
export type MotorChange = 'start' | 'stop' | undefined;

/** Delay before the first click of a seek, so that it is scheduled ahead of the audio clock. */
const STEP_LEAD_S = 0.005;
/**
 * The emulation runs in bursts of a frame and seeks are instantaneous in the
 * FDC: clicks queue up behind each other at the step rate. A queue longer than
 * this is dropped, so that the clicks stay in time with the machine.
 */
const MAX_STEP_BACKLOG_S = 0.5;
const US_PER_S = 1_000_000;

/**
 * Plans the drive sounds against the audio clock (seconds). The emulator
 * reports a seek at once; a real drive takes one step time per track, so the
 * clicks are spread over that time here.
 */
export class DriveSoundPlan {
  private motorOn = false;
  /** Audio time at which the next head step can click. */
  private nextStepS = 0;

  /** Follows the motor line (&FA7E bit 0): tells when the hum starts or stops. */
  motor(on: boolean): MotorChange {
    if (on === this.motorOn) return undefined;
    this.motorOn = on;
    return on ? 'start' : 'stop';
  }

  /** The audio times of the clicks of a head movement: one per track, one step time apart. */
  stepTimes(step: StepEvent, nowS: number): number[] {
    const stepS = step.stepUs / US_PER_S;
    let startS = Math.max(nowS + STEP_LEAD_S, this.nextStepS);
    if (startS - nowS > MAX_STEP_BACKLOG_S) startS = nowS + STEP_LEAD_S;
    const times = Array.from({ length: step.tracks }, (_, i) => startS + i * stepS);
    this.nextStepS = startS + step.tracks * stepS;
    return times;
  }

  /** Forgets the queued clicks and the motor state (sounds turned off, machine reset). */
  clear(): void {
    this.motorOn = false;
    this.nextStepS = 0;
  }
}

/** Repeatable noise (a linear congruential generator), so the sounds are the same every visit. */
function noise(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 0x8000_0000 - 1;
  };
}

/** A damped sine (the ring of a part struck) over a burst of noise (the impact). */
function click(
  sampleRate: number,
  durationS: number,
  ring: { hz: number; decayS: number },
  impact: { level: number; decayS: number },
  seed: number,
): Float32Array {
  const samples = new Float32Array(Math.round(sampleRate * durationS));
  const random = noise(seed);
  for (let i = 0; i < samples.length; i++) {
    const t = i / sampleRate;
    const tone = Math.sin(2 * Math.PI * ring.hz * t) * Math.exp(-t / ring.decayS);
    const burst = random() * impact.level * Math.exp(-t / impact.decayS);
    samples[i] = (tone + burst) / (1 + impact.level);
  }
  return samples;
}

/**
 * The tick of the head stepper: the carriage moved by one track rings at
 * about 1 kHz and dies away within a few milliseconds.
 */
export function stepClickWave(sampleRate: number): Float32Array {
  return click(sampleRate, 0.02, { hz: 1_100, decayS: 0.003 }, { level: 0.8, decayS: 0.001 }, 1);
}

/**
 * A key click, shorter and brighter than a head step. The real CPC 6128 has no
 * key click (its keys are silent switches): it is offered for the feel of it.
 */
export function keyClickWave(sampleRate: number): Float32Array {
  return click(sampleRate, 0.012, { hz: 3_200, decayS: 0.0012 }, { level: 1.2, decayS: 0.0006 }, 2);
}

/** The hum loop lasts one second: whole cycles of every component, so it repeats without a seam. */
const HUM_LOOP_S = 1;
/** The disc turns at 300 rpm: the hum swells five times a second. */
const ROTATION_HZ = 5;
/** The drive motor's whine and its first harmonic. */
const MOTOR_HZ = 100;
const MOTOR_HARMONIC_HZ = 200;
/** One-pole low-pass on the noise, the rush of the disc in its sleeve. */
const RUSH_SMOOTHING = 0.05;
/** Samples blended across the loop point, so the noise has no step there. */
const HUM_CROSSFADE_S = 0.05;

/** The motor hum, one loop of it, played over and over while the motor turns. */
export function motorHumWave(sampleRate: number): Float32Array {
  const length = Math.round(sampleRate * HUM_LOOP_S);
  const fade = Math.round(sampleRate * HUM_CROSSFADE_S);
  const random = noise(3);
  const rush = new Float32Array(length + fade);
  let smoothed = 0;
  for (let i = 0; i < rush.length; i++) {
    smoothed += RUSH_SMOOTHING * (random() - smoothed);
    rush[i] = smoothed;
  }
  // The noise past the end of the loop fades into its start.
  for (let i = 0; i < fade; i++) {
    const w = i / fade;
    rush[i] = rush[i] * w + rush[length + i] * (1 - w);
  }
  const samples = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const swell = 0.75 + 0.25 * Math.sin(2 * Math.PI * ROTATION_HZ * t);
    const whine =
      0.5 * Math.sin(2 * Math.PI * MOTOR_HZ * t) + 0.2 * Math.sin(2 * Math.PI * MOTOR_HARMONIC_HZ * t);
    samples[i] = (whine + 2 * rush[i]) * swell * 0.5;
  }
  return samples;
}
