import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ViteDevServer } from 'vite';
import { BuildQueue, buildError, discIds, discsOfChange, diskWatch, watchDisks } from '../scripts/disk-watch';
import { DISC_BUILT_EVENT, DISC_FAILED_EVENT, discTitle, rebootsAfterBuild } from '../src/ui/disc-reload';
import type { GameListing } from '../src/ui/game-list';

const aurora: GameListing = {
  id: 'aurora',
  title: 'Aurora Rescue',
  tagline: '',
  labelColour: '#000',
  disk: 'aurora.dsk',
  label: 'aurora.png',
};

describe('a disc rebuilt while the page runs', () => {
  it('boots again when it is the game started and its disc is still in drive A', () => {
    expect(rebootsAfterBuild('aurora', aurora, 'aurora.dsk')).toBe(true);
  });

  it('leaves the machine alone for another disc, another disc in drive A, or no game started', () => {
    expect(rebootsAfterBuild('neonheat', aurora, 'aurora.dsk')).toBe(false);
    expect(rebootsAfterBuild('aurora', aurora, 'mine.dsk')).toBe(false);
    expect(rebootsAfterBuild('aurora', aurora, '')).toBe(false);
    expect(rebootsAfterBuild('aurora', undefined, 'aurora.dsk')).toBe(false);
  });

  it('is named by its title, or by its folder when the list does not have it yet', () => {
    expect(discTitle('aurora', [aurora])).toBe('Aurora Rescue');
    expect(discTitle('new-game', [aurora])).toBe('new-game');
  });
});

describe('the files that rebuild a disc', () => {
  const all = (): string[] => ['aurora', 'neonheat'];

  it('rebuild the disc whose folder holds them', () => {
    expect(discsOfChange('aurora/src/vars.asm', all)).toEqual(['aurora']);
    expect(discsOfChange('aurora/build.ts', all)).toEqual(['aurora']);
    expect(discsOfChange('aurora/assets/music.ts', all)).toEqual(['aurora']);
    expect(discsOfChange(join('neonheat', 'src', 'main.asm'), all)).toEqual(['neonheat']);
  });

  it('rebuild every disc when they are shared, in disks/lib', () => {
    expect(discsOfChange('lib/disc.ts', all)).toEqual(['aurora', 'neonheat']);
  });

  it('leave out what the build writes, files beside the discs and editors’ own files', () => {
    expect(discsOfChange('aurora/build/constants.asm', all)).toEqual([]);
    expect(discsOfChange('README.md', all)).toEqual([]);
    expect(discsOfChange('../src/main.ts', all)).toEqual([]);
    expect(discsOfChange('aurora/src/.vars.asm.swp', all)).toEqual([]);
    expect(discsOfChange('aurora/src/vars.asm~', all)).toEqual([]);
    expect(discsOfChange('.cache/x', all)).toEqual([]);
  });

  it('are the folders of disks/ that hold a build.ts', () => {
    expect(discIds('disks')).toEqual(expect.arrayContaining(['aurora', 'neonheat']));
    expect(discIds('disks')).not.toContain('lib');
  });
});

describe('the build queue', () => {
  it('builds one disc at a time, and a disc saved again while it builds only once more', async () => {
    // Fake timers and a build that ends when the test says so: no race with the clock.
    vi.useFakeTimers();
    try {
      const order: string[] = [];
      let building = 0;
      let most = 0;
      let finishFirst = (): void => undefined;
      const first = new Promise<void>((done) => (finishFirst = done));
      const queue = new BuildQueue(async (id) => {
        most = Math.max(most, ++building);
        order.push(id);
        if (order.length === 1) await first;
        building--;
      }, 1);
      queue.request(['aurora']);
      queue.request(['aurora']);
      await vi.advanceTimersByTimeAsync(1);
      expect(order).toEqual(['aurora']);
      // Saved four times while Aurora builds, and Neon Heat once.
      for (let i = 0; i < 4; i++) queue.request(['aurora']);
      queue.request(['neonheat']);
      finishFirst();
      await queue.idle();
      expect(order).toEqual(['aurora', 'aurora', 'neonheat']);
      expect(most).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('carries on after a failed build, and ignores a change that rebuilds nothing', async () => {
    const built: string[] = [];
    const queue = new BuildQueue((id) => {
      built.push(id);
      return id === 'bad' ? Promise.reject(new Error('no')) : Promise.resolve();
    }, 1);
    queue.request([]);
    await queue.idle();
    queue.request(['bad', 'good']);
    await queue.idle();
    expect(built).toEqual(['bad', 'good']);
  });
});

describe('the message of a failed build', () => {
  it('is the line build-disks marks, with the file and line of an assembler error', () => {
    expect(buildError('some output\nerror: vars.asm:12: Unknown instruction "ldd a"\n')).toBe(
      'vars.asm:12: Unknown instruction "ldd a"',
    );
  });

  it('is the end of the output otherwise', () => {
    expect(buildError('a\nb\nc\nd\n')).toBe('b c d');
    expect(buildError('')).toBe('The build failed');
  });
});

/** A dev server as the plugin sees it: a watcher, a socket to the page, a logger. */
function fakeServer(root: string) {
  const watcher = Object.assign(new EventEmitter(), { add: vi.fn() });
  const sent: { event: string; data: unknown }[] = [];
  const server = {
    config: { root, logger: { info: vi.fn(), error: vi.fn() } },
    watcher,
    ws: { send: (payload: { event: string; data: unknown }) => sent.push(payload) },
  };
  return { server: server as unknown as ViteDevServer, watcher, sent };
}

describe('the dev server plugin', () => {
  it('runs on the dev server only, not in npm run build', () => {
    expect(diskWatch().apply).toBe('serve');
  });

  it('rebuilds a changed disc in its own process and tells the page how it went', async () => {
    // A project whose build-disks.ts fails for the disc "bad", as the assembler would.
    const root = mkdtempSync(join(tmpdir(), 'disk-watch-'));
    try {
      symlinkSync(resolve('node_modules'), join(root, 'node_modules'));
      mkdirSync(join(root, 'scripts'));
      writeFileSync(
        join(root, 'scripts', 'build-disks.ts'),
        [
          "const id: string = process.argv[process.argv.indexOf('--only') + 1];",
          "if (id === 'bad') { console.error('error: main.asm:3: Bad register'); process.exit(1); }",
        ].join('\n'),
      );
      const { server, watcher, sent } = fakeServer(root);
      watchDisks(server);
      expect(watcher.add).toHaveBeenCalledWith(join(root, 'disks'));
      const done = (count: number) =>
        vi.waitFor(
          () => {
            expect(sent).toHaveLength(count);
          },
          { timeout: 20_000 },
        );
      watcher.emit('all', 'change', join(root, 'disks', 'good', 'src', 'main.asm'));
      await done(1);
      watcher.emit('all', 'addDir', join(root, 'disks', 'good', 'src'));
      watcher.emit('all', 'change', join(root, 'disks', 'good', 'build', 'data.asm'));
      watcher.emit('all', 'change', join(root, 'disks', 'bad', 'src', 'main.asm'));
      await done(2);
      expect(sent).toEqual([
        { type: 'custom', event: DISC_BUILT_EVENT, data: { id: 'good' } },
        {
          type: 'custom',
          event: DISC_FAILED_EVENT,
          data: { id: 'bad', message: 'main.asm:3: Bad register' },
        },
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);
});
