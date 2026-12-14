/**
 * Snapshots in the "MV - SNA" format used by every CPC emulator: the CPU,
 * the chips' registers and the RAM. Versions 1 to 3 are read (including
 * version 3 compressed memory chunks); version 3 is written, with 128K.
 */
import type { Cpc } from './cpc';

const SIGNATURE = 'MV - SNA';
const HEADER_SIZE = 0x100;
const VERSION = 3;
/** Machine type stored by version 2+: 2 is the CPC 6128. */
const CPC_6128 = 2;
const KB = 1024;
const CHUNK_HEADER = 8;
/** Compressed memory chunks of version 3 use 0xE5 as their run-length marker. */
const RLE_MARKER = 0xe5;

const OFFSET = {
  version: 0x10,
  registers: 0x11, // F A C B E D L H R I
  iff1: 0x1b,
  iff2: 0x1c,
  ix: 0x1d,
  iy: 0x1f,
  sp: 0x21,
  pc: 0x23,
  im: 0x25,
  alternate: 0x26, // F' A' C' B' E' D' L' H'
  pen: 0x2e,
  inks: 0x2f,
  gaConfig: 0x40,
  ramConfig: 0x41,
  crtcSelected: 0x42,
  crtcRegisters: 0x43,
  romSelect: 0x55,
  ppi: 0x56, // A B C control
  psgSelected: 0x5a,
  psgRegisters: 0x5b,
  memorySize: 0x6b,
  machine: 0x6d,
  gaLineCounter: 0xb3,
} as const;

const word = (bytes: Uint8Array, offset: number): number => bytes[offset] | (bytes[offset + 1] << 8);

function setWord(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >> 8) & 0xff;
}

/** Saves the machine as a version 3 snapshot with the full 128K of RAM. */
export function saveSnapshot(cpc: Cpc): Uint8Array {
  const { cpu, gateArray, memory, crtc, ppi, psg } = cpc;
  const ram = memory.ram;
  const out = new Uint8Array(HEADER_SIZE + ram.length);
  for (let i = 0; i < SIGNATURE.length; i++) out[i] = SIGNATURE.charCodeAt(i);
  out[OFFSET.version] = VERSION;
  out.set([cpu.f, cpu.a, cpu.c, cpu.b, cpu.e, cpu.d, cpu.l, cpu.h, cpu.r, cpu.i], OFFSET.registers);
  out[OFFSET.iff1] = Number(cpu.iff1);
  out[OFFSET.iff2] = Number(cpu.iff2);
  setWord(out, OFFSET.ix, cpu.ix);
  setWord(out, OFFSET.iy, cpu.iy);
  setWord(out, OFFSET.sp, cpu.sp);
  // The format has no HALT flag: like other emulators, save the address of the
  // HALT itself, which runs again on load and halts the CPU until an interrupt.
  setWord(out, OFFSET.pc, cpu.halted ? (cpu.pc - 1) & 0xffff : cpu.pc);
  out[OFFSET.im] = cpu.im;
  out.set([cpu.f_, cpu.a_, cpu.c_, cpu.b_, cpu.e_, cpu.d_, cpu.l_, cpu.h_], OFFSET.alternate);
  const ga = gateArray.state;
  out[OFFSET.pen] = ga.pen;
  out.set(gateArray.inks, OFFSET.inks);
  out[OFFSET.gaConfig] = ga.config;
  out[OFFSET.ramConfig] = memory.state.ramConfig;
  out[OFFSET.crtcSelected] = crtc.selectedRegister;
  out.set(crtc.regs.subarray(0, 18), OFFSET.crtcRegisters);
  out[OFFSET.romSelect] = memory.state.upperRomSlot;
  const pio = ppi.state;
  out.set([pio.portA, ppi.read(1), pio.portC, pio.control], OFFSET.ppi);
  out[OFFSET.psgSelected] = psg.selectedRegister;
  out.set(psg.regs, OFFSET.psgRegisters);
  setWord(out, OFFSET.memorySize, ram.length / KB);
  out[OFFSET.machine] = CPC_6128;
  out[OFFSET.gaLineCounter] = ga.lineCounter;
  out.set(ram, HEADER_SIZE);
  return out;
}

