import { describe, expect, it } from 'vitest';
import { instructionMicroseconds, type Access } from '../src/cpc/wait-states';

const m = (value = 0): Access => ({ kind: 'mem', write: false, value });
const w = (value = 0): Access => ({ kind: 'mem', write: true, value });
const inp: Access = { kind: 'io', write: false, value: 0 };
const out: Access = { kind: 'io', write: true, value: 0 };

/** Durations from the CPC timing tables (in NOPs, i.e. microseconds). */
describe('CPC instruction timing with Gate Array wait states', () => {
  const cases: [string, Access[], number, number, number][] = [
    ['NOP', [m(0)], 1, 4, 1],
    ['LD A,n', [m(0x3e), m()], 1, 7, 2],
    ['LD HL,(nn)', [m(0x2a), m(), m(), m(), m()], 1, 16, 5],
    ['JP nn', [m(0xc3), m(), m()], 1, 10, 3],
    ['INC HL', [m(0x23)], 1, 6, 2],
    ['ADD HL,BC', [m(0x09)], 1, 11, 3],
    ['INC (HL)', [m(0x34), m(), w()], 1, 11, 3],
    ['PUSH BC', [m(0xc5), w(), w()], 1, 11, 4],
    ['RST 38', [m(0xff), w(), w()], 1, 11, 4],
    ['POP BC', [m(0xc1), m(), m()], 1, 10, 3],
    ['CALL nn', [m(0xcd), m(), m(), w(), w()], 1, 17, 5],
    ['RET', [m(0xc9), m(), m()], 1, 10, 3],
    ['RET Z taken', [m(0xc8), m(), m()], 1, 11, 4],
    ['RET Z not taken', [m(0xc8)], 1, 5, 2],
    ['DJNZ taken', [m(0x10), m()], 1, 13, 4],
    ['DJNZ not taken', [m(0x10), m()], 1, 8, 3],
    ['JR e', [m(0x18), m()], 1, 12, 3],
    ['EX (SP),HL', [m(0xe3), m(), m(), w(), w()], 1, 19, 6],
    ['OUT (n),A', [m(0xd3), m(), out], 1, 11, 3],
    ['IN A,(n)', [m(0xdb), m(), inp], 1, 11, 3],
    ['OUT (C),A', [m(0xed), m(0x79), out], 2, 12, 4],
    ['IN A,(C)', [m(0xed), m(0x78), inp], 2, 12, 4],
    ['LDI', [m(0xed), m(0xa0), m(), w()], 2, 16, 5],
    ['LDIR (repeating)', [m(0xed), m(0xb0), m(), w()], 2, 21, 6],
    ['CPI', [m(0xed), m(0xa1), m()], 2, 16, 4],
    ['OUTI', [m(0xed), m(0xa3), m(), out], 2, 16, 5],
    ['INI', [m(0xed), m(0xa2), inp, w()], 2, 16, 5],
    ['OTIR (repeating)', [m(0xed), m(0xb3), m(), out], 2, 21, 6],
    ['OTIR (last)', [m(0xed), m(0xb3), m(), out], 2, 16, 5],
    ['OTDR (repeating)', [m(0xed), m(0xbb), m(), out], 2, 21, 6],
    ['INIR (repeating)', [m(0xed), m(0xb2), inp, w()], 2, 21, 6],
    ['INIR (last)', [m(0xed), m(0xb2), inp, w()], 2, 16, 5],
    ['INDR (repeating)', [m(0xed), m(0xba), inp, w()], 2, 21, 6],
    ['LDIR (last)', [m(0xed), m(0xb0), m(), w()], 2, 16, 5],
    ['CPIR (repeating)', [m(0xed), m(0xb1), m()], 2, 21, 6],
    ['RLD', [m(0xed), m(0x6f), m(), w()], 2, 18, 5],
    ['LD (nn),HL', [m(0x22), m(), m(), w(), w()], 1, 16, 5],
    ['LD A,(IX+d)', [m(0xdd), m(0x7e), m(), m()], 2, 19, 5],
    ['LD (IX+d),n', [m(0xdd), m(0x36), m(), m(), w()], 2, 19, 6],
    ['INC (IX+d)', [m(0xdd), m(0x34), m(), m(), w()], 2, 23, 6],
    ['BIT 0,(IX+d)', [m(0xdd), m(0xcb), m(), m(0x46), m()], 2, 20, 6],
    ['SET 0,(IX+d)', [m(0xfd), m(0xcb), m(), m(0xc6), m(), w()], 2, 23, 7],
    ['SET 0,(HL)', [m(0xcb), m(0xc6), m(), w()], 2, 15, 4],
  ];

  it.each(cases)('%s', (_name, accesses, m1, tStates, expected) => {
    expect(instructionMicroseconds(accesses, m1, tStates)).toBe(expected);
  });

  it('gives each length again from the bus pattern, whatever the data read or written', () => {
    for (const [, accesses, m1, tStates, expected] of cases) {
      // the opcode and prefix bytes stay; the operands and the data change
      const other = accesses.map((access, i) =>
        i < m1 ? access : { ...access, value: access.value ^ 0x5a },
      );
      expect(instructionMicroseconds(other, m1, tStates)).toBe(expected);
      expect(instructionMicroseconds(accesses, m1, tStates)).toBe(expected);
    }
  });

  it('tells apart patterns that differ only by an access, the M1 count or the T-states', () => {
    expect(instructionMicroseconds([m(0xc5), w(), w()], 1, 11)).toBe(4); // PUSH BC
    expect(instructionMicroseconds([m(0xc5), m(), m()], 1, 11)).toBe(4);
    expect(instructionMicroseconds([m(0xc8), m(), m()], 1, 10)).toBe(3); // RET Z taken is 11
    expect(instructionMicroseconds([m(0xed), m(0x79), out], 2, 12)).toBe(4);
    expect(instructionMicroseconds([m(0xed), m(0x79), inp], 2, 12)).toBe(4);
  });

  it('falls back to rounding when the accesses do not add up', () => {
    expect(instructionMicroseconds([], 0, 13)).toBe(4); // an interrupt: no opcode fetch seen
    expect(instructionMicroseconds([m()], 3, 4)).toBe(1); // more fetches than accesses (LD R,A)
    expect(instructionMicroseconds([m(), m(), m()], 1, 4)).toBe(1); // fewer T-states than accesses
    expect(instructionMicroseconds([m(0xdd), m(0x36), m()], 2, 9)).toBe(3); // placements exceed internal time
  });
});
