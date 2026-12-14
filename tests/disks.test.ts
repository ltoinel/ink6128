import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildDisc } from '../disks/lib/load';
import { parseManifest } from '../disks/lib/manifest';
import { LABEL_HEIGHT, LABEL_WIDTH, pngSize } from '../disks/lib/png';
import { diskIds, loadDisk, loadDisks } from '../scripts/build-disks';
import { programName, scaffoldDisk } from '../scripts/new-disk';
import { CPU_CLOCK } from '../src/cpc/cpc';
import { autostartCommand, listFiles, parseDsk, type DiskImage } from '../src/disk/dsk';
import { testRoms } from './helpers/machines';
import { readyCpc } from './helpers/snapshots';
import { readScreenText } from './helpers/screen-text';
import {
  gameLink,
  launchGame,
  loadGameList,
  parseGameList,
  sharedGame,
  type GameListing,
} from '../src/ui/game-list';

describe('the discs of disks/', () => {
  it('each follow the layout, with a disc that starts by itself and a label picture', async () => {
    const disks = await loadDisks();
    expect([...disks.keys()]).toContain('neonheat');
    for (const disk of disks.values()) {
      expect(autostartCommand(parseDsk(disk.disk()))).toMatch(/^RUN"/);
      expect(pngSize(disk.label)).toEqual({ width: LABEL_WIDTH, height: LABEL_HEIGHT });
    }
  });

  it('puts a listed game in drive A and boots it with its command', async () => {
    const neonHeat = await loadDisk('disks', 'neonheat');
    const bytes = neonHeat.disk();
    const listing: GameListing = {
      id: 'neonheat',
      title: 'Neon Heat',
      tagline: '',
      labelColour: '#fff',
      disk: 'neonheat.dsk',
      label: 'neonheat.png',
    };
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve(
        url.endsWith('index.json')
          ? new Response(JSON.stringify([listing]))
          : new Response(new Blob([new Uint8Array(bytes)])),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      expect(await loadGameList('g/')).toEqual([listing]);
      const inserted: [DiskImage, string][] = [];
      const booted: string[] = [];
      const started: GameListing[] = [];
      await launchGame(
        listing,
        {
          insert: (disk, name) => inserted.push([disk, name]) > 0,
          boot: (command) => booted.push(command),
          flash: () => undefined,
          started: (game) => started.push(game),
        },
        'g/',
      );
      expect(fetchMock).toHaveBeenLastCalledWith('g/neonheat.dsk', { cache: 'default' });
      expect(inserted[0][1]).toBe('neonheat.dsk');
      expect(booted).toEqual([autostartCommand(parseDsk(bytes))]);
      expect(started).toEqual([listing]);
      // A disc rebuilt by the dev server is fetched again, not taken from the cache.
      await launchGame(listing, { insert: () => true, boot: () => 0, flash: () => 0 }, 'g/', 'no-cache');
      expect(fetchMock).toHaveBeenLastCalledWith('g/neonheat.dsk', { cache: 'no-cache' });
      // The user kept the modified disc in drive A: the game is neither booted nor started.
      booted.length = started.length = 0;
      await launchGame(
        listing,
        {
          insert: () => false,
          boot: (command) => booted.push(command),
          flash: () => undefined,
          started: (game) => started.push(game),
        },
        'g/',
      );
      expect(booted).toEqual([]);
      expect(started).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows no games when the list is missing or unreadable, and says why only for an unreadable one', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 404 })));
    try {
      // Not built (npm run disks): no games, nothing to report.
      expect(await loadGameList()).toEqual([]);
      expect(warn).not.toHaveBeenCalled();
      vi.stubGlobal('fetch', () => Promise.resolve(new Response('not json')));
      expect(await loadGameList()).toEqual([]);
      vi.stubGlobal('fetch', () =>
        Promise.resolve(new Response('', { status: 500, statusText: 'Server Error' })),
      );
      expect(await loadGameList('g/')).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenLastCalledWith('No games: g/index.json: 500 Server Error');
    } finally {
      vi.unstubAllGlobals();
      warn.mockRestore();
    }
  });

  it('names the file and the status when a game cannot be fetched', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 404, statusText: 'Not Found' })));
    try {
      const host = { insert: () => true, boot: () => 0, flash: () => 0 };
      const listing: GameListing = {
        id: 'x',
        title: 'X',
        tagline: '',
        labelColour: '#fff',
        disk: 'x.dsk',
        label: 'x.png',
      };
      await expect(launchGame(listing, host, 'g/')).rejects.toThrow('g/x.dsk: 404 Not Found');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('the game list', () => {
  const good: GameListing = {
    id: 'neonheat',
    title: 'Neon Heat',
    tagline: '',
    labelColour: '#fff',
    disk: 'neonheat.dsk',
    label: 'neonheat.png',
  };

  it('keeps the well-formed entries and skips the others', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const list = [
      good,
      null,
      'neonheat',
      { ...good, title: 42 },
      { ...good, id: '' },
      { id: 'x', title: 'X', disk: 'x.dsk' },
      { ...good, id: 'other' },
      { ...good, symbols: 'neonheat.sym.json' },
      { ...good, symbols: 1 },
    ];
    expect(parseGameList(list)).toEqual([
      good,
      { ...good, id: 'other' },
      { ...good, symbols: 'neonheat.sym.json' },
    ]);
    expect(warn).toHaveBeenCalledTimes(6);
    warn.mockRestore();
  });

  it('is empty when the file is not a list', () => {
    expect(parseGameList({ games: [good] })).toEqual([]);
    expect(parseGameList(undefined)).toEqual([]);
  });
});

describe('shared links', () => {
  const games = [{ id: 'neonheat', title: 'Neon Heat' }] as GameListing[];

  it('points at the emulator with the disc, keeping the machine parameters but not the language', () => {
    expect(gameLink('neonheat', '')).toBe('?disk=neonheat#emulator');
    expect(gameLink('neonheat', '?lang=fr&crtc=1&disk=other')).toBe('?crtc=1&disk=neonheat#emulator');
  });

  it('finds the game a link asks for, and nothing for an unknown name', () => {
    expect(sharedGame(games, '?disk=neonheat')?.title).toBe('Neon Heat');
    expect(sharedGame(games, '?disk=<script>')).toBeUndefined();
    expect(sharedGame(games, '?lang=fr')).toBeUndefined();
  });
});

describe('disk.json', () => {
  const good = { title: 'Neon Heat', tagline: 'Steal, drive.', labelColour: '#f7f6f2' };

  it('holds a title, a tagline and a label colour', () => {
    expect(parseManifest(good, 'disk.json')).toEqual(good);
    expect(parseManifest({ ...good, labelColour: '#fff' }, 'disk.json').labelColour).toBe('#fff');
  });

  it('is refused, naming the file and the field, when it is not right', () => {
    expect(() => parseManifest([], 'x/disk.json')).toThrow('x/disk.json: expected an object');
    expect(() => parseManifest(null, 'disk.json')).toThrow('expected an object');
    expect(() => parseManifest({ ...good, title: '' }, 'disk.json')).toThrow('title must be a text');
    expect(() => parseManifest({ ...good, tagline: 3 }, 'disk.json')).toThrow('tagline must be a text');
    expect(() => parseManifest({ ...good, labelColour: 'red' }, 'disk.json')).toThrow('labelColour');
    expect(() => parseManifest({ ...good, author: 'me' }, 'disk.json')).toThrow('unknown field author');
  });
});

describe('npm run new-disk', () => {
  let root: string;
  const roms = testRoms();

  beforeAll(() => {
    // The new discs' build.ts import ../lib: the temporary folder links it to disks/lib.
    root = mkdtempSync(join(tmpdir(), 'ink6128-disks-'));
    symlinkSync(resolve('disks/lib'), join(root, 'lib'), 'dir');
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** Long enough for AMSDOS to load the files and the program to print. */
  const LOAD_TIME = 6 * CPU_CLOCK;

  /** Resumes a booted CPC 6128, puts the disc in drive A, types its command and a key, returns the screen. */
  const run = (bytes: Uint8Array): string => {
    const { cpc, input } = readyCpc();
    const disk = parseDsk(bytes);
    cpc.insertDisk(disk);
    input.typeText(`${autostartCommand(disk)}\n`);
    while (input.pending > 0) cpc.run(CPU_CLOCK / 50);
    cpc.run(LOAD_TIME);
    return readScreenText(cpc, roms.system.subarray(0, 0x4000)).join('\n');
  };

  it('names the program on the disc after the id, as AMSDOS allows', () => {
    expect(programName('hello')).toBe('HELLO');
    expect(programName('space-invaders-2')).toBe('SPACEINV');
  });

  it('makes a BASIC disc that follows the layout and runs', async () => {
    const files = scaffoldDisk(root, 'hello', { title: 'Hello "CPC"', tagline: 'A first program.' });
    expect(files.map((file) => file.slice(root.length + 1)).sort()).toEqual(
      ['README.md', 'build.ts', 'disk.json', 'label.png', 'src/main.bas'].map((f) => join('hello', f)),
    );
    expect(diskIds(root)).toEqual(['hello']);
    const disk = await loadDisk(root, 'hello');
    expect(disk.title).toBe('Hello "CPC"');
    expect(disk.tagline).toBe('A first program.');
    expect(pngSize(disk.label)).toEqual({ width: LABEL_WIDTH, height: LABEL_HEIGHT });
    const bytes = disk.disk();
    expect(listFiles(parseDsk(bytes))).toEqual(['HELLO.BAS']);
    expect(run(bytes)).toContain('Hello CPC');
    // a disc without assembled code has no symbols, and no player extension
    expect(await buildDisc('hello', root)).toEqual({ disk: bytes, symbols: new Map(), extension: {} });
    // nor a labels file for the debugger
    expect(disk.build()).toEqual({ disk: bytes });
  });

  it('makes a Z80 assembly disc, with its BASIC loader, that runs', async () => {
    scaffoldDisk(root, 'hello-asm', { title: 'Hello Z80', kind: 'asm' });
    const bytes = (await loadDisk(root, 'hello-asm')).disk();
    expect(listFiles(parseDsk(bytes))).toEqual(['HELLOASM.BAS', 'HELLOASM.BIN']);
    expect(autostartCommand(parseDsk(bytes))).toBe('RUN"HELLOASM.BAS');
    const screen = run(bytes);
    expect(screen).toContain('Hello Z80');
    expect(screen).toContain('Press a key');
    // its build gives the program's labels to the headless player and the tests
    const built = await buildDisc('hello-asm', root);
    expect(built.disk).toEqual(bytes);
    expect(built.symbols.get('START')).toBe(0x4000);
    expect(built.symbols.get('TXT_OUTPUT')).toBe(0xbb5a);
    expect([...(built.labels ?? [])].sort()).toEqual(['MESSAGE', 'START', 'START.DONE', 'START.NEXT']);
    // and its labels file to the debugger, without the firmware's EQU constants
    const { symbols } = (await loadDisk(root, 'hello-asm')).build();
    expect(Object.keys(symbols ?? {}).sort()).toEqual(['MESSAGE', 'START', 'START.DONE', 'START.NEXT']);
    expect(symbols?.START).toBe(0x4000);
  });

  it('refuses a bad name or a folder that exists', () => {
    expect(() => scaffoldDisk(root, 'Hello')).toThrow('cannot name a disc');
    expect(() => scaffoldDisk(root, 'lib')).toThrow('cannot name a disc');
    expect(() => scaffoldDisk(root, 'hello')).toThrow('already exists');
  });

  it('refuses a folder that does not follow the layout, saying what is missing', async () => {
    scaffoldDisk(root, 'broken');
    const file = (name: string): string => join(root, 'broken', name);
    rmSync(file('label.png'));
    await expect(loadDisk(root, 'broken')).rejects.toThrow('missing label.png');
    writeFileSync(file('label.png'), 'not a picture');
    await expect(loadDisk(root, 'broken')).rejects.toThrow('is not a PNG');
    writeFileSync(file('label.png'), readFileSync('disks/neonheat/label.png'));
    writeFileSync(file('build.ts'), 'export const nothing = 1;\n');
    await expect(loadDisk(root, 'broken')).rejects.toThrow('exports no build()');
    await expect(buildDisc('broken', root)).rejects.toThrow('exports no build()');
    await expect(buildDisc('missing', root)).rejects.toThrow('No disc missing');
    await expect(loadDisk(root, 'Bad')).rejects.toThrow('lower case');
  });
});
