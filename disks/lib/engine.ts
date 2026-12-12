/**
 * The game engine of disks/lib/asm, for a disc's build.ts: where its files
 * are, to add to the folders INCLUDE looks in (after the game's own, so that
 * a game may keep its own copy of a file).
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The folder of the engine's assembly files. */
export const ENGINE_DIR = join(dirname(fileURLToPath(import.meta.url)), 'asm');

/** The engine's files, in the order a game includes them: code, then its variables. */
export const ENGINE_FILES = {
  code: ['hw.asm', 'input.asm', 'screen.asm', 'text.asm', 'music.asm'],
  variables: ['hw_vars.asm', 'input_vars.asm', 'screen_vars.asm', 'text_vars.asm', 'music_vars.asm'],
} as const;
