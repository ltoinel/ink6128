import { afterEach, describe, expect, it, vi } from 'vitest';
import { FILE_TYPE, readFile, writeFile } from '../src/disk/amsdos';
import { createBlankDisk, serializeDsk } from '../src/disk/dsk-writer';
import {
  basicFiles,
  discFileName,
  fileName,
  hasFile,
  listedName,
  openBasicFile,
  readEditorState,
  saveBasicFile,
} from '../src/ui/basic-files';
import { debounce } from '../src/ui/debounce';
import { parseDsk } from '../src/disk/dsk';
import { parseTzx } from '../src/tape/tzx';
import { fileKind, openMedium, splitDropped } from '../src/ui/file-kind';
import { DiscSet, orderDiscs, type Disc } from '../src/ui/disc-set';
import {
  restoreSavedDiscs,
  saveDiscInDrive,
  saveDiscOfSet,
  saveDiscSet,
  type DiscStore,
  type SavedDiscs,
} from '../src/ui/saved-disc';
import { listingName, MAX_LISTING_NAME, SavedListings, type ListingStore } from '../src/ui/saved-listings';
import type { StoredFile } from '../src/ui/storage';

describe('files opened or dropped on the page', () => {
  it('routes them by extension, whatever the case', () => {
    expect(fileKind('game.sna')).toBe('snapshot');
    expect(fileKind('GAME.SNA')).toBe('snapshot');
    expect(fileKind('tape.cdt')).toBe('tape');
    expect(fileKind('Tape.TZX')).toBe('tape');
    expect(fileKind('disc.dsk')).toBe('disc');
  });

  it('refuses anything else, so that a mistaken drop never reaches a drive', () => {
    expect(fileKind('photo.png')).toBe('unknown');
    expect(fileKind('game.zip')).toBe('unknown');
    expect(fileKind('listing.bas')).toBe('unknown');
    expect(fileKind('sna')).toBe('unknown');
  });
});

describe('a disc or a tape read from a file', () => {
  const blank = serializeDsk(createBlankDisk());

  it('gives the medium it holds', async () => {
    const opened = await openMedium(new Blob([new Uint8Array(blank)]), parseDsk);
    expect('medium' in opened && opened.medium.tracks.length).toBeGreaterThan(0);
  });

  it('is refused, with the reason, when it cannot be read', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Uint8Array(300)]);
    expect(await openMedium(new Blob([png]), parseDsk)).toEqual({ refused: 'Not a CPC disk image (.DSK)' });
    expect(await openMedium(new Blob([png]), parseTzx)).toEqual({
      refused: 'Not a tape image (.CDT / .TZX)',
    });
  });

  it('is refused when the file itself cannot be read', async () => {
    const unreadable = { arrayBuffer: () => Promise.reject(new Error('File gone')) } as unknown as Blob;
    expect(await openMedium(unreadable, parseDsk)).toEqual({ refused: 'File gone' });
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

  it('drops a pending call when cancelled', () => {
    vi.useFakeTimers();
    const action = vi.fn();
    const call = debounce(action, 1000);
    call();
    call.cancel();
    vi.advanceTimersByTime(2000);
    call.flush();
    expect(action).not.toHaveBeenCalled();
    call();
    vi.advanceTimersByTime(1000);
    expect(action).toHaveBeenCalledOnce();
  });

  it('runs a pending call at once when flushed, and only that one', () => {
    vi.useFakeTimers();
    const action = vi.fn();
    const call = debounce(action, 1000);
    call.flush();
    expect(action).not.toHaveBeenCalled();
    call();
    vi.advanceTimersByTime(300);
    call.flush();
    expect(action).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(2000);
    call.flush();
    expect(action).toHaveBeenCalledOnce();
  });
});

