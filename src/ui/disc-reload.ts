/**
 * Discs rebuilt while `npm run dev` runs: the dev server (scripts/disk-watch.ts)
 * rebuilds a disc of disks/ when one of its files is saved, and tells the page
 * with one of these events. The page boots the disc again only if it is the one
 * running. No DOM here; main.ts listens to the events, in development only.
 */
import type { GameListing } from './game-list';

/** Sent when a disc was rebuilt into public/disks/. */
export const DISC_BUILT_EVENT = 'ink6128:disc-built';
/** Sent when a disc's build failed: an assembler error names the file and the line. */
export const DISC_FAILED_EVENT = 'ink6128:disc-failed';

export interface DiscBuilt {
  /** The disc's folder name in disks/. */
  id: string;
}

export interface DiscFailed {
  id: string;
  /** The build's error, such as "vars.asm:12: Unknown instruction". */
  message: string;
}

/** The game the page last started from the Disks screen or a shared link. */
export interface StartedGame {
  id: string;
  /** Its .dsk name, under which it went in drive A. */
  disk: string;
}

/**
 * Whether a rebuilt disc must be booted again: only when it is the game the
 * page started and that disc is still in drive A. Any other disc, a disc of
 * the user's in drive A, or no game started: the machine is left alone.
 */
export function rebootsAfterBuild(
  built: string,
  started: StartedGame | undefined,
  driveA: string | undefined,
): boolean {
  return started?.id === built && driveA === started.disk;
}

/** The disc's title for messages: from the list when it is there (a new disc is not yet). */
export function discTitle(id: string, games: readonly GameListing[]): string {
  return games.find((game) => game.id === id)?.title ?? id;
}

// The events' payloads, for import.meta.hot.on() and server.ws.send().
declare module 'vite/types/customEvent.d.ts' {
  interface CustomEventMap {
    [DISC_BUILT_EVENT]: DiscBuilt;
    [DISC_FAILED_EVENT]: DiscFailed;
  }
}
