/**
 * The names and tooltips of the machine buttons, which show an icon only:
 * what a screen reader announces (aria-label) and what the mouse shows
 * (title) for each state. Kept apart from the DOM so that it is tested in Node;
 * src/ui/toolbar.ts puts them on the buttons.
 */
import type { MessageKey } from '../i18n/en';
import type { IconName } from './icons';
import { SHORTCUTS } from './shortcuts';

/** What a button shows and says. */
export interface ButtonFace {
  readonly icon: IconName;
  /** The accessible name. */
  readonly name: MessageKey;
  /** The tooltip, when it says more than the name. */
  readonly title?: MessageKey;
}

/** Pause is an action, not a toggle: its name says what a press does, its tooltip adds the key. */
export function pauseFace(paused: boolean): ButtonFace & { readonly key: string } {
  const key = SHORTCUTS.pause;
  return paused
    ? { icon: 'play', name: 'toolbar.resume', key }
    : { icon: 'pause', name: 'toolbar.pause', key };
}

/** Where the sound output stands. */
export interface SoundState {
  /** The audio output has started (it needs a first click or key press). */
  readonly running: boolean;
  readonly muted: boolean;
  /** The browser refused to start audio. */
  readonly failed: boolean;
}

/** Sound is heard: the toggle is pressed. */
export function soundOn(state: SoundState): boolean {
  return state.running && !state.muted;
}

/**
 * Sound is a toggle: a fixed name, its state in aria-pressed, and the tooltip
 * telling the state (or that sound waits for a first click, or is unavailable).
 */
export function soundFace(state: SoundState): ButtonFace {
  const on = soundOn(state);
  const title: MessageKey = state.failed
    ? 'toolbar.noSound'
    : !state.running
      ? 'toolbar.sound.title'
      : on
        ? 'toolbar.soundOn'
        : 'toolbar.soundOff';
  return { icon: on ? 'sound-on' : 'sound-off', name: 'toolbar.sound', title };
}

/**
 * The display filter at start-up: ?filter= in the address, then the one kept
 * from the last visit, then the default, among the filters this browser can draw.
 */
export function initialFilter<F extends string>(
  search: string,
  saved: string | null,
  available: readonly F[],
  fallback: F,
): F {
  const wanted = new URLSearchParams(search).get('filter') ?? saved;
  return available.find((filter) => filter === wanted) ?? fallback;
}
