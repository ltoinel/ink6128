import type { KeyboardMatrix } from './cpc/keyboard';
import { CpcKey, SPECIAL_KEYS, charToCpc, type KeyStroke } from './cpc/keyboard';
import { JOYSTICK_KEYS } from './joystick';

/** The subset of a DOM KeyboardEvent this module needs (which keeps it testable). */
export interface KeyEventLike {
  readonly code: string;
  readonly key: string;
  readonly repeat?: boolean;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly metaKey?: boolean;
  /** Absent from synthetic events; only 'AltGraph' is asked. */
  getModifierState?(key: string): boolean;
  preventDefault(): void;
}

interface HeldKey {
  readonly key: CpcKey;
  /** CPC shift state forced by a translated character; null for a raw key. */
  readonly shift: boolean | null;
  /** Emulated frame at which the key went down. */
  readonly since: number;
  /** Frame at which a tap shorter than MIN_HOLD_FRAMES is finally released. */
  releaseAt?: number;
}

/** The firmware scans the keyboard every 1/50 s: a key must stay down long enough to be seen. */
const MIN_HOLD_FRAMES = 3;
/** Frames with no key down between two queued keystrokes, so that repeats register. */
const GAP_FRAMES = 2;
/** Extra pause after RETURN, to let BASIC process the line. */
const RETURN_SETTLE_FRAMES = 6;
/** Pseudo key code under which the queued keystroke being typed is held. */
const QUEUE_SLOT = '(queue)';
/** Host keys mapped to the CPC's CONTROL and COPY, which AltGr and Option also use to compose characters. */
const CHORD_MODIFIERS: ReadonlySet<string> = new Set(['ControlLeft', 'ControlRight', 'AltLeft', 'AltRight']);
const RETURN: KeyStroke = { key: CpcKey.Return, shift: false };
/** A joystick makes no key click: its directions and buttons are not keyboard keys. */
const JOYSTICK_LINE_KEYS: ReadonlySet<CpcKey> = new Set(
  Object.values(JOYSTICK_KEYS).filter((key) => key !== undefined),
);

/**
 * Translates host keyboard events into presses on the CPC keyboard matrix.
 *
 * Printable characters are mapped by the character they produce rather than
 * by key position, so any host layout (AZERTY, QWERTZ…) types what is printed
 * on the key. Keystrokes arriving faster than the CPC can scan them are
 * queued, as is pasted text.
 */
export class KeyboardInput {
  private readonly held = new Map<string, HeldKey>();
  /** Host keys whose press went to the queue: their release must be ignored. */
  private readonly queuedCodes = new Set<string>();
  /** CONTROL or COPY host keys that turned out to compose a character: ignored until released. */
  private readonly chordCodes = new Set<string>();
  private readonly queue: KeyStroke[] = [];
  private queueFrame = 0;
  private hostShift = false;
  private frame = 0;
  /** Keys held by other devices (a gamepad…), by source. */
  private readonly external = new Map<string, readonly CpcKey[]>();
  /** Keyboard keys down at the last refresh, to tell when one goes down. */
  private keysDown = new Set<CpcKey>();
  /** When on, the arrows and X/Z drive joystick 0 instead of the cursor keys. */
  joystickMode = false;
  /**
   * Called when a CPC keyboard key goes down, typed or pressed (not for the
   * joystick), so that the page can play a key click.
   */
  onKeyPress?: (key: CpcKey) => void;

  constructor(private readonly matrix: KeyboardMatrix) {}

  /**
   * Listens to keyboard events on a DOM target, and releases keys when focus
   * is lost. The keys the page needs (see pageKeepsKey) are left to it.
   */
  attach(target: EventTarget): void {
    target.addEventListener('keydown', (e) => {
      const event = e as KeyboardEvent;
      if (!pageKeepsKey(e.target, event.code)) this.keyDown(event);
    });
    target.addEventListener('keyup', (e) => {
      this.keyUp(e as KeyboardEvent);
    });
    target.addEventListener('blur', () => {
      this.releaseAll();
    });
  }

  keyDown(event: KeyEventLike): void {
    if (isHostShortcut(event)) return;
    if (isShift(event.code)) this.hostShift = true;
    if (this.chordCodes.has(event.code)) {
      event.preventDefault();
      return;
    }
    if (event.key === 'AltGraph') {
      // AltGr itself (Windows sends a ControlLeft just before it): neither CONTROL nor COPY.
      event.preventDefault();
      this.dropChordModifiers();
      this.chordCodes.add(event.code);
      return;
    }
    if (composesCharacter(event)) this.dropChordModifiers();

    const stroke = this.toKeyStroke(event);
    if (!stroke) return;
    event.preventDefault();
    if (event.repeat && (this.held.has(event.code) || this.queuedCodes.has(event.code))) return;

    // A raw key (cursor, shift…) is never queued: it must track the host key exactly.
    const queueable = stroke.shift !== null || stroke.key === CpcKey.Return;
    if (queueable && this.isDelivering()) {
      this.queue.push({ key: stroke.key, shift: stroke.shift ?? false });
      this.queuedCodes.add(event.code);
      return;
    }
    this.held.set(event.code, { ...stroke, since: this.frame });
    this.refresh();
  }

