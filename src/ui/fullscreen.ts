/**
 * How the monitor fills the screen. Safari on iPhone only lets a video go
 * fullscreen and older Safari on iPad only knows the prefixed method, so the
 * page falls back to the monitor covering the whole page.
 */
export type FullscreenWay = 'standard' | 'webkit' | 'page';

/** The fullscreen methods an element may or may not have. */
export interface FullscreenCapable {
  readonly requestFullscreen?: unknown;
  readonly webkitRequestFullscreen?: unknown;
}

/** The best way this browser offers to put the element fullscreen. */
export function fullscreenWay(element: FullscreenCapable): FullscreenWay {
  if (typeof element.requestFullscreen === 'function') return 'standard';
  if (typeof element.webkitRequestFullscreen === 'function') return 'webkit';
  return 'page';
}

/** What a press on the Fullscreen button does. */
export type FullscreenAction =
  'leave-page' | 'leave-browser' | 'enter-standard' | 'enter-webkit' | 'enter-page';

/** The state the Fullscreen button acts on. */
export interface FullscreenState {
  /** The browser shows an element fullscreen. */
  readonly browser: boolean;
  /** The monitor covers the page (the fallback). */
  readonly page: boolean;
}

/** A press leaves whichever fullscreen is on, or enters the best one there is. */
export function fullscreenAction(state: FullscreenState, way: FullscreenWay): FullscreenAction {
  if (state.page) return 'leave-page';
  if (state.browser) return 'leave-browser';
  return `enter-${way}`;
}

/** The part of screen.orientation a phone browser offers; desktop browsers refuse the lock. */
export interface OrientationLock {
  lock?: (orientation: 'landscape') => Promise<void>;
  unlock?: () => void;
}

/**
 * Turns a phone to landscape, the shape of the CPC's picture. A browser
 * without the lock, or one that refuses it (any desktop, Safari), leaves the
 * screen as it is: it says false and throws nothing.
 */
export async function lockLandscape(orientation: OrientationLock | undefined): Promise<boolean> {
  if (orientation?.lock === undefined) return false;
  try {
    await orientation.lock('landscape');
    return true;
  } catch {
    return false;
  }
}

/** Gives the screen its free rotation back after fullscreen; nothing to do where there was no lock. */
export function unlockOrientation(orientation: OrientationLock | undefined): void {
  try {
    orientation?.unlock?.();
  } catch {
    // Some browsers throw when nothing was locked.
  }
}
