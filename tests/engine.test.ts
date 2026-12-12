import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { CPU_CLOCK, type Cpc } from '../src/cpc/cpc';
import { CpcKey } from '../src/cpc/keyboard';
import { assemble } from '../src/z80/asm';
import { ENGINE_DIR, ENGINE_FILES } from '../disks/lib/engine';
import {
  CHAR_BYTES,
  CHAR_LINES,
  FIRST_CHAR,
  FONT_CONSTANTS,
  fontAsm,
  fontBinary,
  glyph,
} from '../disks/lib/font';
import { ARROWS, type Controls, inputConstants, KEY_ENTRY, keyTableAsm } from '../disks/lib/input';
import { type Music, musicAsm, musicConstants, noteNumber, pattern, periodOf } from '../disks/lib/music';
import {
  encodeRow,
  gateArrayColour,
  mode0Byte,
  palette,
  penConstants,
  penPng,
  solid,
} from '../disks/lib/palette';
import { frameSteps, mirror, spriteFrames, spriteFromText, spritesAsm } from '../disks/lib/sprites';
import { constantName, dwLines, equLines, lineTable, lineTableAsm } from '../disks/lib/tables';
import { nodeCpc6128 } from '../scripts/roms';

/** The engine's routines on a CPC 6128: a small program that includes every file. */

const PENS = palette({
  black: 0,
  blue: 1,
  red: 6,
  green: 18,
  yellow: 24,
  white: 26,
  grey: 13,
  cyan: 20,
  orange: 15,
  pink: 16,
  mauve: 5,
  sky: 11,
  lime: 21,
  purple: 7,
  brown: 3,
  pastel: 23,
});
const CHARS = { '.': PENS.pen.black, w: PENS.pen.white, r: PENS.pen.red };
/** A 4 x 2 byte sprite, its two frames. */
const BOX = spriteFrames(
  'box',
  [
    ['wwwwwwww', 'w..rr..w'],
    ['rrrrrrrr', 'r..ww..r'],
  ],
  CHARS,
);
const CONTROLS = { ...ARROWS, fire: [CpcKey.Space, CpcKey.JoyFire1], quit: [CpcKey.Esc] };
const MUSIC: Music = {
  tick: 6,
  instruments: [
    { name: 'lead', flags: 1, env: [12, 10, 8], arp: [0, 12] },
    { name: 'drum', flags: 7, noise: 3, slide: 20, env: [15, 9, 0] },
  ],
  drums: { k: ['drum', 'c3'] },
  patterns: { tune: '@lead c4/4 e4/4 g4/4 r/4', beat: 'k/4 k/4 k/4 k/4' },
  songs: { theme: [['tune'], ['beat'], ['tune']] },
  sfx: {
    zap: [
      [100, 0, 12, 1],
      [255, 4, 10, 3],
    ],
  },
};

const MAX_SPRITES = 3;
const MAX_DOTS = 3;
const ORIGIN = 0x1000;
/** Where a called routine returns to: free RAM, never executed. */
const RETURN = 0x7ff0;
const STACK = 0x7f00;

const MAIN = `
ENGINE_RASTER  equ 1
ENGINE_MUSIC   equ 1
FLIP_FRAMES    equ 2
MAX_SPRITES    equ ${MAX_SPRITES}
MAX_DOTS       equ ${MAX_DOTS}
${equLines({ ...FONT_CONSTANTS, ...inputConstants(CONTROLS), ...musicConstants(MUSIC), ...frameSteps(BOX) }).join('\n')}
        org ${ORIGIN}
        include "hw.asm"
        include "input.asm"
        include "screen.asm"
        include "text.asm"
        include "music.asm"
; the raster hook: counts the interrupts of each band
raster_band:
        ld a,(hl)
        ld hl,raster_seen
        add a,l
        ld l,a
        adc a,h
        sub l
        ld h,a
        inc (hl)
        ret
idle:   jr idle
raster_seen:    ds 6
${ENGINE_FILES.variables.map((f) => `        include "${f}"`).join('\n')}
${keyTableAsm(CONTROLS).join('\n')}
palette:
        db ${PENS.gateArray.join(',')}
${lineTableAsm().join('\n')}
${fontAsm().join('\n')}
${spritesAsm(BOX).join('\n')}
        include "music_data.asm"
text_hello:     db "HI!",0
text_odd:       db "a~",0
`;

