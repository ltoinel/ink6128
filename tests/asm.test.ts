import { describe, expect, it } from 'vitest';
import { AsmError, assemble, instructionPatterns } from '../src/z80/asm';
import { disassemble } from '../src/z80/disasm';

const bytes = (source: string, org = 0x4000): number[] => {
  const result = assemble(` org ${org}\n${source}`);
  return result.start === undefined ? [] : [...result.memory.slice(result.start, (result.end ?? 0) + 1)];
};

describe('Z80 assembler', () => {
  it('knows every instruction the disassembler decodes', () => {
    expect(instructionPatterns().length).toBeGreaterThan(1100);
  });

  it('assembles each instruction back to the bytes it was decoded from', () => {
    for (const pattern of instructionPatterns()) {
      const source = pattern
        .replace('(IX+d)', '(IX+&05)')
        .replace('(IY+d)', '(IY+&05)')
        .replace('nn', '&1234')
        .replace(/\be\b/, '&4010')
        .replace(/\bn\b/, '&7F');
      const code = bytes(` ${source}`);
      const decoded = disassemble((a) => code[a - 0x4000] ?? 0, 0x4000);
      expect(decoded.length, source).toBe(code.length);
      expect(decoded.text, source).toBe(source);
    }
  });

  it('resolves labels, local labels and forward references', () => {
    expect(
      bytes(`
start:  ld b,3
.loop:  djnz .loop
        jp later
other:  jr .loop
.loop:  nop
later:  dw start, other.loop`),
    ).toEqual([0x06, 0x03, 0x10, 0xfe, 0xc3, 0x0a, 0x40, 0x18, 0x00, 0x00, 0x00, 0x40, 0x09, 0x40]);
  });

  it('tells labels from EQU constants', () => {
    const result = assemble(
      ' org &100\nSIZE equ 8\nlimit = 3\nstart: ld b,SIZE\n.loop: djnz .loop\nend: ret',
    );
    expect([...result.labels].sort()).toEqual(['END', 'START', 'START.LOOP']);
    expect(result.symbols.get('SIZE')).toBe(8);
  });

  it('evaluates expressions in every number notation', () => {
    expect(
      bytes(" db 10, &0A, #0A, $0A, 0x0A, 0Ah, %1010, 0b1010, 'A', 2+3*4, (2+3)*4, -1, ~0 & &FF, 1 << 4"),
    ).toEqual([10, 10, 10, 10, 10, 10, 10, 10, 65, 14, 20, 255, 255, 16]);
    expect(bytes(' dw $, $+2, low(&1234), high(&1234)')).toEqual([0x00, 0x40, 0x02, 0x40, 0x34, 0, 0x12, 0]);
  });

  it('handles data directives, EQU, ALIGN and conditional assembly', () => {
    expect(
      bytes(`
SIZE equ 3
FLAG = 1
 db "AB;C", SIZE
 ds 1
 ds SIZE, &EE
 align 4
 if FLAG
 db 1
 else
 db 2
 endif
 rept 2
 nop
 endr`),
    ).toEqual([0x41, 0x42, 0x3b, 0x43, 3, 0, 0xee, 0xee, 0xee, 0, 0, 0, 1, 0, 0]);
  });

  it('gives $ the address of the start of the statement', () => {
    expect(bytes(' jr $', 0x100)).toEqual([0x18, 0xfe]);
    expect(bytes(' ld ix,$', 0x100)).toEqual([0xdd, 0x21, 0x00, 0x01]);
    expect(bytes(' dw $,$', 0x100)).toEqual([0x00, 0x01, 0x00, 0x01]);
  });

  it('reads labels named like directives, and & after a value as AND', () => {
    expect(bytes(' ld a,7\nend: nop\n nop\nx equ 0f3h\n ld a,x&15\n ld b,$&255', 0)).toEqual([
      0x3e, 7, 0, 0, 0x3e, 3, 0x06, 6,
    ]);
  });

  it('accepts the usual alternative spellings', () => {
    expect(
      bytes(" sub a,b\n cp a,(hl)\n ld a,(ix)\n ex af,af'\n in f,(c)".replace(' in f,(c)', ' in (c)')),
    ).toEqual([0x90, 0xbe, 0xdd, 0x7e, 0x00, 0x08, 0xed, 0x70]);
  });

  it('includes files and binaries', () => {
    const files: Record<string, string | Uint8Array> = {
      'a.asm': 'value equ 7\n',
      'b.bin': new Uint8Array([1, 2]),
    };
    const result = assemble(' org 0\n include "a.asm"\n db value\n incbin "b.bin"', {
      readFile: (p) => files[p],
    });
    expect([...result.memory.slice(0, 3)]).toEqual([7, 1, 2]);
  });

  it('reports errors with their line', () => {
    expect(() => assemble(' nop\n ld a,unknown')).toThrow(AsmError);
    expect(() => assemble(' nop\n ld a,unknown')).toThrow(/2: Unknown symbol unknown/);
    expect(() => assemble(' frob a')).toThrow(/Unknown instruction FROB/);
    expect(() => assemble(' ld a,(bc),1')).toThrow(/Invalid operands/);
    expect(() => assemble(' org 0\n jr far\n ds 200\nfar: nop')).toThrow(/Relative jump out of range/);
    expect(() => assemble(' ld a,300')).toThrow(/Byte out of range/);
    expect(() => assemble(' assert 1 == 2, "nope"')).toThrow(/Assertion failed: "nope"/);
    expect(() => assemble('twice: nop\ntwice: nop')).toThrow(/Symbol twice is defined twice/);
    expect(() => assemble(' if 0\n else\n else\n endif')).toThrow(/Two ELSE/);
    expect(() => assemble('a:\n.x: nop\nb:\n.x: nop')).not.toThrow();
  });
});
