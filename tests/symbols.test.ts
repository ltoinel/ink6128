import { describe, expect, it, vi } from 'vitest';
import { loadDisk } from '../scripts/build-disks';
import { Cpc } from '../src/cpc/cpc';
import { Debugger, parseAddress } from '../src/cpc/debugger';
import { parseSymbols, SymbolTable, symbolsFile } from '../src/cpc/symbols';
import { assemble } from '../src/z80/asm';
import { launchGame, loadSymbols, symbolsInUse, type GameListing } from '../src/ui/game-list';

const source = `
        org &4000
start:  call kill_ship
        jr start
.loop:  djnz .loop
        jp nz,&1234
        jp (hl)
kill_ship:
        ret
SPEED   equ 3
`;

describe("a program's labels", () => {
  const { symbols, labels } = assemble(source);
  const file = symbolsFile(symbols, labels);
  const table = new SymbolTable(Object.entries(file));

  it('are written as label: address, in address order, without the EQU constants', () => {
    expect(file).toEqual({ START: 0x4000, 'START.LOOP': 0x4005, KILL_SHIP: 0x400b });
    expect(Object.keys(file)).toEqual(['START', 'START.LOOP', 'KILL_SHIP']);
    // without the set of labels, every symbol is kept
    expect(symbolsFile(new Map([['SPEED', 3]]), undefined)).toEqual({ SPEED: 3 });
  });

  it('name an address, and give the address of a name typed in any case', () => {
    expect(table.size).toBe(3);
    expect(table.labelAt(0x400b)).toBe('KILL_SHIP');
    expect(table.labelAt(0x1400b)).toBe('KILL_SHIP');
    expect(table.labelAt(0x4001)).toBeUndefined();
    expect(table.address('kill_ship')).toBe(0x400b);
    expect(table.address(' Start.Loop ')).toBe(0x4005);
    expect(table.address('nothing')).toBeUndefined();
  });

  it('name where a jump or a call goes, and nothing else', () => {
    const lines = new Debugger(machineWith(assemble(source).memory)).disassembly(6, 0x4000, 0);
    expect(lines.map((line) => [line.text, table.jumpTarget(line.text)])).toEqual([
      ['CALL &400B', 'KILL_SHIP'],
      ['JR &4000', 'START'],
      ['DJNZ &4005', 'START.LOOP'],
      ['JP NZ,&1234', undefined],
      ['JP (HL)', undefined],
      ['RET', undefined],
    ]);
    expect(table.jumpTarget('LD HL,&400B')).toBeUndefined();
  });

  it('name an address after the first global label at it, not a local one', () => {
    const shared = new SymbolTable([
      ['MAIN.LOOP', 0x100],
      ['main', 0x100],
      ['other', 0x100],
      ['MAIN', 0x200],
    ]);
    expect(shared.labelAt(0x100)).toBe('MAIN');
    expect(shared.address('main')).toBe(0x100); // the first definition of a name holds
    expect(new SymbolTable([['A.B', 1]]).labelAt(1)).toBe('A.B');
  });

  it('are read back from the file, skipping what is not a label and an address', () => {
    const read = parseSymbols({
      KILL_SHIP: 0x400b,
      '<b>': 1,
      NEGATIVE: -1,
      TOO_FAR: 0x10000,
      HALF: 1.5,
      TEXT: '&4000',
    });
    expect(read?.size).toBe(1);
    expect(read?.labelAt(0x400b)).toBe('KILL_SHIP');
    expect(parseSymbols([1, 2])).toBeUndefined();
    expect(parseSymbols(null)).toBeUndefined();
    expect(parseSymbols('KILL_SHIP')).toBeUndefined();
  });

  it('let the breakpoint field take a label; hexadecimal and registers come first', () => {
    const registers = [{ name: 'BC', value: 0x1234, digits: 4 as const }];
    const named = new SymbolTable([
      ['kill_ship', 0x400b],
      ['BC', 0x5000],
      ['FACE', 0x6000],
    ]);
    expect(parseAddress('kill_ship', registers, named)).toBe(0x400b);
    expect(parseAddress('bc', registers, named)).toBe(0x1234);
    expect(parseAddress('face', registers, named)).toBe(0xface);
    expect(parseAddress('missing', registers, named)).toBeUndefined();
    // a disc without symbols: as before
    expect(parseAddress('kill_ship', registers)).toBeUndefined();
  });
});

