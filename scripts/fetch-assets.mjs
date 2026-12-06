#!/usr/bin/env node
/**
 * Checks the third-party binaries the project needs:
 *
 * - the Amstrad CPC 6128 ROMs (OS + BASIC 1.1, AMSDOS), committed in
 *   public/roms (see public/roms/README.md): their SHA-256 is verified, so a
 *   damaged or replaced ROM is caught before it is served.
 * - with `--zexdoc`, the ZEXDOC Z80 instruction exerciser (GPL, Frank D. Cringle),
 *   not shipped: downloaded from a pinned commit and verified by SHA-256.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const Z80EMU =
  'https://raw.githubusercontent.com/anotherlin/z80emu/1c418fa0d719abab9273131113defbe276101d95/testfiles/';

/** Committed; first taken from Caprice32 (ColinPitrat/caprice32, commit 5fb4644). */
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
    url: `${Z80EMU}zexdoc.com`,
    sha256: '34923a7ed82285d3038b2d54bd64899e12173eebb61f9d07b4fc72e78af2ae8f',
  },
];

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

async function fetchAsset({ path, url, sha256: expected }) {
  const target = new URL(`../${path}`, import.meta.url);
  if (existsSync(target) && sha256(await readFile(target)) === expected) {
    console.log(`✓ ${path} (SHA-256 checked)`);
    return;
  }
  if (!url) throw new Error(`${path} is missing or damaged: restore it with "git checkout -- ${path}"`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (sha256(buffer) !== expected) throw new Error(`${path}: unexpected SHA-256 ${sha256(buffer)}`);
  await mkdir(new URL('.', target), { recursive: true });
  await writeFile(target, buffer);
  console.log(`✓ ${path} downloaded`);
}

const assets = process.argv.includes('--zexdoc') ? ZEXDOC : ROMS;
for (const asset of assets) await fetchAsset(asset);
