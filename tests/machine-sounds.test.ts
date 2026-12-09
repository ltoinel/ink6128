import { describe, expect, it } from 'vitest';
import {
  DriveSoundPlan,
  keyClickWave,
  loadMachineSounds,
  MACHINE_SOUNDS_KEY,
  motorHumWave,
  saveMachineSounds,
  stepClickWave,
  type SettingStore,
} from '../src/ui/machine-sounds';

const RATE = 48_000;

function memoryStore(): SettingStore & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

const peak = (wave: Float32Array): number => wave.reduce((max, x) => Math.max(max, Math.abs(x)), 0);

describe('machine sounds setting', () => {
  it('is on by default and remembers being turned off', () => {
    const store = memoryStore();
    expect(loadMachineSounds(store)).toBe(true);
    saveMachineSounds(store, false);
    expect(store.values.get(MACHINE_SOUNDS_KEY)).toBe('off');
    expect(loadMachineSounds(store)).toBe(false);
    saveMachineSounds(store, true);
    expect(loadMachineSounds(store)).toBe(true);
  });
});

describe('DriveSoundPlan', () => {
  it('starts the hum when the motor turns on and stops it when it turns off', () => {
    const plan = new DriveSoundPlan();
    expect(plan.motor(false)).toBeUndefined();
    expect(plan.motor(true)).toBe('start');
    expect(plan.motor(true)).toBeUndefined();
    expect(plan.motor(false)).toBe('stop');
    plan.motor(true);
    plan.clear();
    expect(plan.motor(true)).toBe('start');
  });

  it('clicks once per track, one step time apart, as a real drive steps', () => {
    const plan = new DriveSoundPlan();
    const times = plan.stepTimes({ tracks: 3, stepUs: 12_000 }, 10);
    expect(times).toHaveLength(3);
    expect(times[1] - times[0]).toBeCloseTo(0.012);
    expect(times[2] - times[1]).toBeCloseTo(0.012);
    expect(times[0]).toBeGreaterThan(10);
  });

  it('queues the clicks of a seek behind those of the one before', () => {
    const plan = new DriveSoundPlan();
    const first = plan.stepTimes({ tracks: 10, stepUs: 12_000 }, 5);
    const second = plan.stepTimes({ tracks: 2, stepUs: 12_000 }, 5);
    expect(second[0]).toBeCloseTo((first.at(-1) ?? 0) + 0.012);
  });

  it('drops a backlog of clicks rather than fall behind the machine', () => {
    const plan = new DriveSoundPlan();
    plan.stepTimes({ tracks: 79, stepUs: 12_000 }, 0); // about a second of clicks
    const next = plan.stepTimes({ tracks: 1, stepUs: 12_000 }, 0.1);
    expect(next[0]).toBeLessThan(0.2);
    plan.clear();
    expect(plan.stepTimes({ tracks: 1, stepUs: 6_000 }, 2)[0]).toBeLessThan(2.1);
  });

  it('makes no click when the head does not move', () => {
    expect(new DriveSoundPlan().stepTimes({ tracks: 0, stepUs: 12_000 }, 0)).toEqual([]);
  });
});

describe('machine sound waveforms', () => {
  it('makes short clicks that die away', () => {
    for (const wave of [stepClickWave(RATE), keyClickWave(RATE)]) {
      expect(wave.length).toBeGreaterThan(0);
      expect(wave.length).toBeLessThan(RATE * 0.05);
      expect(peak(wave)).toBeGreaterThan(0.1);
      expect(peak(wave)).toBeLessThanOrEqual(1);
      expect(peak(wave.subarray(wave.length - 50))).toBeLessThan(0.01);
    }
  });

  it('makes the key click shorter than a head step', () => {
    expect(keyClickWave(RATE).length).toBeLessThan(stepClickWave(RATE).length);
  });

  it('makes the same sounds every time', () => {
    expect(stepClickWave(RATE)).toEqual(stepClickWave(RATE));
    expect(motorHumWave(RATE)).toEqual(motorHumWave(RATE));
  });

  it('makes a hum that loops without a jump', () => {
    const hum = motorHumWave(RATE);
    expect(hum.length).toBe(RATE);
    expect(peak(hum)).toBeGreaterThan(0.1);
    expect(peak(hum)).toBeLessThanOrEqual(1);
    // Across the loop point, no bigger step than anywhere inside the loop.
    let largest = 0;
    for (let i = 1; i < hum.length; i++) largest = Math.max(largest, Math.abs(hum[i] - hum[i - 1]));
    expect(Math.abs(hum[0] - hum[hum.length - 1])).toBeLessThanOrEqual(largest);
  });
});
