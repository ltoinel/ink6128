/**
 * What a game offers the emulator page. Each game lives in its own folder,
 * games/<id>/, whose game.ts exports `game`: scripts/build-games.ts builds
 * them all into public/games/, where the Disks screen finds them.
 */
export interface GameEntry {
  title: string;
  /** One line under the disc. */
  tagline: string;
  /** The label's paper colour (CSS), around the picture. */
  labelColour: string;
  /** The disc image (.dsk bytes). Its BASIC loader is what the page runs. */
  disk(): Uint8Array;
  /** The picture on the disc label, as a PNG. */
  label(): Uint8Array;
}
