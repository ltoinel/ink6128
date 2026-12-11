/**
 * The page's settings (language, tab, filter, editor draft) kept in
 * localStorage, without ever breaking the page. A browser that blocks site
 * storage throws a SecurityError on any use of localStorage, and a full one
 * throws a QuotaExceededError on a write: here a read then finds nothing, a
 * write is kept in memory for this visit and reported as refused.
 */

/** The part of localStorage the page uses. */
export interface SettingStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export class SafeStorage implements SettingStore {
  /** Values written in this visit: the store reads them back even when the browser refused them. */
  private readonly memory = new Map<string, string>();

  /** backing gives the browser's localStorage; reading it may throw too. */
  constructor(private readonly backing: () => SettingStore) {}

  getItem(key: string): string | null {
    const kept = this.memory.get(key);
    if (kept !== undefined) return kept;
    try {
      return this.backing().getItem(key);
    } catch {
      return null;
    }
  }

  /** Writes a value; false when the browser refused to keep it (it still lasts this visit). */
  setItem(key: string, value: string): boolean {
    this.memory.set(key, value);
    try {
      this.backing().setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }
}

/** The page's settings, on the browser's localStorage (looked up at each use). */
export const settings = new SafeStorage(() => localStorage);
