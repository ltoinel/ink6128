import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Cpc, CPU_CLOCK } from '../src/cpc/cpc';
import { charToCpc, CpcKey } from '../src/cpc/keyboard';
import { readScreenText } from '../src/cpc/screen-text';

const ROM = 'public/roms/cpc6128.rom';
const hasRom = existsSync(ROM);

function boot() {
  const rom = new Uint8Array(readFileSync(ROM));
  const cpc = new Cpc({ system: rom });
  cpc.run(CPU_CLOCK * 2);
  return { cpc, os: rom.subarray(0, 0x4000) };
}

function type(cpc: Cpc, text: string) {
  for (const ch of text) {
    const key = ch === '\n' ? { key: CpcKey.Return, shift: false } : charToCpc(ch)!;
    if (key.shift) cpc.keyboard.press(CpcKey.Shift);
    cpc.keyboard.press(key.key);
    cpc.run(CPU_CLOCK / 20);
    cpc.keyboard.releaseAll();
    cpc.run(CPU_CLOCK / 20);
  }
}

describe.skipIf(!hasRom)('CPC 6128', () => {
  it('boots to the BASIC 1.1 prompt', () => {
    const { cpc, os } = boot();
    const screen = readScreenText(cpc, os).join('\n');
    expect(screen).toContain('Amstrad 128K Microcomputer');
    expect(screen).toContain('BASIC 1.1');
    expect(screen).toContain('Ready');
  });

  it('evaluates a BASIC expression typed on the keyboard', () => {
    const { cpc, os } = boot();
    type(cpc, 'PRINT 6*7\n');
    cpc.run(CPU_CLOCK / 2);
    const screen = readScreenText(cpc, os);
    expect(screen).toContain('PRINT 6*7');
    expect(screen).toContain(' 42');
  });

  it('switches screen modes and colours', () => {
    const { cpc, os } = boot();
    type(cpc, 'MODE 1:INK 0,0:PRINT "OK"\n');
    cpc.run(CPU_CLOCK / 2);
    expect(cpc.inks[0]).toBe(0x14); // hardware black
    expect(readScreenText(cpc, os)).toContain('OK');
  });

  it('runs a program using the 128K RAM banks', () => {
    const { cpc, os } = boot();
    type(cpc, '10 FOR I=1 TO 3:PRINT I*I;:NEXT\nRUN\n');
    cpc.run(CPU_CLOCK);
    expect(readScreenText(cpc, os).join('\n')).toContain(' 1  4  9');
  });
});