  keyUp(event: KeyEventLike): void {
    if (event.metaKey) return;
    if (isShift(event.code)) this.hostShift = false;
    if (this.chordCodes.delete(event.code)) {
      event.preventDefault();
      return;
    }
    if (this.queuedCodes.delete(event.code)) {
      event.preventDefault();
      return;
    }
    const key = this.held.get(event.code);
    if (!key) return;
    event.preventDefault();
    const earliestRelease = key.since + MIN_HOLD_FRAMES;
    if (this.frame < earliestRelease) key.releaseAt = earliestRelease;
    else this.held.delete(event.code);
    this.refresh();
  }

  /** Sets the CPC keys a device currently holds, replacing its previous set. */
  setExternal(source: string, keys: readonly CpcKey[]): void {
    const previous = this.external.get(source) ?? [];
    if (previous.length === keys.length && previous.every((key, i) => key === keys[i])) return;
    this.external.set(source, keys);
    this.refresh();
  }

  releaseAll(): void {
    this.held.clear();
    this.external.clear();
    this.queuedCodes.clear();
    this.chordCodes.clear();
    this.hostShift = false;
    this.refresh();
  }

  /** Queues text to be typed into the machine; unmappable characters are skipped. */
  typeText(text: string): void {
    for (const ch of text.replace(/\r\n?/g, '\n')) {
      const stroke = ch === '\n' ? RETURN : charToCpc(ch);
      if (stroke) this.queue.push(stroke);
    }
  }

  /** Number of keystrokes still waiting to be typed. */
  get pending(): number {
    return this.queue.length;
  }

  /** Advances time by one emulated frame (50 Hz). */
  tick(): void {
    this.frame++;
    const expired = this.expireTaps();
    const typed = this.advanceQueue();
    if (expired || typed) this.refresh();
  }

  /** Lets go of the CONTROL and COPY a composing AltGr or Option held: they were never meant for the CPC. */
  private dropChordModifiers(): void {
    for (const code of CHORD_MODIFIERS) {
      if (this.held.delete(code)) this.chordCodes.add(code);
    }
    this.refresh();
  }

  /** True while earlier keystrokes are still being fed to the CPC. */
  private isDelivering(): boolean {
    if (this.queue.length > 0) return true;
    for (const key of this.held.values()) if (key.releaseAt !== undefined) return true;
    return false;
  }

  private expireTaps(): boolean {
    let changed = false;
    for (const [code, key] of this.held) {
      if (key.releaseAt !== undefined && this.frame >= key.releaseAt) {
        this.held.delete(code);
        changed = true;
      }
    }
    return changed;
  }

  /** Types the keystroke at the head of the queue: press, hold, release, pause. */
  private advanceQueue(): boolean {
    const stroke = this.queue.at(0);
    if (!stroke) return false;
    // A held host key delays the next keystroke, never the release of the one being typed.
    const hostKeysDown = this.held.size > (this.held.has(QUEUE_SLOT) ? 1 : 0);
    if (hostKeysDown && this.queueFrame === 0) return false;

    this.queueFrame++;
    if (this.queueFrame === 1) {
      this.held.set(QUEUE_SLOT, { ...stroke, since: this.frame });
      return true;
    }
    if (this.queueFrame === 1 + MIN_HOLD_FRAMES) {
      this.held.delete(QUEUE_SLOT);
      return true;
    }
    const settle = stroke.key === CpcKey.Return ? RETURN_SETTLE_FRAMES : 0;
    if (this.queueFrame >= 1 + MIN_HOLD_FRAMES + GAP_FRAMES + settle) {
      this.queue.shift();
      this.queueFrame = 0;
    }
    return false;
  }

  /** Rebuilds the matrix from the held keys. The latest translated character decides SHIFT. */
  private refresh(): void {
    this.matrix.releaseAll();
    let shift = this.hostShift;
    const down = new Set<CpcKey>();
    for (const key of this.held.values()) {
      this.matrix.press(key.key);
      if (!JOYSTICK_LINE_KEYS.has(key.key)) down.add(key.key);
      if (key.shift !== null) shift = key.shift;
    }
    // A device may hold SHIFT itself (the on-screen keyboard), and its keys click as typed ones do.
    for (const keys of this.external.values()) {
      for (const key of keys) {
        this.matrix.press(key);
        if (key === CpcKey.Shift) shift = true;
        else if (!JOYSTICK_LINE_KEYS.has(key)) down.add(key);
      }
    }
    if (shift) {
      this.matrix.press(CpcKey.Shift);
      down.add(CpcKey.Shift);
    } else this.matrix.release(CpcKey.Shift);
    this.announcePresses(down);
  }

