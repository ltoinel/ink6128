import type { TapeImage } from './tzx';
import { T_STATES_PER_US } from '../cpc/clock';

/**
 * The cassette deck: plays a tape image while PLAY is pressed and the CPC
 * switches the motor on (PPI port C bit 4), as on a real deck.
 */
export class TapeDeck {
  private image: TapeImage | undefined;
  private segment = 0;
  /** T-states left in the current segment. */
  private remaining = 0;
  /** The PLAY key of the deck. */
  playing = false;
  /** Driven by the CPC. */
  motorOn = false;

  insert(image: TapeImage | undefined): void {
    this.image = image;
    this.playing = false;
    this.rewind();
  }

  get loaded(): boolean {
    return this.image !== undefined;
  }

  rewind(): void {
    this.segment = 0;
    this.remaining = this.image?.durations[0] ?? 0;
  }

  /** Position from 0 to 1, for a progress bar. */
  get progress(): number {
    const length = this.image?.durations.length ?? 0;
    return length === 0 ? 0 : Math.min(1, this.segment / length);
  }

  get atEnd(): boolean {
    return this.image === undefined || this.segment >= this.image.durations.length;
  }

  /** Signal on the read head (PPI port B bit 7). */
  get level(): boolean {
    if (!this.playing || !this.motorOn || this.atEnd) return false;
    return this.image?.levels[this.segment] === 1;
  }

  /** Moves the tape forward while it plays. */
  advance(us: number): void {
    const image = this.image;
    if (!image || !this.playing || !this.motorOn) return;
    this.remaining -= us * T_STATES_PER_US;
    while (this.remaining <= 0 && this.segment < image.durations.length) {
      this.segment++;
      this.remaining += image.durations[this.segment] ?? 0;
    }
    if (this.atEnd) this.playing = false;
  }
}