describe('the discs a drive kept between visits', () => {
  /** A store in memory, with the keys it was asked to remove. */
  const memoryStore = (
    entries: Record<string, StoredFile> = {},
  ): DiscStore & {
    files: Map<string, StoredFile>;
    removed: string[];
  } => {
    const files = new Map(Object.entries(entries));
    const removed: string[] = [];
    return {
      files,
      removed,
      keys: () => Promise.resolve([...files.keys()]),
      get: (key) => Promise.resolve(files.get(key)),
      put: (key, file) => {
        files.set(key, file);
        return Promise.resolve();
      },
      remove: (key) => {
        removed.push(key);
        files.delete(key);
        return Promise.resolve();
      },
    };
  };
  const blank = (): Uint8Array => serializeDsk(createBlankDisk());
  const disc = (name: string, modified = false): Disc => ({ name, disk: createBlankDisk(), modified });
  const names = (saved: SavedDiscs | undefined): string[] => saved?.discs.map((d) => d.name) ?? [];

  it('comes back with its name and modified mark', async () => {
    const saved = await restoreSavedDiscs(
      memoryStore({ 'drive-A': { name: 'work.dsk', bytes: blank(), modified: true } }),
      'drive-A',
    );
    expect(saved?.slot).toBe(0);
    expect(saved?.discs[0].name).toBe('work.dsk');
    expect(saved?.discs[0].modified).toBe(true);
    expect(saved?.discs[0].disk.tracks.length).toBeGreaterThan(0);
  });

  it('is nothing when none was kept or the store cannot be read', async () => {
    expect(await restoreSavedDiscs(memoryStore(), 'drive-A')).toBeUndefined();
    const broken: DiscStore = {
      ...memoryStore(),
      get: () => Promise.reject(new Error('IndexedDB unavailable')),
    };
    expect(await restoreSavedDiscs(broken, 'drive-A')).toBeUndefined();
  });

  it('is dropped from the store when damaged, without throwing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const damaged = memoryStore({ 'drive-B': { name: 'bad.dsk', bytes: Uint8Array.of(1, 2, 3) } });
    await expect(restoreSavedDiscs(damaged, 'drive-B')).resolves.toBeUndefined();
    expect(damaged.removed).toEqual(['drive-B']);
    const stuck: DiscStore = {
      ...memoryStore({ 'drive-A': { name: 'bad.dsk', bytes: new Uint8Array(0) } }),
      remove: () => Promise.reject(new Error('IndexedDB unavailable')),
    };
    await expect(restoreSavedDiscs(stuck, 'drive-A')).resolves.toBeUndefined();
    warn.mockRestore();
  });

  it('brings a set back in its order, with the disc that was in the drive', async () => {
    const store = memoryStore();
    const discs = [disc('Game (Disk 1).dsk'), disc('Game (Disk 2).dsk'), disc('Game (Disk 3).dsk')];
    await saveDiscSet(store, 'drive-A', discs, 1);
    expect([...store.files.keys()].sort()).toEqual([
      'drive-A',
      'drive-A-set-0',
      'drive-A-set-1',
      'drive-A-set-2',
    ]);
    const saved = await restoreSavedDiscs(store, 'drive-A');
    expect(names(saved)).toEqual(['Game (Disk 1).dsk', 'Game (Disk 2).dsk', 'Game (Disk 3).dsk']);
    expect(saved?.slot).toBe(1);
  });

  it('keeps the latest writes of the disc in the drive, and those of the discs taken out', async () => {
    const store = memoryStore();
    await saveDiscSet(store, 'drive-A', [disc('save.dsk'), disc('game.dsk')], 0);
    // The CPC wrote to the save disc, then it was swapped for the game disc.
    const written = disc('save.dsk', true);
    await saveDiscInDrive(store, 'drive-A', written, 0);
    await saveDiscOfSet(store, 'drive-A', written, 0);
    await saveDiscInDrive(store, 'drive-A', disc('game.dsk'), 1);
    const saved = await restoreSavedDiscs(store, 'drive-A');
    expect(saved?.slot).toBe(1);
    expect(saved?.discs.map((d) => d.modified)).toEqual([true, false]);
    // In the drive, its own key wins over its older copy in the set.
    await saveDiscInDrive(store, 'drive-A', disc('game.dsk', true), 1);
    expect((await restoreSavedDiscs(store, 'drive-A'))?.discs[1].modified).toBe(true);
  });

  it('replaces the previous set entirely, down to one disc or none', async () => {
    const store = memoryStore();
    await saveDiscSet(store, 'drive-B', [disc('a.dsk'), disc('b.dsk'), disc('c.dsk')], 2);
    await saveDiscSet(store, 'drive-B', [disc('x.dsk'), disc('y.dsk')], 0);
    expect(names(await restoreSavedDiscs(store, 'drive-B'))).toEqual(['x.dsk', 'y.dsk']);
    await saveDiscSet(store, 'drive-B', [disc('only.dsk')], 0);
    expect([...store.files.keys()]).toEqual(['drive-B']);
    expect(store.files.get('drive-B')?.slot).toBeUndefined();
    await saveDiscSet(store, 'drive-B', [], 0);
    expect(store.files.size).toBe(0);
  });

  it("leaves the other drive's discs alone", async () => {
    const store = memoryStore();
    await saveDiscSet(store, 'drive-A', [disc('a1.dsk'), disc('a2.dsk')], 0);
    await saveDiscSet(store, 'drive-B', [disc('b1.dsk'), disc('b2.dsk')], 0);
    await saveDiscSet(store, 'drive-A', [], 0);
    expect(names(await restoreSavedDiscs(store, 'drive-B'))).toEqual(['b1.dsk', 'b2.dsk']);
  });

  it('brings back the readable discs of a set when one is damaged or its copies are gone', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const store = memoryStore();
    await saveDiscSet(store, 'drive-A', [disc('1.dsk'), disc('2.dsk'), disc('3.dsk')], 2);
    store.files.set('drive-A-set-0', { name: '1.dsk', bytes: Uint8Array.of(1) });
    const saved = await restoreSavedDiscs(store, 'drive-A');
    expect(names(saved)).toEqual(['2.dsk', '3.dsk']);
    expect(saved?.slot).toBe(1);
    for (const key of ['drive-A-set-0', 'drive-A-set-1', 'drive-A-set-2']) store.files.delete(key);
    const alone = await restoreSavedDiscs(store, 'drive-A');
    expect(names(alone)).toEqual(['3.dsk']);
    expect(alone?.slot).toBe(0);
    warn.mockRestore();
  });
});