const program = assemble(MAIN, {
  fileName: 'engine-test.asm',
  readFile: (path) => {
    if (path === 'music_data.asm') return musicAsm(MUSIC);
    const file = join(ENGINE_DIR, path);
    if (!existsSync(file)) throw new Error(`No file ${path}`);
    return readFileSync(file, 'utf8');
  },
});
const sym = (name: string): number => {
  const value = program.symbols.get(name.toUpperCase());
  if (value === undefined) throw new Error(`No symbol ${name}`);
  return value;
};

let cpc: Cpc;
const ram = (): Uint8Array => cpc.memory.ram;
const word = (addr: number): number => ram()[addr] | (ram()[addr + 1] << 8);

/** A CPC 6128 with the program in RAM, both ROMs off, mode 0. */
function load(): void {
  cpc = nodeCpc6128();
  cpc.ioWrite(0x7f00, 0x8c); // Gate Array: mode 0, both ROMs off
  ram().set(program.memory.subarray(ORIGIN, (program.end ?? ORIGIN) + 1), ORIGIN);
  cpc.cpu.sp = STACK;
}

/** Calls a routine with interrupts off, until it returns. */
function call(
  routine: string,
  registers: Partial<Record<'a' | 'b' | 'c' | 'd' | 'e' | 'h' | 'l', number>> = {},
): void {
  const cpu = cpc.cpu;
  Object.assign(cpu, registers);
  cpu.iff1 = cpu.iff2 = false;
  cpu.sp -= 2;
  ram()[cpu.sp] = RETURN & 0xff;
  ram()[cpu.sp + 1] = RETURN >> 8;
  cpu.pc = sym(routine);
  for (let n = 0; n < 2_000_000 && cpu.pc !== RETURN; n++) cpc.stepInstruction();
  expect(cpu.pc).toBe(RETURN);
}

/** The registers a routine must keep. */
const registers = (): number[] => {
  const { a, f, b, c, d, e, h, l, ix, iy, sp } = cpc.cpu;
  return [a, f, b, c, d, e, h, l, ix, iy, sp];
};
const IX = 0x1234;
const IY = 0x5678;

/** The screen byte of column x, line y, on the screen at `high` << 8. */
const screen = (x: number, y: number, high = 0x80): number => ram()[(high << 8) + lineTable()[y] + x];
const SPRITE = sym('spr_box');
const BOX_BYTES = BOX[0].bytes;

