/**
 * Reads the CPC 6128 ROMs of public/roms, for the scripts and
 * tests that run the machine in Node.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cpc6128, type Cpc, type CpcOptions } from '../src/cpc/cpc';

/** The committed ROMs (see public/roms/README.md). */
const ROM_DIR = 'public/roms';

export interface Cpc6128Roms {
  /** 32K: the OS firmware followed by BASIC 1.1. */
  system: Uint8Array;
  amsdos: Uint8Array;
}

function readRom(name: string): Uint8Array {
  const path = join(ROM_DIR, name);
  if (!existsSync(path)) throw new Error(`${path} is missing: restore it with "git checkout -- ${path}"`);
  return new Uint8Array(readFileSync(path));
}

export function readRoms(): Cpc6128Roms {
  return { system: readRom('cpc6128.rom'), amsdos: readRom('amsdos.rom') };
}

/** A CPC 6128 with the project's ROMs. */
export function nodeCpc6128(options: CpcOptions = {}, roms: Cpc6128Roms = readRoms()): Cpc {
  return cpc6128(roms.system, roms.amsdos, options);
}