describe('a set of discs in a drive', () => {
  const disc = (name: string): Disc => ({ name, disk: createBlankDisk(), modified: false });

  it('orders the files of a multi-disc game as a person reads them', () => {
    const files = [
      'Game (Disk 10).dsk',
      'game (disk 2) side b.dsk',
      'Game (Disk 1).dsk',
      'Game (Disk 2) Side A.dsk',
    ];
    expect(orderDiscs(files.map((name) => ({ name }))).map((file) => file.name)).toEqual([
      'Game (Disk 1).dsk',
      'Game (Disk 2) Side A.dsk',
      'game (disk 2) side b.dsk',
      'Game (Disk 10).dsk',
    ]);
  });

  it('puts the next disc in, and the first one after the last', () => {
    const set = new DiscSet();
    expect(set.current).toBeUndefined();
    expect(set.next()).toBeUndefined();
    expect(set.swappable).toBe(false);
    set.replace([disc('1.dsk'), disc('2.dsk'), disc('3.dsk')]);
    expect(set.size).toBe(3);
    expect(set.swappable).toBe(true);
    expect(set.current?.name).toBe('1.dsk');
    expect(set.next()?.name).toBe('2.dsk');
    expect(set.next()?.name).toBe('3.dsk');
    expect(set.next()?.name).toBe('1.dsk');
    expect(set.all.map((d) => d.name)).toEqual(['1.dsk', '2.dsk', '3.dsk']);
  });

  it('puts in the disc chosen, and ignores a place outside the set', () => {
    const set = new DiscSet();
    set.replace([disc('a.dsk'), disc('b.dsk')], 5);
    expect(set.slot).toBe(1);
    expect(set.select(0)?.name).toBe('a.dsk');
    expect(set.select(2)).toBeUndefined();
    expect(set.select(-1)).toBeUndefined();
    expect(set.slot).toBe(0);
    set.replace([], 3);
    expect(set.slot).toBe(0);
    expect(set.swappable).toBe(false);
  });
});

