/**
 * Makes the snapshots the tests start from once for the whole run, before
 * the test files run (see tests/helpers/snapshots.ts). It runs in Vitest's
 * own process, outside the coverage, where booting the firmware and loading
 * the games take ten times less time.
 *
 * Only for `vitest run`: in the watch mode, a change to the emulator would
 * leave the snapshots behind, so each file makes its own. A run of some files
 * (`vitest run tests/z80.test.ts`) makes only the snapshots those files use.
 */
import { resolve } from 'node:path';
import type { TestProject } from 'vitest/node';
import { bootReady, loadTitle } from './helpers/machines';
import { SNAPSHOT_USERS, type SnapshotName } from './helpers/snapshots';

/** The file filters of `vitest run`: the words after `run` that are not options; undefined in the watch mode. */
export function fileFilters(argv: readonly string[]): string[] | undefined {
  const run = argv.indexOf('run');
  if (run < 0) return undefined;
  return argv.slice(run + 1).filter((arg) => !arg.startsWith('-'));
}

/** The snapshots the files of a run start from: all of them when no file is named. */
export function neededSnapshots(filters: readonly string[]): SnapshotName[] {
  return (Object.keys(SNAPSHOT_USERS) as SnapshotName[]).filter(
    (name) =>
      filters.length === 0 ||
      SNAPSHOT_USERS[name].some((user) => {
        const file = resolve('tests', `${user}.test.ts`);
        return filters.some((filter) => file.includes(filter));
      }),
  );
}

const MAKERS: Record<SnapshotName, () => Uint8Array | Promise<Uint8Array>> = {
  ready: bootReady,
  aurora: () => loadTitle('aurora'),
  bloblins: () => loadTitle('bloblins'),
};

export default async function setup(project: TestProject): Promise<void> {
  const filters = fileFilters(process.argv);
  const snapshots: Partial<Record<SnapshotName, string>> = {};
  for (const name of filters ? neededSnapshots(filters) : []) {
    snapshots[name] = Buffer.from(await MAKERS[name]()).toString('base64');
  }
  project.provide('snapshots', snapshots);
}
