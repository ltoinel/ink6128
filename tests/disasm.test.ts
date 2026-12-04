import { describe, expect, it } from 'vitest';
import { disassemble, disassembleRange, startBefore } from '../src/z80/disasm';

const at = (bytes: number[], address = 0x4000) => {
  const memory = new Uint8Array(0x10000);
  memory.set(bytes, address);
  return disassemble((a) => memory[a], address);
};
const text = (...bytes: number[]): string => at(bytes).text;

describe('Z80 disassembler', () => {
  it.each([
    [[0x00], 'NOP'],
    [[0x01, 0x34, 0x12], 'LD BC,&1234'],
    [[0x08], "EX AF,AF'"],
    [[0x0a], 'LD A,(BC)'],
    [[0x12], 'LD (DE),A'],
    [[0x22, 0x00, 0xc0], 'LD (&C000),HL'],
    [[0x2a, 0x00, 0xc0], 'LD HL,(&C000)'],
    [[0x32, 0x10, 0x00], 'LD (&0010),A'],
    [[0x3a, 0x10, 0x00], 'LD A,(&0010)'],
    [[0x09], 'ADD HL,BC'],
    [[0x23], 'INC HL'],
    [[0x3b], 'DEC SP'],
    [[0x34], 'INC (HL)'],
    [[0x3d], 'DEC A'],
    [[0x36, 0x55], 'LD (HL),&55'],
    [[0x27], 'DAA'],
    [[0x3f], 'CCF'],
    [[0x41], 'LD B,C'],
    [[0x76], 'HALT'],
    [[0x7e], 'LD A,(HL)'],
    [[0x86], 'ADD A,(HL)'],
    [[0x9f], 'SBC A,A'],
    [[0xa8], 'XOR B'],
    [[0xbe], 'CP (HL)'],
    [[0xc0], 'RET NZ'],
    [[0xc1], 'POP BC'],
    [[0xf1], 'POP AF'],
    [[0xc3, 0x00, 0x01], 'JP &0100'],
    [[0xc9], 'RET'],
    [[0xd9], 'EXX'],
    [[0xe9], 'JP (HL)'],
    [[0xf9], 'LD SP,HL'],
    [[0xda, 0x34, 0x12], 'JP C,&1234'],
    [[0xd3, 0x7f], 'OUT (&7F),A'],
    [[0xdb, 0xf4], 'IN A,(&F4)'],
    [[0xe3], 'EX (SP),HL'],
    [[0xeb], 'EX DE,HL'],
    [[0xf3], 'DI'],
    [[0xfb], 'EI'],
    [[0xec, 0x00, 0x80], 'CALL PE,&8000'],
    [[0xf5], 'PUSH AF'],
    [[0xcd, 0x5a, 0xbb], 'CALL &BB5A'],
    [[0xe6, 0x0f], 'AND &0F'],
    [[0xfe, 0x20], 'CP &20'],
    [[0xff], 'RST &38'],
    [[0xcb, 0x00], 'RLC B'],
    [[0xcb, 0x36], 'SLL (HL)'],
    [[0xcb, 0x7f], 'BIT 7,A'],
    [[0xcb, 0x86], 'RES 0,(HL)'],
    [[0xcb, 0xfe], 'SET 7,(HL)'],
    [[0xed, 0x78], 'IN A,(C)'],
    [[0xed, 0x70], 'IN (C)'],
    [[0xed, 0x49], 'OUT (C),C'],
    [[0xed, 0x71], 'OUT (C),0'],
    [[0xed, 0x42], 'SBC HL,BC'],
    [[0xed, 0x7a], 'ADC HL,SP'],
    [[0xed, 0x43, 0x00, 0x90], 'LD (&9000),BC'],
    [[0xed, 0x7b, 0x00, 0xc0], 'LD SP,(&C000)'],
    [[0xed, 0x44], 'NEG'],
    [[0xed, 0x4d], 'RETI'],
    [[0xed, 0x45], 'RETN'],
    [[0xed, 0x56], 'IM 1'],
    [[0xed, 0x5e], 'IM 2'],
    [[0xed, 0x47], 'LD I,A'],
    [[0xed, 0x5f], 'LD A,R'],
    [[0xed, 0x6f], 'RLD'],
    [[0xed, 0xb0], 'LDIR'],
    [[0xed, 0xa1], 'CPI'],
    [[0xed, 0xb3], 'OTIR'],
    [[0xed, 0xaa], 'IND'],
    [[0xed, 0x00], 'NOP* (ED &00)'],
    [[0xdd, 0x21, 0x00, 0x40], 'LD IX,&4000'],
    [[0xfd, 0x09], 'ADD IY,BC'],
    [[0xdd, 0x29], 'ADD IX,IX'],
    [[0xdd, 0x7e, 0x05], 'LD A,(IX+&05)'],
    [[0xfd, 0x77, 0xfe], 'LD (IY-&02),A'],
    [[0xdd, 0x66, 0x01], 'LD H,(IX+&01)'],
    [[0xdd, 0x75, 0x01], 'LD (IX+&01),L'],
    [[0xdd, 0x36, 0x02, 0x99], 'LD (IX+&02),&99'],
    [[0xdd, 0x34, 0x80], 'INC (IX-&80)'],
    [[0xdd, 0x86, 0x03], 'ADD A,(IX+&03)'],
    [[0xdd, 0x7c], 'LD A,IXH'],
    [[0xfd, 0x65], 'LD IYH,IYL'],
    [[0xdd, 0x26, 0x10], 'LD IXH,&10'],
    [[0xdd, 0x2c], 'INC IXL'],
    [[0xdd, 0xa4], 'AND IXH'],
    [[0xdd, 0xe1], 'POP IX'],
    [[0xfd, 0xe5], 'PUSH IY'],
    [[0xdd, 0xe9], 'JP (IX)'],
    [[0xfd, 0xf9], 'LD SP,IY'],
    [[0xdd, 0xe3], 'EX (SP),IX'],
    [[0xdd, 0x22, 0x00, 0x50], 'LD (&5000),IX'],
    [[0xdd, 0xeb], 'EX DE,HL'],
    [[0xdd, 0x00], 'NOP'],
    [[0xdd, 0xdd], 'NOP*'],
    [[0xdd, 0xcb, 0x04, 0x46], 'BIT 0,(IX+&04)'],
    [[0xfd, 0xcb, 0xff, 0xfe], 'SET 7,(IY-&01)'],
    [[0xdd, 0xcb, 0x00, 0x06], 'RLC (IX+&00)'],
    [[0xdd, 0xcb, 0x00, 0x87], 'RES 0,(IX+&00),A'],
    [[0xdd, 0xcb, 0x00, 0x4f], 'BIT 1,(IX+&00)'],
  ])('%j → %s', (bytes, expected) => {
    expect(text(...bytes)).toBe(expected);
    expect(at(bytes).length).toBe(expected === 'NOP*' ? 1 : bytes.length);
  });

  it('computes relative jump targets', () => {
    expect(at([0x18, 0xfe], 0x8000).text).toBe('JR &8000');
    expect(at([0x20, 0x10], 0x8000).text).toBe('JR NZ,&8012');
    expect(at([0x10, 0x80], 0x8000).text).toBe('DJNZ &7F82');
    expect(at([0x38, 0x00], 0xfffe).text).toBe('JR C,&0000');
  });

  it('returns the address and bytes of the instruction', () => {
    expect(at([0xcd, 0x5a, 0xbb], 0x1234)).toEqual({
      address: 0x1234,
      length: 3,
      bytes: [0xcd, 0x5a, 0xbb],
      text: 'CALL &BB5A',
    });
  });

  it('decodes a run of instructions', () => {
    const memory = new Uint8Array(0x10000);
    memory.set([0x3e, 0x01, 0xcd, 0x5a, 0xbb, 0xc9], 0x100);
    const lines = disassembleRange((a) => memory[a], 0x100, 3);
    expect(lines.map((l) => `${l.address.toString(16)} ${l.text}`)).toEqual([
      '100 LD A,&01',
      '102 CALL &BB5A',
      '105 RET',
    ]);
  });

  it('finds where to start so that a given instruction is reached', () => {
    const memory = new Uint8Array(0x10000);
    // LD HL,&1234 / LD A,(IX+1) / NOP / target
    memory.set([0x21, 0x34, 0x12, 0xdd, 0x7e, 0x01, 0x00, 0xc9], 0x100);
    const read = (a: number): number => memory[a];
    const start = startBefore(read, 0x107, 3);
    const lines = disassembleRange(read, start, 6).map((l) => l.address);
    expect(lines).toContain(0x107);
    expect(startBefore(read, 0x107, 0)).toBe(0x107);
  });
});