describe('the BASIC files of drive A in the editor', () => {
  it('lists the .BAS files of the disc, in order', () => {
    const disk = createBlankDisk();
    writeFile(disk, 'ZAP.BAS', Uint8Array.of(0x41));
    writeFile(disk, 'CODE.BIN', Uint8Array.of(1), { type: FILE_TYPE.binary, load: 0x4000 });
    writeFile(disk, 'MENU.BAS', Uint8Array.of(0x41));
    expect(basicFiles(disk)).toEqual(['MENU.BAS', 'ZAP.BAS']);
    expect(basicFiles(undefined)).toEqual([]);
  });

  it('also lists ASCII files without extension and tokenised files of any name', () => {
    const disk = createBlankDisk();
    // SAVE"ASC",A writes ASC with no extension.
    writeFile(disk, 'ASC', Uint8Array.of(0x41));
    writeFile(disk, 'NOTES.TXT', Uint8Array.of(0x41));
    writeFile(disk, 'LOADER', Uint8Array.of(1), { type: FILE_TYPE.binary, load: 0x4000 });
    writeFile(disk, 'GAME.PRG', Uint8Array.of(0, 0), { type: FILE_TYPE.basic, load: 0x170 });
    writeFile(disk, 'SECRET', Uint8Array.of(0, 0), { type: FILE_TYPE.protectedBasic, load: 0x170 });
    expect(basicFiles(disk)).toEqual(['ASC', 'GAME.PRG', 'SECRET']);
  });

  it('lists files of unusual names and leaves out a file it cannot read', () => {
    const disk = createBlankDisk();
    writeFile(disk, 'A.BAS', Uint8Array.of(0x41));
    writeFile(disk, 'BROKEN.BAS', Uint8Array.of(0x41));
    writeFile(disk, 'MENU.BAS', Uint8Array.of(0x41));
    const directory = disk.tracks[0][0].sectors[0].data;
    // Names another tool may write, which AMSDOS's own SAVE refuses.
    directory.set(
      Array.from('A+', (c) => c.charCodeAt(0)),
      1,
    );
    // A block pointer beyond the 180 blocks of a DATA disc.
    directory[32 + 16] = 200;
    expect(basicFiles(disk)).toEqual(['A+.BAS', 'MENU.BAS']);
  });

  it('keeps a file without extension under its name when saved back', () => {
    expect(fileName('ASC')).toBe('ASC.');
    expect(fileName('P.BAS')).toBe('P.BAS');
    expect(listedName('ASC.')).toBe('ASC');
    expect(listedName('P.BAS')).toBe('P.BAS');
    const disk = createBlankDisk();
    writeFile(
      disk,
      'ASC',
      Uint8Array.from('10 CLS\r\n', (c) => c.charCodeAt(0)),
    );
    expect(openBasicFile(disk, fileName('ASC'))).toBe('10 CLS\n');
    expect(saveBasicFile(disk, fileName('ASC'), '10 END')).toBe('ASC');
    expect(basicFiles(disk)).toEqual(['ASC']);
    expect(openBasicFile(disk, 'ASC.')).toBe('10 END\n');
    expect(() => openBasicFile(disk, 'gone.')).toThrow(/^GONE is not on the disc/);
  });

  it('names the file as AMSDOS does, PROGRAM.BAS when left empty', () => {
    expect(discFileName(' game ')).toBe('GAME.BAS');
    expect(discFileName('menu.txt')).toBe('MENU.TXT');
    expect(discFileName('')).toBe('PROGRAM.BAS');
  });

  it('opens a tokenised file and saves the listing back as ASCII', () => {
    const disk = createBlankDisk();
    // 10 CLS, saved in tokens.
    const program = Uint8Array.of(6, 0, 10, 0, 0x8a, 0, 0, 0);
    writeFile(disk, 'P.BAS', program, { type: FILE_TYPE.basic, load: 0x170 });
    expect(hasFile(disk, 'p')).toBe(true);
    expect(openBasicFile(disk, 'p')).toBe('10 CLS\n');
    expect(saveBasicFile(disk, 'p', '10 CLS\n20 PRINT "HI"\n')).toBe('P.BAS');
    const saved = readFile(disk, 'P.BAS') ?? new Uint8Array();
    expect(String.fromCharCode(...saved.subarray(0, 23))).toBe('10 CLS\r\n20 PRINT "HI"\r\n');
    expect(openBasicFile(disk, 'P.BAS')).toBe('10 CLS\n20 PRINT "HI"\n');
    expect(hasFile(disk, 'other')).toBe(false);
    expect(() => openBasicFile(disk, 'other')).toThrow(/OTHER.BAS is not on the disc/);
  });

  it('remembers where the listing comes from, and starts afresh from anything else', () => {
    const saved = { source: { kind: 'disc', name: 'P.BAS' }, changed: true, filename: 'P.BAS' };
    expect(readEditorState(JSON.stringify(saved))).toEqual(saved);
    const fresh = { source: undefined, changed: false, filename: 'PROGRAM' };
    expect(readEditorState(null)).toEqual(fresh);
    expect(readEditorState('not json')).toEqual(fresh);
    expect(readEditorState('42')).toEqual(fresh);
    expect(readEditorState('null')).toEqual(fresh);
    expect(readEditorState('{"source":{"kind":"tape","name":"x"},"changed":"yes"}')).toEqual(fresh);
    expect(readEditorState('{"source":{"kind":"browser","name":"Demo"}}').source).toEqual({
      kind: 'browser',
      name: 'Demo',
    });
  });
});

