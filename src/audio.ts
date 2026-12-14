/**
 * Plays the PSG's samples through Web Audio. The emulator produces samples
 * in bursts (once per animation frame); an AudioWorklet queues them, starts
 * after a pre-roll of a few frames and reports its queue level back, which
 * steers the emulation rate (see `rate`) so the latency stays steady.
 *
 * The machine sounds (disc drive, key clicks) are synthesised here too, on
 * their own gain nodes beside the PSG's path, which they never touch.
 */
import type { HeadStep } from './disk/fdc';
import { RateSteer, type QueueReport } from './ui/audio-queue';
import { DriveSoundPlan, keyClickWave, motorHumWave, stepClickWave } from './ui/machine-sounds';
// The worklet's own module, bundled by Vite with its queue (src/audio-worklet.ts).
import workletUrl from './audio-worklet?worker&url';

/** Level of the machine sounds against the PSG: in the background, as on the real machine. */
const MACHINE_VOLUME = 0.35;
const STEP_CLICK_LEVEL = 0.6;
const KEY_CLICK_LEVEL = 0.35;
const HUM_LEVEL = 0.18;
/** The motor takes a moment to reach speed and to run down: hum level and pitch follow it. */
const SPIN_UP_S = 0.15;
const SPIN_DOWN_S = 0.25;
const STOPPED_PITCH = 0.6;
/** Keys going down together (a capital typed with its SHIFT) make one click, not a louder one. */
const KEY_CLICK_GAP_S = 0.01;
/** Time constant of the machine sounds' fade when they are turned off or muted. */
const FADE_S = 0.02;

/** The machine sounds' nodes, made with the rest of the graph. */
interface MachineNodes {
  readonly output: GainNode;
  readonly hum: GainNode;
  readonly humSource: AudioBufferSourceNode;
  readonly stepClick: AudioBuffer;
  readonly keyClick: AudioBuffer;
}

export class AudioOutput {
  private context: AudioContext | undefined;
  private node: AudioWorkletNode | undefined;
  private machine: MachineNodes | undefined;
  /** The graph being made or made (see start). */
  private building: Promise<AudioContext> | undefined;
  private readonly drivePlan = new DriveSoundPlan();
  private isMuted = false;
  private machineOn = true;
  private lastKeyClickS = -Infinity;
  private readonly steer = new RateSteer();
  private lastReport: QueueReport | undefined;

  /** Mutes everything: the PSG and the machine sounds. */
  get muted(): boolean {
    return this.isMuted;
  }
  set muted(muted: boolean) {
    this.isMuted = muted;
    // No sound is queued while muted: the CPC runs at real time.
    this.steer.reset();
    this.updateMachineLevel();
  }

  /** The disc drive and key click sounds; the PSG plays either way. */
  get machineSounds(): boolean {
    return this.machineOn;
  }
  set machineSounds(on: boolean) {
    this.machineOn = on;
    this.updateMachineLevel();
  }

  /**
   * Creates the audio graph, or resumes it when the browser suspended it
   * (iOS in the background, a phone call: 'suspended' or Safari's
   * 'interrupted'). Browsers only allow this after a user gesture, so call it
   * from a click or key handler. Resolves to the sample rate. A graph that
   * could not be made is made again on the next call, and each call asks
   * the context to resume again: a resume the browser left pending does not
   * keep the sound off for good.
   */
  async start(): Promise<number> {
    this.building ??= this.createGraph().catch((error: unknown) => {
      this.building = undefined;
      throw error;
    });
    const context = await this.building;
    await context.resume();
    if (!this.context) {
      this.context = context;
      this.updateMachineLevel();
    }
    return context.sampleRate;
  }

  /** Called when the browser suspends, interrupts or resumes the sound. */
  onStateChange: (() => void) | undefined;

  /** The sound was started once: it may need resuming after the browser suspended it. */
  get started(): boolean {
    return this.context !== undefined;
  }

  /**
   * Factor for the T-states the page runs each frame, 1 being real time: within 0.5 %,
   * it keeps the sound queued at its pre-roll level (see RateSteer).
   */
  get rate(): number {
    return this.steer.rate;
  }

  /** Queues interleaved stereo samples for playback. */
  play(samples: Float32Array): void {
    if (!this.node || this.muted || samples.length === 0) return;
    this.node.port.postMessage(samples, [samples.buffer]);
  }

