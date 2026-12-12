/**
 * The audio worklet that plays the PSG's samples, on the audio thread. The page posts a
 * burst of interleaved stereo samples each animation frame; the queue (src/ui/audio-queue.ts)
 * holds them, starts after its pre-roll and drops sound if latency builds up. Every
 * REPORT_INTERVAL_S of sound, the worklet posts the queue's report back, and the page
 * steers the emulation rate with it.
 *
 * Vite bundles this file on its own (see `?worker&url` in src/audio.ts), queue included.
 */
import { REPORT_INTERVAL_S, SampleQueue } from './ui/audio-queue';

// The AudioWorkletGlobalScope's names, which TypeScript's DOM library does not declare.
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

/** The name AudioWorkletNode is created with. */
const PROCESSOR_NAME = 'psg-player';

class PsgPlayer extends AudioWorkletProcessor {
  private readonly queue = new SampleQueue(sampleRate);
  private readonly reportFrames = Math.round(REPORT_INTERVAL_S * sampleRate);
  private sinceReport = 0;

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<Float32Array>) => {
      this.queue.push(event.data);
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const [left, right] = outputs[0];
    this.queue.fill(left, right);
    this.sinceReport += left.length;
    if (this.sinceReport >= this.reportFrames) {
      this.sinceReport = 0;
      this.port.postMessage(this.queue.report());
    }
    return true;
  }
}

registerProcessor(PROCESSOR_NAME, PsgPlayer);