describe('the game engine of disks/lib/asm', () => {
  beforeEach(load);

  describe('hardware and interrupts', () => {
    it('takes the machine over: its handler at &0038, the pens, frames and the raster bands', () => {
      call('hw_init');
      expect(ram().subarray(0x38, 0x3b)).toEqual(
        new Uint8Array([0xc3, sym('interrupt') & 0xff, sym('interrupt') >> 8]),
      );
      expect(cpc.cpu.im).toBe(1);
      expect(cpc.cpu.iff1).toBe(true);
      expect(cpc.gateArray.inks[PENS.pen.white]).toBe(PENS.gateArray[PENS.pen.white] & 0x1f);
      cpc.cpu.pc = sym('idle');
      cpc.run(CPU_CLOCK); // a second
      expect(ram()[sym('frames')]).toBeGreaterThanOrEqual(49);
      expect(ram()[sym('frames')]).toBeLessThanOrEqual(51);
      // six bands of 52 lines a frame: the raster hook sees each one 50 times a second
      for (const seen of ram().subarray(sym('raster_seen'), sym('raster_seen') + 6)) {
        expect(seen).toBeGreaterThanOrEqual(49);
        expect(seen).toBeLessThanOrEqual(51);
      }
    });

    it('keeps every register in the interrupt handler, the music playing', () => {
      call('hw_init');
      call('play_music', { a: sym('MUSIC_THEME') });
      call('play_sfx', { a: sym('SFX_ZAP') });
      for (let i = 0; i < 12; i++) {
        // wait for the VSYNC: the handler plays the music then
        cpc.cpu.iff1 = false;
        cpc.cpu.pc = sym('idle');
        while ((cpc.ioRead(0xf500) & 1) === (i & 1)) cpc.stepInstruction();
        Object.assign(cpc.cpu, { a: 0x11, f: 0x22, b: 0x33, c: 0x44, d: 0x55, e: 0x66, h: 0x77, l: 0x88 });
        cpc.cpu.ix = IX;
        cpc.cpu.iy = IY;
        const before = registers();
        call('interrupt');
        expect(registers()).toEqual(before);
      }
      expect(ram()[sym('music_on')]).toBe(1);
      expect(cpc.psg.regs[8] + cpc.psg.regs[9] + cpc.psg.regs[10]).toBeGreaterThan(0);
    });

    it('shows a screen through the CRTC and draws a random byte keeping the other registers', () => {
      call('show_screen', { a: 0x80 });
      expect(cpc.crtc.regs[12]).toBe(0x20);
      expect(cpc.crtc.regs[13]).toBe(0);
      const seen = new Set<number>();
      for (let i = 0; i < 64; i++) {
        Object.assign(cpc.cpu, { b: 1, c: 2, d: 3, e: 4, h: 5, l: 6 });
        call('random');
        expect([cpc.cpu.b, cpc.cpu.c, cpc.cpu.d, cpc.cpu.e, cpc.cpu.h, cpc.cpu.l]).toEqual([
          1, 2, 3, 4, 5, 6,
        ]);
        seen.add(cpc.cpu.a);
      }
      expect(seen.size).toBeGreaterThan(40);
    });
  });

  describe('input', () => {
    it('sets the bits of the controls held, and of those just pressed', () => {
      cpc.keyboard.press(CpcKey.CursorLeft);
      cpc.keyboard.press(CpcKey.JoyFire1);
      cpc.cpu.ix = IX;
      cpc.cpu.iy = IY;
      call('read_input');
      expect([cpc.cpu.ix, cpc.cpu.iy]).toEqual([IX, IY]);
      expect(ram()[sym('input')]).toBe(sym('INPUT_LEFT') | sym('INPUT_FIRE'));
      expect(ram()[sym('input_pressed')]).toBe(sym('INPUT_LEFT') | sym('INPUT_FIRE'));
      cpc.keyboard.release(CpcKey.CursorLeft);
      cpc.keyboard.press(CpcKey.JoyUp);
      cpc.keyboard.press(CpcKey.Esc);
      cpc.keyboard.press(CpcKey.Shift); // not one of the game's keys
      call('read_input');
      expect(ram()[sym('input')]).toBe(sym('INPUT_UP') | sym('INPUT_FIRE') | sym('INPUT_QUIT'));
      expect(ram()[sym('input_pressed')]).toBe(sym('INPUT_UP') | sym('INPUT_QUIT'));
      cpc.keyboard.releaseAll();
      call('read_input');
      expect(ram()[sym('input')]).toBe(0);
    });

    it('reads one keyboard line', () => {
      cpc.keyboard.press(CpcKey.Space);
      call('read_line', { a: CpcKey.Space >> 3 });
      expect(cpc.cpu.a).toBe(1 << (CpcKey.Space & 7));
    });
  });

  describe('two screens, XOR sprites and lists', () => {
    beforeEach(() => {
      call('clear_screens');
      call('reset_lists');
    });

    it('draws a sprite with XOR, keeps IY, and records it on the back screen', () => {
      cpc.cpu.iy = IY;
      call('xor_sprite', { b: 10, c: 20, d: SPRITE >> 8, e: SPRITE & 0xff });
      expect(cpc.cpu.iy).toBe(IY);
      for (let x = 0; x < 4; x++) {
        expect(screen(10 + x, 20)).toBe(BOX_BYTES[x]);
        expect(screen(10 + x, 21)).toBe(BOX_BYTES[4 + x]);
      }
      expect(word(sym('sprites0'))).toBe(1);
      expect(word(sym('sprites1'))).toBe(0);
      // lines 7 and 8 are in two character rows: next_line moves on to the next one
      call('xor_sprite', { b: 0, c: 7, d: SPRITE >> 8, e: SPRITE & 0xff });
      expect(screen(0, 7)).toBe(BOX_BYTES[0]);
      expect(screen(0, 8)).toBe(BOX_BYTES[4]);
    });

    it('clips a sprite at the left and right edges of the screen', () => {
      const entry = (n: number): number => sym('sprites0') + 2 + n * sym('S_SIZE');
      call('xor_sprite', { b: 78, c: 50, d: SPRITE >> 8, e: SPRITE & 0xff });
      expect([screen(78, 50), screen(79, 50)]).toEqual(BOX_BYTES.slice(0, 2));
      expect(screen(0, 51)).toBe(0); // nothing wraps onto the next line
      expect(ram()[entry(0) + sym('S_DRAWN')]).toBe(2);
      call('xor_sprite', { b: -3 & 0xff, c: 60, d: SPRITE >> 8, e: SPRITE & 0xff });
      expect(screen(0, 60)).toBe(BOX_BYTES[3]);
      expect(screen(0, 61)).toBe(BOX_BYTES[7]);
      expect(screen(1, 60)).toBe(0);
      expect(ram()[entry(1) + sym('S_DRAWN')]).toBe(1);
      expect(word(entry(1) + sym('S_DATA'))).toBe(SPRITE + 2 + 3);
      // wholly off either edge: neither drawn nor recorded
      call('xor_sprite', { b: -4 & 0xff, c: 70, d: SPRITE >> 8, e: SPRITE & 0xff });
      call('xor_sprite', { b: 80, c: 70, d: SPRITE >> 8, e: SPRITE & 0xff });
      expect(word(sym('sprites0'))).toBe(2);
    });

    it('erases what each screen drew, leaving what was under it, and fills no more than a list holds', () => {
      // a text on both screens, drawn straight
      call('text_both', {
        b: 4,
        c: 30,
        d: 0,
        e: solid(PENS.pen.yellow),
        h: sym('text_hello') >> 8,
        l: sym('text_hello') & 0xff,
      });
      const picture = (high: number): Uint8Array => ram().slice(high << 8, (high << 8) + 0x4000);
      const back = picture(0x80);
      const front = picture(0xc0);
      // the back screen: sprites over the text, then dots, more than the lists hold
      for (let i = 0; i < MAX_SPRITES + 2; i++)
        call('xor_sprite', { b: 4 + i, c: 30 + i, d: SPRITE >> 8, e: SPRITE & 0xff });
      expect(word(sym('sprites0'))).toBe(MAX_SPRITES);
      cpc.cpu.ix = IX;
      cpc.cpu.iy = IY;
      for (let i = 0; i < MAX_DOTS + 2; i++) call('xor_dot', { a: 0xff, b: 40 + i, c: 100 });
      expect([cpc.cpu.ix, cpc.cpu.iy]).toEqual([IX, IY]);
      expect(word(sym('dots0'))).toBe(MAX_DOTS);
      expect(screen(40 + MAX_DOTS, 100)).toBe(0); // not recorded, so not drawn
      call('xor_dot', { a: 0xff, b: 80, c: 100 }); // off the screen
      expect(word(sym('dots0'))).toBe(MAX_DOTS);
      // the other screen has its own lists
      ram()[sym('frames')] = ram()[sym('last_flip')] + 2;
      call('flip');
      expect(ram()[sym('back_hi')]).toBe(0xc0);
      expect(cpc.crtc.regs[12]).toBe(0x20);
      call('select_lists');
      call('xor_sprite', { b: 0, c: 0, d: SPRITE >> 8, e: SPRITE & 0xff });
      expect(word(sym('sprites1'))).toBe(1);
      expect(picture(0xc0)).not.toEqual(front);
      cpc.cpu.iy = IY;
      call('erase_back');
      expect(cpc.cpu.iy).toBe(IY);
      expect(picture(0xc0)).toEqual(front);
      // back to the first screen: everything it drew goes, the text stays
      ram()[sym('back_hi')] = 0x80;
      expect(picture(0x80)).not.toEqual(back);
      call('erase_back');
      expect(picture(0x80)).toEqual(back);
      expect(word(sym('sprites0'))).toBe(0);
      expect(word(sym('dots0'))).toBe(0);
    });

    it('flips no sooner than FLIP_FRAMES frames after the last flip', () => {
      ram()[sym('frames')] = 10;
      ram()[sym('last_flip')] = 9;
      // the frame counter moves on as the interrupt would
      let steps = 0;
      const cpu = cpc.cpu;
      cpu.sp -= 2;
      ram()[cpu.sp] = RETURN & 0xff;
      ram()[cpu.sp + 1] = RETURN >> 8;
      cpu.iff1 = false;
      cpu.pc = sym('flip');
      while (cpu.pc !== RETURN && steps < 100_000) {
        cpc.stepInstruction();
        if (++steps === 1000) ram()[sym('frames')] = 11;
      }
      expect(steps).toBeGreaterThan(1000);
      expect(ram()[sym('last_flip')]).toBe(11);
    });

    it('clears lines of the back screen', () => {
      ram().fill(0x55, 0x8000, 0xc000);
      call('clear_lines', { b: 2, c: 9 });
      expect(screen(0, 9)).toBe(0);
      expect(screen(79, 10)).toBe(0);
      expect(screen(0, 11)).toBe(0x55);
      expect(screen(79, 8)).toBe(0x55);
    });
  });

  describe('text', () => {
    it('writes text in a colour on the chosen screen, keeping IX and IY', () => {
      ram()[sym('text_hi')] = 0xc0;
      cpc.cpu.ix = IX;
      cpc.cpu.iy = IY;
      const colour = solid(PENS.pen.cyan);
      call('draw_text', { b: 6, c: 40, e: colour, h: sym('text_hello') >> 8, l: sym('text_hello') & 0xff });
      expect([cpc.cpu.ix, cpc.cpu.iy]).toEqual([IX, IY]);
      const font = fontBinary();
      const glyphAt = (ch: string, row: number, byte: number): number =>
        font[(ch.charCodeAt(0) - FIRST_CHAR) * CHAR_BYTES * CHAR_LINES + row * CHAR_BYTES + byte] & colour;
      for (const [i, ch] of ['H', 'I', '!'].entries())
        for (let row = 0; row < CHAR_LINES; row++)
          for (let b = 0; b < CHAR_BYTES; b++)
            expect(screen(6 + 3 * i + b, 40 + row, 0xc0)).toBe(glyphAt(ch, row, b));
      expect(screen(6, 40, 0x80)).toBe(0);
    });

    it('writes a character outside the font as a space, and centres a text', () => {
      ram().fill(0xff, 0xc000, 0x10000);
      ram()[sym('text_hi')] = 0xc0;
      call('draw_text', { b: 0, c: 0, e: 0xff, h: sym('text_odd') >> 8, l: sym('text_odd') & 0xff });
      for (let x = 0; x < 6; x++) expect(screen(x, 3, 0xc0)).toBe(0);
      call('text_centred', { c: 100, e: 0xff, h: sym('text_hello') >> 8, l: sym('text_hello') & 0xff });
      // 3 characters of 3 bytes: from column (80 - 9) / 2
      expect(screen(34, 100, 0xc0)).toBe(0xff); // left as it was
      expect(screen(35, 100, 0xc0)).toBe(fontBinary()[('H'.charCodeAt(0) - FIRST_CHAR) * 21]);
    });

    it('writes BCD numbers and two digits as text', () => {
      const at = 0x7000;
      ram().set([0x01, 0x23, 0x45], 0x7100);
      call('bcd_text', { b: 3, d: at >> 8, e: at & 0xff, h: 0x71, l: 0 });
      expect(String.fromCharCode(...ram().subarray(at, at + 7))).toBe('012345\0');
      call('two_digits', { a: 7, d: at >> 8, e: at & 0xff });
      expect(String.fromCharCode(...ram().subarray(at, at + 3))).toBe('07\0');
      call('two_digits', { a: 99, d: at >> 8, e: at & 0xff });
      expect(String.fromCharCode(...ram().subarray(at, at + 2))).toBe('99');
    });
  });

  describe('music', () => {
    it('plays the song on the three voices and an effect on the third, then stops', () => {
      call('play_music', { a: sym('MUSIC_THEME') });
      call('music_tick');
      const psg = cpc.psg.regs;
      expect(psg[8]).toBe(12); // the lead's volume envelope
      expect(psg[0] | (psg[1] << 8)).toBe(periodOf('c4'));
      call('music_tick');
      expect(psg[8]).toBe(10);
      expect(psg[0] | (psg[1] << 8)).toBe(periodOf('c5')); // its arpeggio, an octave up
      expect(psg[7] & 0b001).toBe(0); // voice A's tone on
      call('play_sfx', { a: sym('SFX_ZAP') });
      call('music_tick');
      expect(psg[4] | (psg[5] << 8)).toBe(100);
      expect(psg[10]).toBe(12);
      call('music_tick');
      expect(psg[4]).toBe(254); // a low byte of 255 would end the effect
      call('music_tick');
      expect(word(sym('sfx_ptr'))).toBe(0);
      expect(psg[10]).toBe(0);
      call('stop_music');
      expect([psg[7], psg[8], psg[9], psg[10]]).toEqual([0x3f, 0, 0, 0]);
    });
  });
});

