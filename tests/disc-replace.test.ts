import { describe, expect, it } from 'vitest';
import { createBlankDisk } from '../src/disk/dsk-writer';
import { useLanguage } from '../src/i18n/i18n';
import { discsAtRisk, DownloadedDiscs, replaceQuestion } from '../src/ui/disc-replace';
import type { Disc } from '../src/ui/disc-set';
import { serialQueue } from '../src/ui/serial';

const disc = (name: string, modified: boolean): Disc => ({ disk: createBlankDisk(), name, modified });

describe('replacing the discs in a drive', () => {
  it('asks nothing for an empty drive or discs the CPC never wrote to', () => {
    const downloaded = new DownloadedDiscs();
    expect(replaceQuestion([], downloaded, 'A')).toBeUndefined();
    expect(replaceQuestion([disc('game.dsk', false)], downloaded, 'A')).toBeUndefined();
  });

  it('asks before a written disc is lost, naming it and the drive', () => {
    useLanguage('en');
    const saves = disc('saves.dsk', true);
    expect(replaceQuestion([saves], new DownloadedDiscs(), 'B')).toBe(
      'Drive B: the CPC wrote to saves.dsk and it was not downloaded since. Its changes will be lost. Continue?',
    );
  });

  it('counts every disc of a set, not only the one in the drive', () => {
    const set = [disc('Disk 1.dsk', false), disc('Disk 2.dsk', true), disc('Disk 3.dsk', true)];
    expect(discsAtRisk(set, new DownloadedDiscs()).map((d) => d.name)).toEqual(['Disk 2.dsk', 'Disk 3.dsk']);
    expect(replaceQuestion(set, new DownloadedDiscs(), 'A')).toContain('Disk 2.dsk, Disk 3.dsk');
  });

  it('asks nothing once the disc is downloaded, and again after the CPC writes to it', () => {
    const saves = disc('saves.dsk', true);
    const downloaded = new DownloadedDiscs();
    downloaded.downloaded(saves);
    expect(replaceQuestion([saves], downloaded, 'A')).toBeUndefined();
    downloaded.written(saves);
    expect(replaceQuestion([saves], downloaded, 'A')).toBeDefined();
  });
});

describe('the queue of saves', () => {
  it('starts each task once the one before has finished, failed or not', async () => {
    const run = serialQueue();
    const log: string[] = [];
    let release = (): void => undefined;
    const first = run(
      () =>
        new Promise<void>((resolve) => {
          log.push('first starts');
          release = () => {
            log.push('first ends');
            resolve();
          };
        }),
    );
    const second = run(() => {
      log.push('second starts');
      return Promise.reject(new Error('quota'));
    });
    const third = run(() => {
      log.push('third starts');
      return Promise.resolve(3);
    });
    await Promise.resolve();
    expect(log).toEqual(['first starts']);
    release();
    await first;
    await expect(second).rejects.toThrow('quota');
    expect(await third).toBe(3);
    expect(log).toEqual(['first starts', 'first ends', 'second starts', 'third starts']);
  });
});
