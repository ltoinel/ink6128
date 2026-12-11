import type { Cpc } from '../../src/cpc/cpc';
import { parseDsk } from '../../src/disk/dsk';
import { buildDisc } from '../../disks/lib/load';
import { DiscPlayer } from '../../disks/lib/player';
import { nodeCpc6128 } from '../../scripts/roms';

/** The player's keys and time, for a test that plays the disc. */
export type DiscInput = Pick<DiscPlayer, 'press' | 'release' | 'hold' | 'run' | 'until' | 'keys'>;

export interface BootedDisc {
  cpc: Cpc;
  /** The assembler's symbols (empty for a disc without assembled code). */
  symbols: ReadonlyMap<string, number>;
  /** A symbol's value, any case; throws when the build has none of that name. */
  symbol: (name: string) => number;
  input: DiscInput;
}

/**
 * A CPC 6128 that has booted disks/<id>/ as the Disks screen does: the disc
 * built by its build.ts, the command it suggests typed after the firmware's
 * start-up. The program is still loading when it returns: wait with
 * input.until().
 */
export async function bootDisc(id: string): Promise<BootedDisc> {
  const disc = await buildDisc(id);
  const player = new DiscPlayer(nodeCpc6128(), { ...disc.extension, symbols: disc.symbols });
  player.boot(parseDsk(disc.disk));
  return {
    cpc: player.cpc,
    symbols: player.symbols,
    symbol: (name) => player.symbol(name),
    input: player,
  };
}
