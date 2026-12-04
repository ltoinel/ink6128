import type { Cpc } from '../../src/cpc/cpc';

/**
 * Reads the text currently displayed in MODE 1 (40x25) by matching each
 * character cell against the firmware font stored at &3800 in the OS ROM.
 * Assumes the default screen base (&C000) and no hardware scroll offset.
 */
export function readScreenText(cpc: Cpc, osRom: Uint8Array): string[] {
  const font = new Map<string, string>();
  for (let ch = 32; ch < 128; ch++) {
    font.set(Array.from(osRom.subarray(0x3800 + ch * 8, 0x3808 + ch * 8)).join(','), String.fromCharCode(ch));
  }
  const offset = (((cpc.crtc.regs[12] & 3) << 8) | cpc.crtc.regs[13]) * 2;
  const lines: string[] = [];
  for (let row = 0; row < 25; row++) {
    let text = '';
    for (let col = 0; col < 40; col++) {
      const glyph: number[] = [];
      for (let l = 0; l < 8; l++) {
        const addr = 0xc000 + ((offset + row * 80 + col * 2) & 0x7ff) + l * 0x800;
        let bits = 0;
        for (let i = 0; i < 2; i++) {
          const v = cpc.memory.ram[addr + i];
          // Any non-zero pen counts as "ink" for each of the 4 mode-1 pixels.
          bits = (bits << 4) | ((v >> 4) | (v & 0x0f));
        }
        glyph.push(bits);
      }
      text += font.get(glyph.join(',')) ?? '?';
    }
    lines.push(text.trimEnd());
  }
  return lines;
}