describe('the listings kept in the browser', () => {
  const memoryStore = (): ListingStore & { files: Map<string, StoredFile> } => {
    const files = new Map<string, StoredFile>();
    return {
      files,
      keys: () => Promise.resolve([...files.keys()]),
      get: (key) => Promise.resolve(files.get(key)),
      put: (key, file) => {
        files.set(key, file);
        return Promise.resolve();
      },
      remove: (key) => {
        files.delete(key);
        return Promise.resolve();
      },
    };
  };

  it('saves, lists, opens and deletes listings by name', async () => {
    const store = memoryStore();
    // The discs kept by the drives share the store, and are not listings.
    store.files.set('drive-A', { name: 'game.dsk', bytes: new Uint8Array() });
    const listings = new SavedListings(store);
    await listings.save('zebra', '10 PRINT "Z"\n');
    await listings.save('Alpha', '10 PRINT "Ä"\n');
    await listings.save('beta', '10 CLS\n');
    expect(await listings.names()).toEqual(['Alpha', 'beta', 'zebra']);
    expect(await listings.open('Alpha')).toBe('10 PRINT "Ä"\n');
    expect(await listings.has('beta')).toBe(true);
    await listings.save('beta', '20 END\n');
    expect(await listings.open('beta')).toBe('20 END\n');
    await listings.remove('beta');
    expect(await listings.has('beta')).toBe(false);
    expect(await listings.open('beta')).toBeUndefined();
    expect(await listings.names()).toEqual(['Alpha', 'zebra']);
    expect(store.files.has('drive-A')).toBe(true);
  });

  it('tidies the name typed for a listing', () => {
    expect(listingName('  My   game ')).toBe('My game');
    expect(listingName('   ')).toBeUndefined();
    expect(listingName(null)).toBeUndefined();
    expect(listingName('x'.repeat(100))).toHaveLength(MAX_LISTING_NAME);
  });
});

describe('files dropped together', () => {
  it('puts the discs together for one drive and opens the others one by one', () => {
    const files = ['Disk 2.DSK', 'game.sna', 'Disk 1.dsk', 'photo.png'].map((name) => ({ name }));
    const { discs, others } = splitDropped(files);
    expect(discs.map((file) => file.name)).toEqual(['Disk 2.DSK', 'Disk 1.dsk']);
    expect(others.map((file) => file.name)).toEqual(['game.sna', 'photo.png']);
  });
});
