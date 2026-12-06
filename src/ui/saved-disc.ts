import { parseDsk, type DiskImage } from '../disk/dsk';
import type { StoredFile } from './storage';

/** The part of the browser store a drive reads its saved disc from. */
export interface DiscStore {
  get(key: string): Promise<StoredFile | undefined>;
  remove(key: string): Promise<void>;
}

export interface SavedDisc {
  disk: DiskImage;
  name: string;
  /** The CPC had written to it. */
  modified: boolean;
}

/**
 * The disc a drive held in the previous visit, if any. A copy that cannot be
 * read is dropped from the store: it must not keep the CPC from starting.
 */
export async function restoreSavedDisc(store: DiscStore, key: string): Promise<SavedDisc | undefined> {
  const stored = await store.get(key).catch(() => undefined);
  if (!stored) return undefined;
  try {
    return { disk: parseDsk(stored.bytes), name: stored.name, modified: stored.modified ?? false };
  } catch (error) {
    console.warn('Dropping a saved disc that cannot be read', error);
    await store.remove(key).catch(() => undefined);
    return undefined;
  }
}
