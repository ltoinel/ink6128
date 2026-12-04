#!/usr/bin/env node
// Downloads the Amstrad CPC 6128 system ROMs (OS 6128 + BASIC 1.1, AMSDOS).
// Amstrad has allowed these ROMs to be distributed for use with emulators,
// provided their copyright notices are kept intact. They are not covered by
// this project's GPL licence and are not stored in the repository.
import { createHash } from 'node:crypto';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const BASE = 'https://raw.githubusercontent.com/ColinPitrat/caprice32/master/rom/';
const ROMS = {
  'cpc6128.rom': '5977adbad3f7c1e0e082cd02fe76a700d9860c30',
  'amsdos.rom': '39102c8e9cb55fcc0b9b62098780ed4a3cb6a4bb',
};
const dir = new URL('../public/roms/', import.meta.url);
await mkdir(dir, { recursive: true });

for (const [name, sha1] of Object.entries(ROMS)) {
  const target = new URL(name, dir);
  const digest = (buf) => createHash('sha1').update(buf).digest('hex');
  if (existsSync(target) && digest(await readFile(target)) === sha1) {
    console.log(`✓ ${name} (cached)`);
    continue;
  }
  const res = await fetch(BASE + name);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (digest(buf) !== sha1) throw new Error(`${name}: unexpected SHA-1 ${digest(buf)}`);
  await writeFile(target, buf);
  console.log(`✓ ${name} downloaded`);
}
