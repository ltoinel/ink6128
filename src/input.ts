import type { KeyboardMatrix } from './cpc/keyboard';
import { CpcKey, SPECIAL_KEYS, charToCpc } from './cpc/keyboard';

interface Held {
  key: number;
  /** Forced CPC shift state for translated characters, or null for raw keys. */
  shift: boolean | null;
  /** Emulated frame at which the key went down. */
  since: number;
  /** Frame at which a short tap may be released (set on keyup). */
  releaseAt?: number;
}

/** The firmware scans the keyboard every 1/50 s; keep taps down long enough to be seen. */
const MIN_HOLD_FRAMES = 3;
const QUEUE = '__queue__';

/**
 * Translates browser keyboard events into CPC matrix presses.
 * Printable characters are mapped by the character they produce, so any host
 * layout (AZERTY, QWERTZ…) types what is printed on the key. Very fast typing
 * is buffered so that no keystroke is lost.
 */
export class KeyboardInput {
  private readonly held = new Map<string, Held>();
  private readonly queuedCodes = new Set<string>();
  private hostShift = false;
  private readonly queue: string[] = [];
  private queueTimer = 0;
  private frame = 0;

  constructor(private readonly matrix: KeyboardMatrix) {}

  attach(target: HTMLElement | Window): void {
    target.addEventListener('keydown', (e) => this.onKey(e as KeyboardEvent, true));
    target.addEventListener('keyup', (e) => this.onKey(e as KeyboardEvent, false));
    window.addEventListener('blur', () => { this.held.clear(); this.hostShift = false; this.refresh(); });
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    if (e.metaKey) return;
    if (e.ctrlKey && down && (e.code === 'KeyV' || e.code === 'KeyC')) return; // leave copy/paste to the browser
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.hostShift = down;

    if (!down) {
      if (this.queuedCodes.delete(e.code)) { e.preventDefault(); return; }
      const h = this.held.get(e.code);
      if (h) {
        if (this.frame - h.since < MIN_HOLD_FRAMES) h.releaseAt = h.since + MIN_HOLD_FRAMES;
        else this.held.delete(e.code);
        this.refresh();
        e.preventDefault();
      }
      return;
    }
    if (e.repeat && (this.held.has(e.code) || this.queuedCodes.has(e.code))) { e.preventDefault(); return; }

    const special = SPECIAL_KEYS[e.code];
    let entry: Held | undefined;
    if (special !== undefined) entry = { key: special, shift: null, since: this.frame };
    else if (e.key.length === 1) {
      const m = charToCpc(e.key);
      if (m) entry = { key: m.key, shift: m.shift, since: this.frame };
    }
    if (!entry) return;
    e.preventDefault();

    // A keystroke arriving while earlier taps are still being delivered is buffered.
    const busy = this.queue.length > 0 || [...this.held.values()].some((h) => h.releaseAt !== undefined);
    if (busy && entry.shift !== null) {
      this.queue.push(e.key);
      this.queuedCodes.add(e.code);
      return;
    }
    if (busy && e.code === 'Enter') {
      this.queue.push('\n');
      this.queuedCodes.add(e.code);
      return;
    }
    this.held.set(e.code, entry);
    this.refresh();
  }

  private refresh(): void {
    this.matrix.releaseAll();
    let shift = this.hostShift;
    for (const h of this.held.values()) {
      this.matrix.press(h.key);
      if (h.shift !== null) shift = h.shift;
    }
    if (shift) this.matrix.press(CpcKey.Shift);
    else this.matrix.release(CpcKey.Shift);
  }

  /** Types text into the machine, one character every few frames. */
  typeText(text: string): void {
    for (const ch of text.replace(/\r\n?/g, '\n')) this.queue.push(ch);
  }

  /** Must be called once per emulated frame (50 Hz). */
  tick(): void {
    this.frame++;
    let changed = false;
    for (const [code, h] of this.held) {
      if (h.releaseAt !== undefined && this.frame >= h.releaseAt) { this.held.delete(code); changed = true; }
    }

    const others = [...this.held.keys()].some((k) => k !== QUEUE);
    if (this.queue.length > 0 && !others) {
      this.queueTimer++;
      if (this.queueTimer === 1) {
        const ch = this.queue[0];
        const m = ch === '\n' ? { key: CpcKey.Return, shift: false } : charToCpc(ch);
        if (m) this.held.set(QUEUE, { key: m.key, shift: m.shift, since: this.frame });
        changed = true;
      } else if (this.queueTimer === 1 + MIN_HOLD_FRAMES) {
        this.held.delete(QUEUE);
        changed = true;
      } else if (this.queueTimer >= (this.queue[0] === '\n' ? 10 : 2 + MIN_HOLD_FRAMES)) {
        this.queue.shift();
        this.queueTimer = 0;
      }
    }
    if (changed) this.refresh();
  }
}
