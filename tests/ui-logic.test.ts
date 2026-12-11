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
import { fileKind, openMedium } from '../src/ui/file-kind';
import { restoreSavedDisc, type DiscStore } from '../src/ui/saved-disc';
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