describe('the generators of disks/lib', () => {
  it('lay the screen lines out as the CRTC does in mode 0', () => {
    const lines = lineTable();
    expect(lines).toHaveLength(200);
    expect(lines.slice(0, 9)).toEqual([0, 0x800, 0x1000, 0x1800, 0x2000, 0x2800, 0x3000, 0x3800, 80]);
    expect(lineTable(16, 64)[8]).toBe(64);
    expect(dwLines([1, 2, 3], 2)).toEqual(['        dw 1,2', '        dw 3']);
    expect(lineTableAsm('lines')[0]).toBe('lines:');
    expect(equLines({ A: 1 })).toEqual(['A                equ 1']);
    expect(constantName('brightGreen')).toBe('BRIGHT_GREEN');
  });

  it('encode mode 0 bytes and a palette', () => {
    expect(mode0Byte(1, 0)).toBe(0x80);
    expect(mode0Byte(0, 1)).toBe(0x40);
    expect(mode0Byte(15, 15)).toBe(0xff);
    expect(mode0Byte(2, 4)).toBe(0x08 | 0x10);
    expect(encodeRow([1, 0, 0])).toEqual([0x80, 0]);
    expect(gateArrayColour(0)).toBe(0x54);
    expect(gateArrayColour(26)).toBe(0x4b);
    expect(PENS.names).toHaveLength(16);
    expect(penConstants(PENS)).toMatchObject({ PEN_WHITE: 5, COLOUR_WHITE: solid(5) });
    expect(PENS.rgb(PENS.pen.black)).toEqual([0, 0, 0]);
    expect(
      penPng(PENS, 2, 1, () => 0)
        .subarray(1, 4)
        .toString(),
    ).toBe('PNG');
    expect(() => palette({ wrong: 27 })).toThrow('no firmware colour');
    expect(() => palette(Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`p${i}`, 0])))).toThrow(
      '16',
    );
  });

  it('draw sprites from text, mirrored and in frames', () => {
    expect(BOX.map((s) => s.name)).toEqual(['box', 'box_2']);
    expect(BOX[0]).toMatchObject({ width: 4, height: 2 });
    expect(frameSteps(BOX)).toEqual({ SPR_BOX_NEXT: 2 + 8 });
    expect(mirror(['ab', 'cd'])).toEqual(['ba', 'dc']);
    expect(spritesAsm([BOX[0]])[1]).toBe('        db 4,2');
    expect(() => spriteFromText('odd', ['www'], CHARS)).toThrow('uneven');
    expect(() => spriteFromText('none', [], CHARS)).toThrow('no rows');
    expect(() => spriteFromText('pen', ['wz'], CHARS)).toThrow('no pen "z"');
    expect(() => spriteFrames('sizes', [['ww'], ['wwww']], CHARS)).toThrow('different sizes');
  });

  it('write the font, 21 bytes a character, lit pixels in pen 15', () => {
    expect(fontBinary()).toHaveLength(64 * CHAR_BYTES * CHAR_LINES);
    expect(glyph('?')).toHaveLength(7);
    expect(glyph('~')).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(fontAsm()[0]).toBe('font:');
    // "I": its middle column lit, the middle byte's left pixel
    expect(fontBinary()[('I'.charCodeAt(0) - FIRST_CHAR) * 21 + 3 + 1]).toBe(0xaa);
  });

  it('lay the key table out by keyboard line', () => {
    expect(inputConstants(CONTROLS)).toEqual({
      INPUT_UP: 1,
      INPUT_DOWN: 2,
      INPUT_LEFT: 4,
      INPUT_RIGHT: 8,
      INPUT_FIRE: 16,
      INPUT_QUIT: 32,
    });
    const table = keyTableAsm({ fire: [CpcKey.Space, CpcKey.JoyFire1] });
    expect(table).toEqual([
      'key_table:',
      '        db 69,255,128,0,0,0,0,0,0,0,1',
      '        db 73,255,32,0,0,0,0,0,1,0,0',
      '        db 0',
    ]);
    expect(table[1].split(',')).toHaveLength(KEY_ENTRY);
    expect(() =>
      inputConstants(Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`c${i}`, []]))),
    ).toThrow('8');
    expect(() => keyTableAsm(JSON.parse('{"fire":[99]}') as Controls)).toThrow('No key');
  });

  it('write music: notes, patterns of whole bars and songs of voices of one length', () => {
    expect(noteNumber('a4')).toBe(45);
    expect(periodOf('a4')).toBe(142);
    expect(() => noteNumber('h2')).toThrow('Bad note');
    expect(pattern(MUSIC, 'k/1 r/1').bytes).toEqual([129, noteNumber('c3'), 6, 96, 6]);
    expect(() => pattern(MUSIC, '@none c4/4')).toThrow('Unknown instrument');
    expect(() => pattern(MUSIC, 'c4/0')).toThrow('Bad length');
    expect(musicConstants(MUSIC)).toEqual({ MUSIC_THEME: 0, SFX_ZAP: 0 });
    expect(() => musicAsm({ ...MUSIC, patterns: { ...MUSIC.patterns, short: 'c4/3' } })).toThrow('3 units');
    expect(() => musicAsm({ ...MUSIC, songs: { theme: [['tune'], ['tune', 'tune'], ['tune']] } })).toThrow(
      'different lengths',
    );
    expect(() => musicAsm({ ...MUSIC, songs: { theme: [['nope'], ['tune'], ['tune']] } })).toThrow(
      'no pattern',
    );
    const two = musicAsm({ ...MUSIC, songs: { ...MUSIC.songs, other: [['beat'], ['beat'], ['beat']] } });
    expect(two).toContain('other_voice0:');
    expect(two).toContain('dw song_theme,song_other');
  });
});
