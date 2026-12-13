import { CPU_CLOCK } from '../cpc/cpc';
import { t } from '../i18n/i18n';
import { byId } from './dom';
import { SpeedMeter } from './speed-meter';

/** How long a flashed message stays before the state shows again. */
const FLASH_MS = 2000;

/** The bar under the screen: running or paused light, short messages, emulation speed. */
export class StatusBar {
  private readonly led = byId('status-led');
  private readonly text = byId('status-text');
  private readonly speed = byId('status-speed');
  /** A live region outside the screens: messages are announced on any screen. */
  private readonly announcer = byId('status-announcer');
  private paused = false;
  private flashTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly meter = new SpeedMeter();

  /** Shows a message until the state is shown. */
  message(text: string): void {
    this.say(text);
  }

  /** Shows whether the machine runs, in the current language. */
  show(paused: boolean, announce = true): void {
    this.paused = paused;
    if (paused) this.speed.textContent = '';
    // The time spent paused is not a slow CPC: the next readout measures from the resume.
    this.meter.reset();
    this.led.className = `led ${paused ? 'paused' : 'on'}`;
    this.say(t(paused ? 'status.paused' : 'status.running'), announce);
  }

  /** Shows a short message, then the state again. */
  flash(text: string): void {
    this.say(text);
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => {
      // The state comes back on screen, but it has not changed: nothing to announce.
      this.show(this.paused, false);
    }, FLASH_MS);
  }

  private say(text: string, announce = true): void {
    this.text.textContent = text;
    if (announce) this.announcer.textContent = text;
  }

  /**
   * Counts an animation frame of the running machine: realMs since the previous
   * frame, during which the CPC ran emulatedMs of its own time.
   */
  frame(realMs: number, emulatedMs: number): void {
    const percent = this.meter.frame(realMs, emulatedMs);
    if (percent !== undefined) this.speed.textContent = `${percent}% · ${CPU_CLOCK / 1_000_000} MHz`;
  }
}
