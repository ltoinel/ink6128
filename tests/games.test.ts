import { describe, expect, it, vi } from 'vitest';
import { loadGames } from '../scripts/build-games';
import { autostartCommand, parseDsk, type DiskImage } from '../src/disk/dsk';
import {
  gameLink,
  launchGame,
  loadGameList,
  parseGameList,
  sharedGame,
  type GameListing,
} from '../src/ui/game-list';

describe('games', () => {
  it('builds every game of games/ with a disc that starts by itself and a PNG label', async () => {
    const games = await loadGames();
    expect([...games.keys()]).toContain('neonheat');
    for (const game of games.values()) {
      expect(autostartCommand(parseDsk(game.disk()))).toMatch(/^RUN"/);
      expect([...game.label().subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]); // "PNG"
    }
  }, 60_000);

  it('puts a listed game in drive A and boots it with its command', async () => {
    const [, neonHeat] = [...(await loadGames())].find(([id]) => id === 'neonheat') ?? [];
    if (!neonHeat) throw new Error('No Neon Heat');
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
      await launchGame(
        listing,
        {
          insert: (disk, name) => inserted.push([disk, name]),
          boot: (command) => booted.push(command),
          flash: () => undefined,
        },
        'g/',
      );
      expect(fetchMock).toHaveBeenLastCalledWith('g/neonheat.dsk');
      expect(inserted[0][1]).toBe('neonheat.dsk');
      expect(booted).toEqual([autostartCommand(parseDsk(bytes))]);
    } finally {
      vi.unstubAllGlobals();
    }
  }, 60_000);

  it('shows no games when the list is missing or unreadable', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 404 })));
    try {
      expect(await loadGameList()).toEqual([]);
      vi.stubGlobal('fetch', () => Promise.resolve(new Response('not json')));
      expect(await loadGameList()).toEqual([]);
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
    ];
    expect(parseGameList(list)).toEqual([good, { ...good, id: 'other' }]);
    expect(warn).toHaveBeenCalledTimes(5);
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