  /** Makes the context, the worklet and the nodes; the context may still be suspended. */
  private async createGraph(): Promise<AudioContext> {
    const context = new AudioContext({ latencyHint: 'interactive' });
    try {
      await context.audioWorklet.addModule(workletUrl);
    } catch (error) {
      // The next start makes a new context: browsers limit how many a page keeps open.
      void context.close();
      throw error;
    }
    context.onstatechange = () => {
      this.onStateChange?.();
    };
    const node = new AudioWorkletNode(context, 'psg-player', { outputChannelCount: [2] });
    node.port.onmessage = (event: MessageEvent<QueueReport>) => {
      this.steer.update(event.data);
      this.lastReport = event.data;
    };
    // Remove the DC offset of the PSG's unipolar output.
    const highPass = new BiquadFilterNode(context, { type: 'highpass', frequency: 20 });
    node.connect(highPass).connect(context.destination);
    this.machine = createMachineNodes(context);
    this.node = node;
    return context;
  }

  /** Follows the drive motor: the hum spins up when it turns on and runs down when it stops. */
  setMotor(on: boolean): void {
    const { context, machine } = this;
    if (!context || !machine) return;
    const change = this.drivePlan.motor(on && this.machineAudible());
    if (!change) return;
    const now = context.currentTime;
    const start = change === 'start';
    machine.hum.gain.setTargetAtTime(start ? HUM_LEVEL : 0, now, start ? SPIN_UP_S : SPIN_DOWN_S);
    machine.humSource.playbackRate.setTargetAtTime(
      start ? 1 : STOPPED_PITCH,
      now,
      start ? SPIN_UP_S : SPIN_DOWN_S,
    );
  }

  /** Clicks once per track stepped, spread at the step rate the FDC was given. */
  headSteps(step: HeadStep): void {
    const { context, machine } = this;
    if (!context || !machine || !this.machineAudible()) return;
    for (const time of this.drivePlan.stepTimes(step, context.currentTime)) {
      this.playClick(machine.stepClick, STEP_CLICK_LEVEL, time);
    }
  }

  /** A key click; the real CPC 6128 makes none (see keyClickWave). */
  keyClick(): void {
    const { context, machine } = this;
    if (!context || !machine || !this.machineAudible()) return;
    const now = context.currentTime;
    if (now - this.lastKeyClickS < KEY_CLICK_GAP_S) return;
    this.lastKeyClickS = now;
    this.playClick(machine.keyClick, KEY_CLICK_LEVEL, now);
  }

  private playClick(buffer: AudioBuffer, level: number, time: number): void {
    const { context, machine } = this;
    if (!context || !machine) return;
    const source = new AudioBufferSourceNode(context, { buffer });
    const gain = new GainNode(context, { gain: level });
    source.connect(gain).connect(machine.output);
    source.start(time);
    source.onended = () => {
      gain.disconnect();
    };
  }

  private machineAudible(): boolean {
    return this.machineOn && !this.isMuted;
  }

  private updateMachineLevel(): void {
    const { context, machine } = this;
    if (!context || !machine) return;
    const audible = this.machineAudible();
    machine.output.gain.setTargetAtTime(audible ? MACHINE_VOLUME : 0, context.currentTime, FADE_S);
    if (audible) return;
    // Silent: the hum stops, and starts again with the motor's next frame.
    this.drivePlan.clear();
    machine.hum.gain.setTargetAtTime(0, context.currentTime, FADE_S);
  }

  /** The worklet's last report: queue level, underruns and drops (for checking in the console). */
  get report(): QueueReport | undefined {
    return this.lastReport;
  }

  get running(): boolean {
    return this.context?.state === 'running';
  }
}

/** Builds the machine sounds' buffers and the always-running hum loop (silent until the motor turns). */
function createMachineNodes(context: AudioContext): MachineNodes {
  const rate = context.sampleRate;
  const toBuffer = (samples: Float32Array): AudioBuffer => {
    const buffer = new AudioBuffer({ length: samples.length, sampleRate: rate, numberOfChannels: 1 });
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    return buffer;
  };
  const output = new GainNode(context, { gain: 0 });
  output.connect(context.destination);
  const hum = new GainNode(context, { gain: 0 });
  hum.connect(output);
  const humSource = new AudioBufferSourceNode(context, {
    buffer: toBuffer(motorHumWave(rate)),
    loop: true,
    playbackRate: STOPPED_PITCH,
  });
  humSource.connect(hum);
  humSource.start();
  return {
    output,
    hum,
    humSource,
    stepClick: toBuffer(stepClickWave(rate)),
    keyClick: toBuffer(keyClickWave(rate)),
  };
}
