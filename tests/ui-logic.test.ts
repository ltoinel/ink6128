import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBlankDisk, serializeDsk } from '../src/disk/dsk-writer';
import { debounce } from '../src/ui/debounce';
import { fileKind } from '../src/ui/file-kind';
import { restoreSavedDisc, type DiscStore } from '../src/ui/saved-disc';
import type { StoredFile } from '../src/ui/storage';

describe('files opened or dropped on the page', () => {
  it('routes them by extension, whatever the case', () => {
    expect(fileKind('game.sna')).toBe('snapshot');
    expect(fileKind('GAME.SNA')).toBe('snapshot');
    expect(fileKind('tape.cdt')).toBe('tape');
    expect(fileKind('Tape.TZX')).toBe('tape');
    expect(fileKind('disc.dsk')).toBe('disc');
  });

  it('tries anything else as a disc', () => {
    expect(fileKind('notes.txt')).toBe('disc');
    expect(fileKind('sna')).toBe('disc');
  });
});

describe('debounce', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs once, a delay after the last call', () => {
    vi.useFakeTimers();
    const action = vi.fn();
    const call = debounce(action, 1000);
    call();
    vi.advanceTimersByTime(600);
    call();
    vi.advanceTimersByTime(600);
    expect(action).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    expect(action).toHaveBeenCalledOnce();
    call();
    vi.advanceTimersByTime(1000);
    expect(action).toHaveBeenCalledTimes(2);
  });
});

describe('the disc a drive kept between visits', () => {
  const store = (file: StoredFile | undefined): DiscStore & { removed: string[] } => {
    const removed: string[] = [];
    return {
      removed,
      get: () => Promise.resolve(file),
      remove: (key) => {
        removed.push(key);
        return Promise.resolve();
      },
    };
  };

  it('comes back with its name and modified mark', async () => {
    const saved = await restoreSavedDisc(
      store({ name: 'work.dsk', bytes: serializeDsk(createBlankDisk()), modified: true }),
      'drive-A',
    );
    expect(saved?.name).toBe('work.dsk');
    expect(saved?.modified).toBe(true);
    expect(saved?.disk.tracks.length).toBeGreaterThan(0);
  });

  it('is nothing when none was kept or the store cannot be read', async () => {
    expect(await restoreSavedDisc(store(undefined), 'drive-A')).toBeUndefined();
    const broken: DiscStore = {
      get: () => Promise.reject(new Error('IndexedDB unavailable')),
      remove: () => Promise.resolve(),
    };
    expect(await restoreSavedDisc(broken, 'drive-A')).toBeUndefined();
  });

  it('is dropped from the store when damaged, without throwing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const damaged = store({ name: 'bad.dsk', bytes: Uint8Array.of(1, 2, 3) });
    await expect(restoreSavedDisc(damaged, 'drive-B')).resolves.toBeUndefined();
    expect(damaged.removed).toEqual(['drive-B']);
    const stuck: DiscStore = {
      get: () => Promise.resolve({ name: 'bad.dsk', bytes: new Uint8Array(0) }),
      remove: () => Promise.reject(new Error('IndexedDB unavailable')),
    };
    await expect(restoreSavedDisc(stuck, 'drive-A')).resolves.toBeUndefined();
    warn.mockRestore();
  });
});
