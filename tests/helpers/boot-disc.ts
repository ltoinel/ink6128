import type { Cpc } from '../../src/cpc/cpc';
import { loadSnapshot } from '../../src/cpc/snapshot';
import { parseDsk } from '../../src/disk/dsk';
import { buildDisc } from '../../disks/lib/load';
import { DiscPlayer } from '../../disks/lib/player';
import { nodeCpc6128, readRoms } from '../../scripts/roms';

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

export interface DiscOptions {
  /** The machine draws its frames (off by default: see Video.drawsPicture). */
  picture?: boolean;
}

type Disc = Awaited<ReturnType<typeof buildDisc>>;

/** A player on a new CPC 6128 for the disc's program. */
function player(disc: Disc, { picture = false }: DiscOptions): DiscPlayer {
  const cpc = nodeCpc6128({}, readRoms());
  cpc.video.drawsPicture = picture;
  return new DiscPlayer(cpc, { ...disc.extension, symbols: disc.symbols });
}

function booted(player: DiscPlayer): BootedDisc {
  return {
    cpc: player.cpc,
    symbols: player.symbols,
    symbol: (name) => player.symbol(name),
    input: player,
  };
}

/**
 * A CPC 6128 that has booted disks/<id>/ as the Disks screen does: the disc
 * built by its build.ts, the command it suggests typed after the firmware's
 * start-up. The program is still loading when it returns: wait with
 * input.until().
 */
export async function bootDisc(id: string, options: DiscOptions = {}): Promise<BootedDisc> {
  const disc = await buildDisc(id);
  const machine = player(disc, options);
  machine.boot(parseDsk(disc.disk));
  return booted(machine);
}

/**
 * Resumes a snapshot of disks/<id>/ running (see loadTitle() in
 * machines.ts): each call gives a new machine, with the disc in drive A.
 */
export async function resumeDisc(
  id: string,
  snapshot: Uint8Array,
): Promise<(options?: DiscOptions) => BootedDisc> {
  const disc = await buildDisc(id);
  return (options = {}) => {
    const machine = player(disc, options);
    loadSnapshot(machine.cpc, snapshot);
    machine.cpc.insertDisk(parseDsk(disc.disk));
    return booted(machine);
  };
}
