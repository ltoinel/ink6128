import { CpcKey } from '../cpc/keyboard';

/**
 * The firmware scans the keyboard every 1/50 s: a touch shorter than three
 * frames could fall between two scans, so its key stays down that long.
 */
export const MIN_HOLD_FRAMES = 3;

/** The keys a tap latches for the next key, as a phone keyboard does with its shift. */
export const MODIFIER_KEYS: ReadonlySet<CpcKey> = new Set([CpcKey.Shift, CpcKey.Control]);

interface Touch {
  readonly key: CpcKey;
  /** The frame the finger went down. */
  readonly since: number;
}

/**
 * The CPC keys held on the on-screen keyboard. Each finger holds its key for
 * as long as it stays down (and at least MIN_HOLD_FRAMES), so a held cursor
 * key repeats as on the real keyboard. SHIFT and CTRL are latched by a tap and
 * released with the next key, so that one finger can type a capital or a
 * quote. Every change is sent as the whole set of keys held.
 */
export class TouchKeys {
  private readonly touches = new Map<number, Touch>();
  /** Keys whose finger has gone, held until the frame given. */
  private readonly lingering = new Map<CpcKey, number>();
  private readonly latchedKeys = new Set<CpcKey>();
  /** A key was pressed while a modifier was latched: the latch ends when the keys are up. */
  private modifierUsed = false;
  private frame = 0;

  constructor(private readonly send: (keys: readonly CpcKey[]) => void) {}

  /** The modifiers latched for the next key. */
  get latched(): ReadonlySet<CpcKey> {
    return this.latchedKeys;
  }

  /** A finger goes down on a key. A modifier toggles its latch. */
  press(pointer: number, key: CpcKey): void {
    if (MODIFIER_KEYS.has(key)) {
      if (this.latchedKeys.has(key)) this.latchedKeys.delete(key);
      else this.latchedKeys.add(key);
      this.update();
      return;
    }
    if (this.latchedKeys.size > 0) this.modifierUsed = true;
    this.touches.set(pointer, { key, since: this.frame });
    this.update();
  }

  /** A finger leaves its key: the key goes up once it has been down long enough. */
  release(pointer: number): void {
    const touch = this.touches.get(pointer);
    if (!touch) return;
    this.touches.delete(pointer);
    const until = touch.since + MIN_HOLD_FRAMES;
    if (this.frame < until) this.lingering.set(touch.key, until);
    this.update();
  }

  /** One emulated frame (50 Hz) has passed. */
  tick(): void {
    this.frame++;
    let changed = false;
    for (const [key, until] of this.lingering) {
      if (this.frame >= until) {
        this.lingering.delete(key);
        changed = true;
      }
    }
    if (changed) this.update();
  }

  /** Lifts every key and every latch, when the keyboard is hidden. */
  releaseAll(): void {
    this.touches.clear();
    this.lingering.clear();
    this.latchedKeys.clear();
    this.modifierUsed = false;
    this.update();
  }

  private update(): void {
    if (this.modifierUsed && this.touches.size === 0 && this.lingering.size === 0) {
      this.latchedKeys.clear();
      this.modifierUsed = false;
    }
    const keys = new Set<CpcKey>(this.latchedKeys);
    for (const touch of this.touches.values()) keys.add(touch.key);
    for (const key of this.lingering.keys()) keys.add(key);
    this.send([...keys]);
  }
}
