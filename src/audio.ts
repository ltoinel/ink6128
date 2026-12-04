/**
 * Plays the PSG's samples through Web Audio. The emulator produces samples
 * in bursts (once per animation frame); an AudioWorklet queues them and
 * plays them back smoothly, dropping the oldest ones if latency builds up.
 */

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

export class AudioOutput {
  private context: AudioContext | undefined;
  private node: AudioWorkletNode | undefined;
  private starting: Promise<number> | undefined;
  muted = false;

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
    await context.resume();
    this.context = context;
    this.node = node;
    return context.sampleRate;
  }

  get running(): boolean {
    return this.context?.state === 'running';
  }
}
