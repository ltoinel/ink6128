/**
 * The keys the page keeps for itself, in one table. They are function keys
 * the CPC keyboard mapping leaves free (the CPC's own f0-f9 are on the
 * numeric keypad). Panels register what each key does; one listener on the
 * window dispatches them. The help screen and button titles in index.html
 * name these keys: change them together.
 */
export const SHORTCUTS = {
  pause: 'F12',
  saveState: 'F2',
  nextDisc: 'F3',
  loadState: 'F4',
  debugStep: 'F7',
  debugOver: 'F8',
  debugBreak: 'F9',
} as const;

export type Shortcut = keyof typeof SHORTCUTS;

/**
 * The shortcuts a held key repeats: stepping through code. The others toggle
 * or act once (pause, save a state), so the browser's auto-repeat must not
 * run them again.
 */
const REPEATING: ReadonlySet<Shortcut> = new Set(['debugStep', 'debugOver']);

/** The subset of a DOM KeyboardEvent the dispatcher needs. */
export interface ShortcutEvent {
  readonly code: string;
  readonly repeat?: boolean;
  preventDefault(): void;
}

interface Binding {
  run: () => void;
  /** When false the key is left to the CPC, as if it were not a shortcut. */
  enabled: () => boolean;
}

const bindings = new Map<Shortcut, Binding>();

/** Sets what a shortcut does, and optionally when it applies. */
export function onShortcut(name: Shortcut, run: () => void, enabled: () => boolean = () => true): void {
  bindings.set(name, { run, enabled });
}

/** The shortcut a key code stands for, if any. */
export function shortcutOf(code: string): Shortcut | undefined {
  return (Object.keys(SHORTCUTS) as Shortcut[]).find((name) => SHORTCUTS[name] === code);
}

/** Runs the shortcut of a key press; true when the key was taken. */
export function dispatchShortcut(event: ShortcutEvent): boolean {
  const name = shortcutOf(event.code);
  if (name === undefined) return false;
  const binding = bindings.get(name);
  if (!binding?.enabled()) return false;
  event.preventDefault();
  if (event.repeat !== true || REPEATING.has(name)) binding.run();
  return true;
}

/** The one keydown listener of the shortcuts. */
export function listenShortcuts(target: EventTarget): void {
  target.addEventListener('keydown', (event) => {
    dispatchShortcut(event as KeyboardEvent);
  });
}
