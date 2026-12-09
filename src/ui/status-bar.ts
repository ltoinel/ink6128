import { CPU_CLOCK } from '../cpc/cpc';
import { t } from '../i18n/i18n';
import { byId } from './dom';

/** How long a flashed message stays before the state shows again. */
const FLASH_MS = 2000;
/** The speed readout is refreshed once a second. */
const SPEED_PERIOD_MS = 1000;

/** The bar under the screen: running or paused light, short messages, emulation speed. */
export class StatusBar {
  private readonly led = byId('status-led');
  private readonly text = byId('status-text');
  private readonly speed = byId('status-speed');
  /** A live region outside the screens: messages are announced on any screen. */
  private readonly announcer = byId('status-announcer');
  private paused = false;
  private flashTimer: ReturnType<typeof setTimeout> | undefined;
  /** Emulated and elapsed milliseconds since the speed readout was last updated. */
  private emulatedMs = 0;
  private elapsedMs = 0;

  /** Shows a message until the state is shown. */
  message(text: string): void {
    this.say(text);
  }

  /** Shows whether the machine runs, in the current language. */
  show(paused: boolean, announce = true): void {
    this.paused = paused;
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

  /** Counts an animation frame of elapsedMs, during which the machine ran or not. */
  frame(elapsedMs: number, emulated: boolean): void {
    if (emulated) this.emulatedMs += elapsedMs;
    this.elapsedMs += elapsedMs;
    if (this.elapsedMs >= SPEED_PERIOD_MS) this.showSpeed();
  }

  private showSpeed(): void {
    const percent = Math.round((this.emulatedMs / this.elapsedMs) * 100);
    this.speed.textContent = this.paused ? '' : `${percent}% · ${CPU_CLOCK / 1_000_000} MHz`;
    this.emulatedMs = this.elapsedMs = 0;
  }
}
