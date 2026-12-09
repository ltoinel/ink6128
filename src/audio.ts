/**
 * Plays the PSG's samples through Web Audio. The emulator produces samples
 * in bursts (once per animation frame); an AudioWorklet queues them and
 * plays them back smoothly, dropping the oldest ones if latency builds up.
 *
 * The machine sounds (disc drive, key clicks) are synthesised here too, on
 * their own gain nodes beside the PSG's path, which they never touch.
 */
import type { HeadStep } from './disk/fdc';
import { DriveSoundPlan, keyClickWave, motorHumWave, stepClickWave } from './ui/machine-sounds';

/** Latency above which queued audio is dropped to catch up, in seconds. */
const MAX_LATENCY_S = 0.15;

const WORKLET_SOURCE = `
class PsgPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunks = [];
    this.offset = 0;
    this.queued = 0;
    this.maxQueued = Math.round(${MAX_LATENCY_S} * sampleRate) * 2;
    this.port.onmessage = (event) => {
      this.chunks.push(event.data);
      this.queued += event.data.length;
      while (this.queued > this.maxQueued && this.chunks.length > 1) {
        const dropped = this.chunks.shift();
        this.queued -= dropped.length - this.offset;
        this.offset = 0;
      }
    };
  }
  process(_inputs, outputs) {
    const [left, right] = outputs[0];
    for (let i = 0; i < left.length; i++) {
      const chunk = this.chunks[0];
      if (!chunk) { left[i] = right[i] = 0; continue; }
      left[i] = chunk[this.offset];
      right[i] = chunk[this.offset + 1];
      this.offset += 2;
      this.queued -= 2;
      if (this.offset >= chunk.length) { this.chunks.shift(); this.offset = 0; }
    }
    return true;
  }
}
registerProcessor('psg-player', PsgPlayer);
`;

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
  private starting: Promise<number> | undefined;
  private readonly drivePlan = new DriveSoundPlan();
  private isMuted = false;
  private machineOn = true;
  private lastKeyClickS = -Infinity;

  /** Mutes everything: the PSG and the machine sounds. */
  get muted(): boolean {
    return this.isMuted;
  }
  set muted(muted: boolean) {
    this.isMuted = muted;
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
   * Creates the audio graph. Browsers only allow this after a user gesture,
   * so call it from a click or key handler. Resolves to the sample rate.
   */
  start(): Promise<number> {
    this.starting ??= this.createGraph();
    return this.starting;
  }

  /** Queues interleaved stereo samples for playback. */
  play(samples: Float32Array): void {
    if (!this.node || this.muted || samples.length === 0) return;
    this.node.port.postMessage(samples, [samples.buffer]);
  }

  private async createGraph(): Promise<number> {
    const context = new AudioContext({ latencyHint: 'interactive' });
    const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'text/javascript' }));
    try {
      await context.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const node = new AudioWorkletNode(context, 'psg-player', { outputChannelCount: [2] });
    // Remove the DC offset of the PSG's unipolar output.
    const highPass = new BiquadFilterNode(context, { type: 'highpass', frequency: 20 });
    node.connect(highPass).connect(context.destination);
    this.machine = createMachineNodes(context);
    await context.resume();
    this.context = context;
    this.node = node;
    this.updateMachineLevel();
    return context.sampleRate;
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
