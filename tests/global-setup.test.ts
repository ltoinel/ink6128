import { describe, expect, it } from 'vitest';
import { fileFilters, neededSnapshots } from './global-setup';

describe('the snapshots made for a run', () => {
  it('reads the file filters of vitest run, and none in the watch mode', () => {
    expect(fileFilters(['node', 'vitest', 'run'])).toEqual([]);
    expect(fileFilters(['node', 'vitest', 'run', 'tests/z80', '--coverage'])).toEqual(['tests/z80']);
    expect(fileFilters(['node', 'vitest'])).toBeUndefined();
  });

  it('makes all of them for the whole suite, and those the named files use otherwise', () => {
    expect(neededSnapshots([])).toEqual([
      'ready',
      'aurora',
      'aurora-halfway',
      'bloblins',
      'bloblins-halfway',
    ]);
    expect(neededSnapshots(['tests/z80.test.ts'])).toEqual([]);
    expect(neededSnapshots(['aurora'])).toEqual(['aurora', 'aurora-halfway']);
    expect(neededSnapshots(['basic', 'bloblins'])).toEqual(['ready', 'bloblins', 'bloblins-halfway']);
  });
});
