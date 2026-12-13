import { parseDsk, type DiskImage } from '../disk/dsk';
import { serializeDsk } from '../disk/dsk-writer';
import type { Disc } from './disc-set';
import type { StoredFile } from './storage';

/** The part of the browser store a drive keeps its discs in. */
export interface DiscStore {
  keys(): Promise<string[]>;
  get(key: string): Promise<StoredFile | undefined>;
  put(key: string, file: StoredFile): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface SavedDisc {
  disk: DiskImage;
  name: string;
  /** The CPC had written to it. */
  modified: boolean;
}

/** The discs a drive held in the previous visit, and which one was in it. */
export interface SavedDiscs {
  discs: Disc[];
  slot: number;
}

/**
 * Where the drive's set is kept: the disc in the drive under the drive's own
 * key (as before sets existed, so a disc saved then still comes back), each
 * disc of a set of several under key-set-<its place>.
 */
export const setKey = (key: string, slot: number): string => `${key}-set-${slot}`;

/** The saved disc, or undefined when it cannot be read. */
function parseSaved(stored: StoredFile): SavedDisc | undefined {
  try {
    return { disk: parseDsk(stored.bytes), name: stored.name, modified: stored.modified ?? false };
  } catch (error) {
    console.warn('Dropping a saved disc that cannot be read', error);
    return undefined;
  }
}

/**
 * The set of discs a drive held in the previous visit, with the one that was
 * in the drive. Its copy under the set's keys may be older (it is saved there
 * when it is taken out): the drive's own key holds its latest writes. A disc
 * of the set that cannot be read is left out, the others still come back.
 */
export async function restoreSavedDiscs(store: DiscStore, key: string): Promise<SavedDiscs | undefined> {
  const stored = await store.get(key).catch(() => undefined);
  if (!stored) return undefined;
  const inDrive = parseSaved(stored);
  if (!inDrive) {
    // A copy that cannot be read is dropped: it must not keep the CPC from starting.
    await store.remove(key).catch(() => undefined);
    return undefined;
  }
  if (stored.slot === undefined) return { discs: [inDrive], slot: 0 };
  const discs: Disc[] = [];
  let slot = -1;
  for (let at = 0; ; at++) {
    const other = await store.get(setKey(key, at)).catch(() => undefined);
    if (!other) break;
    if (at === stored.slot) {
      slot = discs.length;
      discs.push(inDrive);
      continue;
    }
    const disc = parseSaved(other);
    if (disc) discs.push(disc);
  }
  if (slot < 0) {
    // The set's copies are gone (cleared, or never written): the disc in the drive is enough.
    slot = discs.length;
    discs.push(inDrive);
  }
  return { discs, slot };
}

/** The record of a disc in the store. */
function record(disc: Disc, slot?: number): StoredFile {
  const file: StoredFile = { name: disc.name, bytes: serializeDsk(disc.disk), modified: disc.modified };
  if (slot !== undefined) file.slot = slot;
  return file;
}

/**
 * Saves the disc in the drive, the one the CPC writes to. In a set of
 * several, it also says its place, for restoreSavedDiscs.
 */
export function saveDiscInDrive(store: DiscStore, key: string, disc: Disc, slot?: number): Promise<void> {
  return store.put(key, record(disc, slot));
}

/** Saves a disc of the set under its place, when it is taken out of the drive or the set is new. */
export function saveDiscOfSet(store: DiscStore, key: string, disc: Disc, slot: number): Promise<void> {
  return store.put(setKey(key, slot), record(disc));
}

/**
 * Saves a new set in place of the drive's previous one: the copies of the
 * old set are removed first, so none of them comes back with the new one.
 * A set of one disc keeps only the drive's own key; no discs removes it too.
 */
export async function saveDiscSet(
  store: DiscStore,
  key: string,
  discs: readonly Disc[],
  slot: number,
): Promise<void> {
  const prefix = setKey(key, 0).slice(0, -1);
  const old = (await store.keys()).filter((name) => name.startsWith(prefix));
  for (const name of old) await store.remove(name);
  const current = discs.at(slot);
  if (!current) {
    await store.remove(key);
    return;
  }
  if (discs.length === 1) {
    await saveDiscInDrive(store, key, current);
    return;
  }
  for (const [at, disc] of discs.entries()) await saveDiscOfSet(store, key, disc, at);
  await saveDiscInDrive(store, key, current, slot);
}