/** A CPC whose RAM holds the program. */
function machineWith(memory: Uint8Array): Cpc {
  const cpc = new Cpc({ system: new Uint8Array(0x8000) });
  cpc.memory.ram.set(memory.subarray(0x4000, 0x8000), 0x4000);
  return cpc;
}

describe('the labels of a disc of disks/', () => {
  it('come with a disc assembled from Z80 sources, the same disc as build() gives', async () => {
    const aurora = (await loadDisk('disks', 'aurora')).build();
    expect(aurora.disk).toEqual((await loadDisk('disks', 'aurora')).disk());
    const table = parseSymbols(JSON.parse(JSON.stringify(aurora.symbols)));
    expect(table?.address('kill_ship')).toBeTypeOf('number');
    expect(table?.address('start')).toBeTypeOf('number');
  }, 60_000);

  const basic: GameListing = {
    id: 'aurora',
    title: 'Aurora Rescue',
    tagline: '',
    labelColour: '#fff',
    disk: 'aurora.dsk',
    label: 'aurora.png',
  };
  const listing: GameListing = { ...basic, symbols: 'aurora.sym.json' };

  it('are fetched when the game starts, again without the cache after a rebuild', async () => {
    const disk = (await loadDisk('disks', 'aurora')).disk();
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve(
        url.endsWith('.sym.json')
          ? new Response(JSON.stringify({ KILL_SHIP: 0x1234 }))
          : new Response(new Blob([new Uint8Array(disk)])),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const started: [string, number | undefined][] = [];
      const host = {
        insert: () => undefined,
        boot: () => undefined,
        flash: () => undefined,
        started: (game: GameListing, symbols?: SymbolTable) =>
          started.push([game.id, symbols?.address('kill_ship')]),
      };
      await launchGame(listing, host, 'g/');
      expect(fetchMock).toHaveBeenLastCalledWith('g/aurora.sym.json', { cache: 'default' });
      await launchGame(listing, host, 'g/', 'no-cache');
      expect(fetchMock).toHaveBeenLastCalledWith('g/aurora.sym.json', { cache: 'no-cache' });
      expect(started).toEqual([
        ['aurora', 0x1234],
        ['aurora', 0x1234],
      ]);
      // a game without symbols starts without them, and no file is asked for
      fetchMock.mockClear();
      await launchGame(basic, host, 'g/');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(started.at(-1)).toEqual(['aurora', undefined]);
    } finally {
      vi.unstubAllGlobals();
    }
  }, 60_000);

  it('are none when the file is missing or unreadable', async () => {
    try {
      vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 404 })));
      expect(await loadSymbols(listing)).toBeUndefined();
      vi.stubGlobal('fetch', () => Promise.resolve(new Response('not json')));
      expect(await loadSymbols(listing)).toBeUndefined();
      vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
      expect(await loadSymbols(listing)).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('are used while the started game is in drive A only', () => {
    const table = new SymbolTable([['START', 0x100]]);
    expect(symbolsInUse(listing, table, 'aurora.dsk')).toBe(table);
    expect(symbolsInUse(listing, table, 'mine.dsk')).toBeUndefined();
    expect(symbolsInUse(listing, table, undefined)).toBeUndefined();
    expect(symbolsInUse(undefined, table, 'aurora.dsk')).toBeUndefined();
    expect(symbolsInUse(listing, undefined, 'aurora.dsk')).toBeUndefined();
  });
});
