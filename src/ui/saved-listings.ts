import type { StoredFile } from './storage';

/**
 * Listings kept in the browser share the IndexedDB store of the discs and save
 * states, under keys of their own: no new store, so no database upgrade.
 */
const KEY_PREFIX = 'listing:';
/** Long enough for a title, short enough for the list beside the editor. */
export const MAX_LISTING_NAME = 40;

/** The part of the browser store the saved listings live in. */
export interface ListingStore {
  keys(): Promise<string[]>;
  get(key: string): Promise<StoredFile | undefined>;
  put(key: string, file: StoredFile): Promise<void>;
  remove(key: string): Promise<void>;
}

const keyOf = (name: string): string => `${KEY_PREFIX}${name}`;

/** A name typed for a listing, tidied up; undefined when nothing is left of it. */
export function listingName(typed: string | null): string | undefined {
  const name = (typed ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_LISTING_NAME).trim();
  return name || undefined;
}

/** The BASIC listings kept in the browser, by name, between visits. */
export class SavedListings {
  constructor(private readonly store: ListingStore) {}

  /** The names of the saved listings, in alphabetical order whatever the case. */
  async names(): Promise<string[]> {
    const keys = await this.store.keys();
    return keys
      .filter((key) => key.startsWith(KEY_PREFIX))
      .map((key) => key.slice(KEY_PREFIX.length))
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }

  async has(name: string): Promise<boolean> {
    return (await this.store.get(keyOf(name))) !== undefined;
  }

  /** The text of a saved listing, or undefined if there is none of that name. */
  async open(name: string): Promise<string | undefined> {
    const file = await this.store.get(keyOf(name));
    return file && new TextDecoder().decode(file.bytes);
  }

  /** Keeps the listing under that name, replacing one of the same name. */
  async save(name: string, text: string): Promise<void> {
    await this.store.put(keyOf(name), { name, bytes: new TextEncoder().encode(text) });
  }

  async remove(name: string): Promise<void> {
    await this.store.remove(keyOf(name));
  }
}
