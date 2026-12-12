/**
 * The snapshots the tests start from, by name, and how each is made. Made
 * without Vitest, so that tests/global-setup.ts can make them once for the
 * run (see snapshots.ts).
 */
import { bootReady, loadTitle } from './machines';
import { auroraHalfway, bloblinsHalfway } from './play-throughs';

/** Each snapshot, and the test files that start from it. */
export const SNAPSHOT_USERS = {
  ready: ['firmware', 'basic-syntax', 'basic-examples', 'disks'],
  aurora: ['aurora'],
  'aurora-halfway': ['aurora'],
  bloblins: ['bloblins'],
  'bloblins-halfway': ['bloblins'],
} as const;
export type SnapshotName = keyof typeof SNAPSHOT_USERS;

/** Makes a snapshot; `get` gives another one it starts from (made once). */
export async function makeSnapshot(
  name: SnapshotName,
  get: (name: SnapshotName) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  switch (name) {
    case 'ready':
      return bootReady();
    case 'aurora':
    case 'bloblins':
      return loadTitle(name);
    case 'aurora-halfway':
      return auroraHalfway(await get('aurora'));
    case 'bloblins-halfway':
      return bloblinsHalfway(await get('bloblins'));
  }
}

/** Snapshots made at most once each, by name. */
export function snapshotCache(
  first: (name: SnapshotName) => Uint8Array | undefined = () => undefined,
): (name: SnapshotName) => Promise<Uint8Array> {
  const made = new Map<SnapshotName, Promise<Uint8Array>>();
  const get = (name: SnapshotName): Promise<Uint8Array> => {
    let snapshot = made.get(name);
    if (!snapshot) {
      const given = first(name);
      snapshot = given ? Promise.resolve(given) : makeSnapshot(name, get);
      made.set(name, snapshot);
    }
    return snapshot;
  };
  return get;
}
