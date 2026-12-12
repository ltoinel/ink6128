/**
 * The snapshots the tests start from. Booting the firmware or loading a game
 * takes seconds of the CPC's time, ten times longer under coverage.
 * tests/global-setup.ts makes them once for the run, outside the coverage,
 * and each test resumes one in a new machine. When the run did not make one
 * (the watch mode), a test file makes it the first time it is asked for:
 * Vitest gives every file its own copy of this module.
 */
import { inject } from 'vitest';
import { CPU_CLOCK, type Cpc } from '../../src/cpc/cpc';
import { loadSnapshot } from '../../src/cpc/snapshot';
import { KeyboardInput } from '../../src/input';
import { nodeCpc6128 } from '../../scripts/roms';
import { resumeDisc, type BootedDisc, type DiscOptions } from './boot-disc';
import { bootReady, testRoms, type TitleId } from './machines';
import { snapshotCache, type SnapshotName } from './snapshot-makers';

declare module 'vitest' {
  interface ProvidedContext {
    /** Snapshots made by tests/global-setup.ts, in base64, by name. */
    snapshots: Partial<Record<SnapshotName, string>>;
  }
}

let ready: Uint8Array | undefined;

/** The snapshot the run made, if it did. */
function provided(name: SnapshotName): Uint8Array | undefined {
  const base64 = inject('snapshots')[name];
  return base64 === undefined ? undefined : new Uint8Array(Buffer.from(base64, 'base64'));
}

/** A snapshot of a CPC 6128 just booted to the BASIC Ready prompt. */
export function readySnapshot(): Uint8Array {
  ready ??= provided('ready') ?? bootReady();
  return ready;
}

/** A snapshot by name: the one the run made, or made the first time it is asked for. */
export const snapshot = snapshotCache(provided);

export interface ReadyCpc {
  cpc: Cpc;
  /** The keyboard as the page's paste feeds it, ticked every frame. */
  input: KeyboardInput;
}

/** A frame of the CPC's 50 Hz picture. */
const FRAME = CPU_CLOCK / 50;

/**
 * A new CPC 6128 resumed from a snapshot (the Ready prompt of readySnapshot()
 * unless told otherwise). With `picture`, it draws, and has drawn a whole
 * frame of the screen.
 */
export function readyCpc(snapshot: Uint8Array = readySnapshot(), { picture = false } = {}): ReadyCpc {
  const cpc = nodeCpc6128({}, testRoms());
  loadSnapshot(cpc, snapshot);
  cpc.video.drawsPicture = picture;
  const input = new KeyboardInput(cpc.keyboard);
  cpc.onFrame = () => {
    input.tick();
  };
  // a whole frame from a frame flyback to the next: the snapshot restarts the CRTC mid-picture
  if (picture) cpc.run(2 * FRAME);
  return { cpc, input };
}

/** A game at a snapshot (its title unless told otherwise): each call resumes it in a new machine. */
export async function gameAt(
  id: TitleId,
  name: SnapshotName = id,
): Promise<(options?: DiscOptions) => BootedDisc> {
  return resumeDisc(id, await snapshot(name));
}