  /** Reports the keys that were up at the last refresh and are now down. */
  private announcePresses(down: Set<CpcKey>): void {
    const before = this.keysDown;
    this.keysDown = down;
    if (!this.onKeyPress) return;
    for (const key of down) if (!before.has(key)) this.onKeyPress(key);
  }

  private toKeyStroke(event: KeyEventLike): { key: CpcKey; shift: boolean | null } | undefined {
    const joystick = this.joystickMode ? JOYSTICK_KEYS[event.code] : undefined;
    if (joystick !== undefined) return { key: joystick, shift: null };
    return toKeyStroke(event);
  }
}

function isShift(code: string): boolean {
  return code === 'ShiftLeft' || code === 'ShiftRight';
}

/** What the routing needs to know of the element a key was typed on. */
interface KeyTarget {
  readonly tagName?: string;
  readonly isContentEditable?: boolean;
  getAttribute?(name: string): string | null;
}

/** Text fields take every key typed in them. */
const TEXT_FIELDS: ReadonlySet<string> = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
/** With the focus on the CPC screen (the canvas), or on nothing, keys go to the CPC. */
const CPC_TARGETS: ReadonlySet<string> = new Set(['CANVAS', 'BODY', 'HTML']);
/** The keys that press a focused button or follow a focused link. */
const ACTIVATION_KEYS: ReadonlySet<string> = new Set(['Enter', 'NumpadEnter', 'Space']);
/** The keys that move along a tab bar (WAI-ARIA Authoring Practices, tabs pattern). */
const TAB_BAR_KEYS: ReadonlySet<string> = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End']);

/**
 * Whether a key belongs to the page rather than to the CPC.
 *
 * Tab always moves the focus, so that the keyboard is never trapped in the
 * CPC screen (WCAG 2.1.2); the CPC's TAB key is left unmapped. A text field
 * keeps every key; a button or a link keeps the keys that press it, a tab
 * those that move along its tab bar (WCAG 2.1.1). Every other key goes to the
 * CPC, and every key typed on the CPC screen: a game still plays after a click
 * on a button of the page.
 */
export function pageKeepsKey(target: EventTarget | null, code: string): boolean {
  if (code === 'Tab') return true;
  if (isEditable(target)) return true;
  const element = target as KeyTarget | null;
  const tag = element?.tagName;
  if (!tag) return false;
  if (CPC_TARGETS.has(tag)) return false;
  if (ACTIVATION_KEYS.has(code)) return true;
  return TAB_BAR_KEYS.has(code) && element.getAttribute?.('role') === 'tab';
}

/** Whether an element takes typed or pasted text itself: a form field or an editable element. */
export function isEditable(target: EventTarget | null): boolean {
  const element = target as KeyTarget | null;
  const tag = element?.tagName;
  return tag !== undefined && (TEXT_FIELDS.has(tag) || element?.isContentEditable === true);
}

/**
 * Whether a drag over or a drop on the page is left to the browser: text
 * dragged into an editable element (the BASIC editor) moves there. Files are
 * always taken, to go in a drive.
 */
export function pageKeepsDrop(target: EventTarget | null, types: readonly string[]): boolean {
  return !types.includes('Files') && isEditable(target);
}

/** Shortcuts left to the browser: anything with the OS key, plus copy and paste. */
function isHostShortcut(event: KeyEventLike): boolean {
  if (event.metaKey) return true;
  return Boolean(event.ctrlKey) && !isAltGraph(event) && (event.code === 'KeyV' || event.code === 'KeyC');
}

/** AltGr is down, which UI Events reports as the AltGraph modifier. */
function isAltGraph(event: KeyEventLike): boolean {
  return event.getModifierState?.('AltGraph') === true;
}

/**
 * Whether a key press gives a character composed with AltGr or Option
 * (`@` is AltGr+0 on AZERTY, `{` is Option+( on a French Mac), which must be
 * typed as that character, not as CONTROL or COPY plus a key. With Alt held, a
 * letter or a digit is taken as a real COPY chord, since Alt does not change
 * it on Windows or Linux; Ctrl alone never changes the character either, so
 * Ctrl+letter stays a CONTROL chord.
 */
export function composesCharacter(event: KeyEventLike): boolean {
  if (event.key.length !== 1 || SPECIAL_KEYS[event.code] !== undefined) return false;
  if (isAltGraph(event)) return true;
  return Boolean(event.altKey) && !/^[a-z0-9]$/i.test(event.key);
}

function toKeyStroke(event: KeyEventLike): { key: CpcKey; shift: boolean | null } | undefined {
  const special = SPECIAL_KEYS[event.code];
  if (special !== undefined) return { key: special, shift: null };
  return event.key.length === 1 ? charToCpc(event.key) : undefined;
}
