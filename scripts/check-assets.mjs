#!/usr/bin/env node
/**
 * Checks the third-party binaries committed in the repository by their
 * SHA-256, so a damaged or replaced file is caught before it is used:
 *
 * - the Amstrad CPC 6128 ROMs (OS + BASIC 1.1, AMSDOS) in public/roms,
 *   see public/roms/README.md;
 * - with `--zexdoc`, the ZEXDOC Z80 instruction exerciser (GPL, Frank D.
 *   Cringle) in tests/fixtures, see tests/fixtures/README.md.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const ROMS = [
  {
    path: 'public/roms/cpc6128.rom',
    sha256: '31c3668c67bea027dab698ece233c9434d9324f9ba7dac84db58f400b6689562',
  },
  {
    path: 'public/roms/amsdos.rom',
    sha256: 'ea65e0fb44ee93ede4b6c507509b7e5ddf497fb7155023bea91ef229469fa04d',
  },
];
const ZEXDOC = [
  {
    path: 'tests/fixtures/zexdoc.com',
    sha256: '34923a7ed82285d3038b2d54bd64899e12173eebb61f9d07b4fc72e78af2ae8f',
  },
  {
    path: 'tests/fixtures/zexdoc.z80',
    sha256: '4f7b83d5ed1b4ce34f1b6f19b996e40588e3698db9aa2e31bece377db5b91d99',
  },
];

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

async function check({ path, sha256: expected }) {
  const restore = `restore it with "git checkout -- ${path}"`;
  const bytes = await readFile(new URL(`../${path}`, import.meta.url)).catch(() => {
    throw new Error(`${path} is missing: ${restore}`);
  });
  if (sha256(bytes) !== expected)
    throw new Error(`${path} is damaged (SHA-256 ${sha256(bytes)}): ${restore}`);
  console.log(`✓ ${path} (SHA-256 checked)`);
}

for (const asset of process.argv.includes('--zexdoc') ? ZEXDOC : ROMS) await check(asset);
