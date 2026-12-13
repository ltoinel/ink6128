import type { DiskImage } from '../disk/dsk';

/** One disc of a drive's set: its image, its file name, and whether the CPC wrote to it. */
export interface Disc {
  readonly disk: DiskImage;
  readonly name: string;
  modified: boolean;
}

/**
 * Names in the order a person reads them: numbers by value and case ignored,
 * so "Game (Disk 2).dsk" comes before "Game (Disk 10).dsk" and "side a"
 * before "Side B".
 */
const naturalOrder = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/**
 * The files of a multi-disc game in the order they are inserted. Games came
 * on several discs or on both sides of one (an image per side), and their
 * files are named that way: Disk 1, Disk 2, Side A, Side B.
 */
export function orderDiscs<T extends { readonly name: string }>(discs: readonly T[]): T[] {
  return [...discs].sort((a, b) => naturalOrder.compare(a.name, b.name));
}

/**
 * The discs a drive can take, one of them in the drive: a game sold on
 * several discs, or on both sides of one, asks for the next one while it
 * loads ("Insert disc 2 and press a key"). The disc taken out keeps what the
 * CPC wrote to it, as a real one does.
 */
export class DiscSet {
  private discs: Disc[] = [];
  private at = 0;

  /** The discs in their order. */
  get all(): readonly Disc[] {
    return this.discs;
  }

  get size(): number {
    return this.discs.length;
  }

  /** The place of the disc in the drive. */
  get slot(): number {
    return this.at;
  }

  /** The disc in the drive (undefined when the set is empty). */
  get current(): Disc | undefined {
    return this.discs[this.at];
  }

  /** There is another disc to put in. */
  get swappable(): boolean {
    return this.discs.length > 1;
  }

  /** Takes these discs, with the one at slot in the drive (an empty list empties the set). */
  replace(discs: readonly Disc[], slot = 0): void {
    this.discs = [...discs];
    this.at = Math.min(Math.max(slot, 0), Math.max(discs.length - 1, 0));
  }

  /** Puts the disc at slot in the drive. A slot outside the set changes nothing. */
  select(slot: number): Disc | undefined {
    if (slot < 0 || slot >= this.discs.length) return undefined;
    this.at = slot;
    return this.current;
  }

  /** Puts the next disc in, the first one after the last. */
  next(): Disc | undefined {
    return this.discs.length === 0 ? undefined : this.select((this.at + 1) % this.discs.length);
  }
}