/** Expands a version 3 "MEMn" chunk: 0xE5 count value, with 0xE5 0 for a literal 0xE5. */
function decompress(data: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  let o = 0;
  for (let i = 0; i < data.length && o < size; i++) {
    if (data[i] !== RLE_MARKER) {
      out[o++] = data[i];
    } else if (data[i + 1] === 0) {
      out[o++] = RLE_MARKER;
      i++;
    } else {
      out.fill(data[i + 2], o, Math.min(size, o + data[i + 1]));
      o += data[i + 1];
      i += 2;
    }
  }
  return out;
}

/** The RAM of a snapshot: an uncompressed dump, or version 3 memory chunks. */
function snapshotRam(bytes: Uint8Array, ramSize: number): Uint8Array {
  const ram = new Uint8Array(ramSize);
  const dumpSize = word(bytes, OFFSET.memorySize) * KB;
  ram.set(bytes.subarray(HEADER_SIZE, HEADER_SIZE + Math.min(dumpSize, ramSize)));
  let offset = HEADER_SIZE + dumpSize;
  while (offset + CHUNK_HEADER <= bytes.length) {
    const name = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const length = word(bytes, offset + 4) | (word(bytes, offset + 6) << 16);
    const data = bytes.subarray(offset + CHUNK_HEADER, offset + CHUNK_HEADER + length);
    const bank = /^MEM([0-9])$/.exec(name)?.[1];
    const start = bank === undefined ? ramSize : Number(bank) * 64 * KB;
    if (start < ramSize) ram.set(length === 64 * KB ? data : decompress(data, 64 * KB), start);
    offset += CHUNK_HEADER + length;
  }
  return ram;
}

/** Loads a snapshot into the machine. Throws if the data is not a snapshot. */
export function loadSnapshot(cpc: Cpc, bytes: Uint8Array): void {
  if (
    String.fromCharCode(...bytes.subarray(0, SIGNATURE.length)) !== SIGNATURE ||
    bytes.length < HEADER_SIZE
  ) {
    throw new Error('Not a CPC snapshot (.SNA)');
  }
  const ram = snapshotRam(bytes, cpc.memory.ram.length);
  cpc.reset();
  cpc.memory.ram.set(ram);
  restoreCpu(cpc, bytes);
  const version = bytes[OFFSET.version];
  cpc.gateArray.inks.set(bytes.subarray(OFFSET.inks, OFFSET.inks + 17).map((ink) => ink & 0x1f));
  cpc.gateArray.restore({
    pen: bytes[OFFSET.pen],
    config: bytes[OFFSET.gaConfig],
    lineCounter: version >= 3 ? bytes[OFFSET.gaLineCounter] : 0,
  });
  cpc.memory.selectRamConfig(bytes[OFFSET.ramConfig]);
  cpc.memory.selectUpperRom(bytes[OFFSET.romSelect]);
  cpc.crtc.restore(
    bytes.subarray(OFFSET.crtcRegisters, OFFSET.crtcRegisters + 18),
    bytes[OFFSET.crtcSelected],
  );
  cpc.psg.restore(bytes.subarray(OFFSET.psgRegisters, OFFSET.psgRegisters + 16), bytes[OFFSET.psgSelected]);
  cpc.ppi.restore({
    portA: bytes[OFFSET.ppi],
    portC: bytes[OFFSET.ppi + 2],
    control: bytes[OFFSET.ppi + 3],
  });
}

function restoreCpu(cpc: Cpc, bytes: Uint8Array): void {
  const cpu = cpc.cpu;
  [cpu.f, cpu.a, cpu.c, cpu.b, cpu.e, cpu.d, cpu.l, cpu.h, cpu.r, cpu.i] = bytes.subarray(
    OFFSET.registers,
    OFFSET.registers + 10,
  );
  [cpu.f_, cpu.a_, cpu.c_, cpu.b_, cpu.e_, cpu.d_, cpu.l_, cpu.h_] = bytes.subarray(
    OFFSET.alternate,
    OFFSET.alternate + 8,
  );
  cpu.iff1 = (bytes[OFFSET.iff1] & 1) !== 0;
  cpu.iff2 = (bytes[OFFSET.iff2] & 1) !== 0;
  cpu.ix = word(bytes, OFFSET.ix);
  cpu.iy = word(bytes, OFFSET.iy);
  cpu.sp = word(bytes, OFFSET.sp);
  cpu.pc = word(bytes, OFFSET.pc);
  cpu.im = bytes[OFFSET.im] & 3;
}
