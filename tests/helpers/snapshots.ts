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
import { bootReady, loadTitle, testRoms, type TitleId } from './machines';

/** Each snapshot, and the test files that start from it. */
export const SNAPSHOT_USERS = {
  ready: ['firmware', 'basic-syntax', 'basic-examples', 'disks'],
  aurora: ['aurora'],
  bloblins: ['bloblins'],
} as const;
export type SnapshotName = keyof typeof SNAPSHOT_USERS;

declare module 'vitest' {
  interface ProvidedContext {
    /** Snapshots made by tests/global-setup.ts, in base64, by name. */
    snapshots: Partial<Record<SnapshotName, string>>;
  }
}

const made = new Map<SnapshotName, Uint8Array>();

/** The snapshot the run made, if it did. */
function provided(name: SnapshotName): Uint8Array | undefined {
  const base64 = inject('snapshots')[name];
  return base64 === undefined ? undefined : new Uint8Array(Buffer.from(base64, 'base64'));
}

/** A snapshot of a CPC 6128 just booted to the BASIC Ready prompt. */
export function readySnapshot(): Uint8Array {
  let snapshot = made.get('ready');
  if (!snapshot) {
    snapshot = provided('ready') ?? bootReady();
    made.set('ready', snapshot);
  }
  return snapshot;
}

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

/** A snapshot of a game's title, loaded from its disc (see loadTitle()). */
export async function titleSnapshot(id: TitleId): Promise<Uint8Array> {
  let snapshot = made.get(id);
  if (!snapshot) {
    snapshot = provided(id) ?? (await loadTitle(id));
    made.set(id, snapshot);
  }
  return snapshot;
}

/** A game at its title: each call resumes it in a new machine. */
export async function gameAtTitle(id: TitleId): Promise<(options?: DiscOptions) => BootedDisc> {
  return resumeDisc(id, await titleSnapshot(id));
}
