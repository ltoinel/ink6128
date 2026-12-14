/**
 * Zilog Z80 CPU core.
 *
 * Implements the full documented instruction set plus the commonly used
 * undocumented behaviour (IXH/IXL/IYH/IYL, SLL, DDCB register copies,
 * X/Y flags). Interrupts are level-triggered (as on the CPC Gate Array).
 *
 * Undocumented NMOS behaviour follows Sean Young's "The Undocumented Z80
 * Documented", Patrik Rak's z80test notes (SCF/CCF and Q) and David Banks'
 * block instruction research, as MAME's Z80 core also implements them.
 */

export interface Z80Bus {
  read(addr: number): number;
  write(addr: number, value: number): void;
  ioRead(port: number): number;
  ioWrite(port: number, value: number): void;
  /** Called when the CPU acknowledges a maskable interrupt. */
  interruptAck?(): void;
}

export const FLAG_C = 0x01;
export const FLAG_N = 0x02;
export const FLAG_PV = 0x04;
const FLAG_X = 0x08;
export const FLAG_H = 0x10;
const FLAG_Y = 0x20;
export const FLAG_Z = 0x40;
export const FLAG_S = 0x80;
/** The two undocumented flags, copies of bits 3 and 5 of a result. */
const FLAGS_XY = FLAG_X | FLAG_Y;

const SZ = new Uint8Array(256);
const SZP = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  SZ[i] = (i & (FLAG_S | FLAGS_XY)) | (i === 0 ? FLAG_Z : 0);
  let p = i;
  p ^= p >> 4;
  p ^= p >> 2;
  p ^= p >> 1;
  SZP[i] = SZ[i] | ((p & 1) === 0 ? FLAG_PV : 0);
}

const IM_MODES = [0, 0, 1, 2, 0, 0, 1, 2];

const PREFIX_IX = 0xdd;
const PREFIX_IY = 0xfd;
/** T-states of a DD/FD prefix byte that another prefix replaces (one M1 cycle). */
const WASTED_PREFIX_TSTATES = 4;

export class Z80 {
  a = 0xff;
  /** F; written through `f`, which records that the instruction changed the flags. */
  private flags = 0xff;
  b = 0;
  c = 0;
  d = 0;
  e = 0;
  h = 0;
  l = 0;
  a_ = 0;
  f_ = 0;
  b_ = 0;
  c_ = 0;
  d_ = 0;
  e_ = 0;
  h_ = 0;
  l_ = 0;
  ix = 0xffff;
  iy = 0xffff;
  sp = 0xffff;
  pc = 0;
  i = 0;
  r = 0;
  iff1 = false;
  iff2 = false;
  im = 0;
  halted = false;
  /** Level of the /INT line (true = asserted). */
  irq = false;
  /** Value placed on the data bus during interrupt acknowledge (IM 0 / IM 2). */
  irqData = 0xff;
  wz = 0;

  private eiPending = false;
  /** Set by the setter of `f`: the current instruction changed the flags. Cleared after each one. */
  private flagsChanged = false;
  /**
   * Patrik Rak's Q: F when the previous instruction changed the flags, else 0.
   * SCF and CCF read it (their X/Y are ((Q ^ F) | A) & &28 on an NMOS Z80).
   */
  private q = 0;
  /** The instruction just executed was LD A,I or LD A,R. */
  private afterLdAir = false;
  /** Data byte of the last INI/IND/OUTI/OUTD, for the flags of a repeat. */
  private blockIoData = 0;
  /** 0 = HL, 1 = IX, 2 = IY */
  private idx = 0;

  constructor(private readonly bus: Z80Bus) {}

  get f(): number {
    return this.flags;
  }
  set f(v: number) {
    this.flags = v;
    this.flagsChanged = true;
  }

  reset(): void {
    this.pc = 0;
    this.i = 0;
    this.r = 0;
    this.iff1 = this.iff2 = false;
    this.im = 0;
    this.halted = false;
    this.eiPending = false;
    this.sp = 0xffff;
    this.a = 0xff;
    this.flags = 0xff;
    this.q = 0;
    this.flagsChanged = false;
    this.afterLdAir = false;
  }

  // ---- 16-bit register pairs ------------------------------------------------
  get bc(): number {
    return (this.b << 8) | this.c;
  }
  set bc(v: number) {
    this.b = (v >> 8) & 0xff;
    this.c = v & 0xff;
  }
  get de(): number {
    return (this.d << 8) | this.e;
  }
  set de(v: number) {
    this.d = (v >> 8) & 0xff;
    this.e = v & 0xff;
  }
  get hl(): number {
    return (this.h << 8) | this.l;
  }
  set hl(v: number) {
    this.h = (v >> 8) & 0xff;
    this.l = v & 0xff;
  }
  get af(): number {
    return (this.a << 8) | this.f;
  }
  set af(v: number) {
    this.a = (v >> 8) & 0xff;
    // POP AF loads F without counting as a flag change for Q (as in MAME).
    this.flags = v & 0xff;
  }

  /** HL, IX or IY depending on the active prefix. */
  private get hlx(): number {
    return this.idx === 0 ? this.hl : this.idx === 1 ? this.ix : this.iy;
  }
  private set hlx(v: number) {
    v &= 0xffff;
    if (this.idx === 0) this.hl = v;
    else if (this.idx === 1) this.ix = v;
    else this.iy = v;
  }

  // ---- memory helpers -------------------------------------------------------
  private fetch(): number {
    const v = this.bus.read(this.pc);
    this.pc = (this.pc + 1) & 0xffff;
    return v;
  }
  private fetchOp(): number {
    this.r = (this.r & 0x80) | ((this.r + 1) & 0x7f);
    return this.fetch();
  }
  private fetch16(): number {
    const lo = this.fetch();
    return lo | (this.fetch() << 8);
  }
  private fetchDisp(): number {
    const d = this.fetch();
    return d < 128 ? d : d - 256;
  }
  private read16(addr: number): number {
    return this.bus.read(addr) | (this.bus.read((addr + 1) & 0xffff) << 8);
  }
  private write16(addr: number, v: number): void {
    this.bus.write(addr, v & 0xff);
    this.bus.write((addr + 1) & 0xffff, (v >> 8) & 0xff);
  }
  private push(v: number): void {
    this.sp = (this.sp - 1) & 0xffff;
    this.bus.write(this.sp, (v >> 8) & 0xff);
    this.sp = (this.sp - 1) & 0xffff;
    this.bus.write(this.sp, v & 0xff);
  }
  private pop(): number {
    const v = this.read16(this.sp);
    this.sp = (this.sp + 2) & 0xffff;
    return v;
  }

  /** Address of the (HL) / (IX+d) / (IY+d) operand. Fetches d when indexed. */
  private addrHL(): number {
    if (this.idx === 0) return this.hl;
    const a = (this.hlx + this.fetchDisp()) & 0xffff;
    this.wz = a;
    return a;
  }

  // ---- 8-bit register access (r = 0..7 : B C D E H L (HL) A) ------------------
  /** Register access honouring IXH/IXL substitution. */
  private getR(r: number): number {
    switch (r) {
      case 0:
        return this.b;
      case 1:
        return this.c;
      case 2:
        return this.d;
      case 3:
        return this.e;
      case 4:
        return this.idx === 0 ? this.h : this.idx === 1 ? this.ix >> 8 : this.iy >> 8;
      case 5:
        return this.idx === 0 ? this.l : this.idx === 1 ? this.ix & 0xff : this.iy & 0xff;
      default:
        return this.a;
    }
  }
  private setR(r: number, v: number): void {
    switch (r) {
      case 0:
        this.b = v;
        break;
      case 1:
        this.c = v;
        break;
      case 2:
        this.d = v;
        break;
      case 3:
        this.e = v;
        break;
      case 4:
        if (this.idx === 0) this.h = v;
        else if (this.idx === 1) this.ix = (this.ix & 0xff) | (v << 8);
        else this.iy = (this.iy & 0xff) | (v << 8);
        break;
      case 5:
        if (this.idx === 0) this.l = v;
        else if (this.idx === 1) this.ix = (this.ix & 0xff00) | v;
        else this.iy = (this.iy & 0xff00) | v;
        break;
      default:
        this.a = v;
    }
  }
  /** Register access without IX/IY substitution (used alongside (IX+d)). */
  private getRPlain(r: number): number {
    switch (r) {
      case 0:
        return this.b;
      case 1:
        return this.c;
      case 2:
        return this.d;
      case 3:
        return this.e;
      case 4:
        return this.h;
      case 5:
        return this.l;
      default:
        return this.a;
    }
  }
  private setRPlain(r: number, v: number): void {
    switch (r) {
      case 0:
        this.b = v;
        break;
      case 1:
        this.c = v;
        break;
      case 2:
        this.d = v;
        break;
      case 3:
        this.e = v;
        break;
      case 4:
        this.h = v;
        break;
      case 5:
        this.l = v;
        break;
      default:
        this.a = v;
    }
  }

  /** rp table: BC DE HL/IX/IY SP */
  private getRP(p: number): number {
    switch (p) {
      case 0:
        return this.bc;
      case 1:
        return this.de;
      case 2:
        return this.hlx;
      default:
        return this.sp;
    }
  }
  private setRP(p: number, v: number): void {
    v &= 0xffff;
    switch (p) {
      case 0:
        this.bc = v;
        break;
      case 1:
        this.de = v;
        break;
      case 2:
        this.hlx = v;
        break;
      default:
        this.sp = v;
    }
  }
  /** rp2 table: BC DE HL/IX/IY AF */
  private getRP2(p: number): number {
    return p === 3 ? this.af : this.getRP(p);
  }
  private setRP2(p: number, v: number): void {
    if (p === 3) this.af = v & 0xffff;
    else this.setRP(p, v);
  }

  private cond(y: number): boolean {
    switch (y) {
      case 0:
        return (this.f & FLAG_Z) === 0;
      case 1:
        return (this.f & FLAG_Z) !== 0;
      case 2:
        return (this.f & FLAG_C) === 0;
      case 3:
        return (this.f & FLAG_C) !== 0;
      case 4:
        return (this.f & FLAG_PV) === 0;
      case 5:
        return (this.f & FLAG_PV) !== 0;
      case 6:
        return (this.f & FLAG_S) === 0;
      default:
        return (this.f & FLAG_S) !== 0;
    }
  }

  // ---- ALU ---------------------------------------------------------------------
  private add8(v: number, carry: number): void {
    const a = this.a;
    const res = a + v + carry;
    this.f =
      SZ[res & 0xff] |
      ((res >> 8) & FLAG_C) |
      ((a ^ v ^ res) & FLAG_H) |
      (((a ^ ~v) & (a ^ res) & 0x80) >> 5);
    this.a = res & 0xff;
  }
  private sub8(v: number, carry: number): number {
    const a = this.a;
    const res = a - v - carry;
    this.f =
      SZ[res & 0xff] |
      ((res >> 8) & FLAG_C) |
      FLAG_N |
      ((a ^ v ^ res) & FLAG_H) |
      (((a ^ v) & (a ^ res) & 0x80) >> 5);
    return res & 0xff;
  }
  private alu(op: number, v: number): void {
    switch (op) {
      case 0:
        this.add8(v, 0);
        break;
      case 1:
        this.add8(v, this.f & FLAG_C);
        break;
      case 2:
        this.a = this.sub8(v, 0);
        break;
      case 3:
        this.a = this.sub8(v, this.f & FLAG_C);
        break;
      case 4:
        this.a &= v;
        this.f = SZP[this.a] | FLAG_H;
        break;
      case 5:
        this.a ^= v;
        this.f = SZP[this.a];
        break;
      case 6:
        this.a |= v;
        this.f = SZP[this.a];
        break;
      default:
        this.sub8(v, 0);
        this.f = (this.f & ~FLAGS_XY) | (v & FLAGS_XY);
    }
  }
  private inc8(v: number): number {
    const r = (v + 1) & 0xff;
    this.f = (this.f & FLAG_C) | SZ[r] | (r === 0x80 ? FLAG_PV : 0) | ((r & 0x0f) === 0 ? FLAG_H : 0);
    return r;
  }
  private dec8(v: number): number {
    const r = (v - 1) & 0xff;
    this.f =
      (this.f & FLAG_C) | FLAG_N | SZ[r] | (r === 0x7f ? FLAG_PV : 0) | ((r & 0x0f) === 0x0f ? FLAG_H : 0);
    return r;
  }
  private add16(a: number, b: number): number {
    const res = a + b;
    this.wz = (a + 1) & 0xffff;
    this.f =
      (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) |
      ((res >> 16) & FLAG_C) |
      ((res >> 8) & FLAGS_XY) |
      (((a ^ b ^ res) >> 8) & FLAG_H);
    return res & 0xffff;
  }
  private adc16(b: number): void {
    const a = this.hl;
    const res = a + b + (this.f & FLAG_C);
    this.wz = (a + 1) & 0xffff;
    this.f =
      ((res >> 8) & (FLAG_S | FLAGS_XY)) |
      ((res & 0xffff) === 0 ? FLAG_Z : 0) |
      ((res >> 16) & FLAG_C) |
      (((a ^ b ^ res) >> 8) & FLAG_H) |
      (((a ^ ~b) & (a ^ res) & 0x8000) >> 13);
    this.hl = res & 0xffff;
  }
  private sbc16(b: number): void {
    const a = this.hl;
    const res = a - b - (this.f & FLAG_C);
    this.wz = (a + 1) & 0xffff;
    this.f =
      FLAG_N |
      ((res >> 8) & (FLAG_S | FLAGS_XY)) |
      ((res & 0xffff) === 0 ? FLAG_Z : 0) |
      ((res >> 16) & FLAG_C) |
      (((a ^ b ^ res) >> 8) & FLAG_H) |
      (((a ^ b) & (a ^ res) & 0x8000) >> 13);
    this.hl = res & 0xffff;
  }
  private rot(y: number, v: number): number {
    let c: number;
    switch (y) {
      case 0:
        c = v >> 7;
        v = ((v << 1) | c) & 0xff;
        break;
      case 1:
        c = v & 1;
        v = (v >> 1) | (c << 7);
        break;
      case 2:
        c = v >> 7;
        v = ((v << 1) | (this.f & FLAG_C)) & 0xff;
        break;
      case 3:
        c = v & 1;
        v = (v >> 1) | ((this.f & FLAG_C) << 7);
        break;
      case 4:
        c = v >> 7;
        v = (v << 1) & 0xff;
        break;
      case 5:
        c = v & 1;
        v = (v >> 1) | (v & 0x80);
        break;
      case 6:
        c = v >> 7;
        v = ((v << 1) | 1) & 0xff;
        break;
      default:
        c = v & 1;
        v = v >> 1;
    }
    this.f = SZP[v] | c;
    return v;
  }
  private bit(n: number, v: number, xy: number): void {
    const set = v & (1 << n);
    this.f = (this.f & FLAG_C) | FLAG_H | (xy & FLAGS_XY) | (set ? (n === 7 ? FLAG_S : 0) : FLAG_Z | FLAG_PV);
  }
  private daa(): void {
    const a = this.a;
    let t = 0;
    let c = this.f & FLAG_C;
    const n = this.f & FLAG_N;
    if (this.f & FLAG_H || (a & 0x0f) > 9) t |= 0x06;
    if (c || a > 0x99) {
      t |= 0x60;
      c = FLAG_C;
    }
    let h: number;
    if (n) h = this.f & FLAG_H && (a & 0x0f) < 6 ? FLAG_H : 0;
    else h = (a & 0x0f) > 9 ? FLAG_H : 0;
    this.a = (n ? a - t : a + t) & 0xff;
    this.f = SZP[this.a] | h | n | c;
  }

  // ---- execution -----------------------------------------------------------
  /** Executes one instruction (or interrupt acknowledge). Returns T-states. */
  step(): number {
    if (this.irq && this.iff1 && !this.eiPending) return this.interrupt();
    this.eiPending = false;
    this.afterLdAir = false;
    if (this.halted) {
      // HALT executes NOPs, which do not change the flags.
      this.q = 0;
      this.flagsChanged = false;
      this.r = (this.r & 0x80) | ((this.r + 1) & 0x7f);
      return 4;
    }
    this.idx = 0;
    const tStates = this.execMain(this.fetchOp());
    this.q = this.flagsChanged ? this.flags : 0;
    this.flagsChanged = false;
    return tStates;
  }

  private interrupt(): number {
    if (this.halted) {
      this.halted = false;
    }
    // NMOS Z80: LD A,I / LD A,R copy IFF2 into P/V, but if an interrupt is
    // accepted right after them P/V reads 0 (Zilog's manual, Sean Young).
    if (this.afterLdAir) this.flags &= ~FLAG_PV;
    this.afterLdAir = false;
    this.iff1 = this.iff2 = false;
    this.r = (this.r & 0x80) | ((this.r + 1) & 0x7f);
    this.bus.interruptAck?.();
    this.push(this.pc);
    if (this.im === 2) {
      // All eight bits of the bus byte form the vector's low byte: bit 0 is
      // only 0 when a Zilog peripheral supplies it. On the CPC the bus floats
      // to &FF, so the vector is read at I:&FF and (I+1):&00.
      this.pc = this.read16(((this.i << 8) | this.irqData) & 0xffff);
      this.wz = this.pc;
      return 19;
    }
    // IM 0 with RST 38h on the bus (CPC data bus floats to 0xFF) and IM 1.
    this.pc = this.im === 0 ? this.irqData & 0x38 : 0x38;
    this.wz = this.pc;
    return 13;
  }

  /**
   * Runs the instruction after a DD/FD prefix. In a chain of prefixes only the
   * last one counts; each one before it is fetched (R + 1) and costs an M1
   * cycle. A loop, not recursion: a program may hold any number of them.
   */
  private execIndexed(which: number): number {
    // A prefix is fetched as an instruction that leaves the flags alone (Q = 0).
    this.q = 0;
    let wasted = 0;
    let op = this.fetchOp();
    while (op === PREFIX_IX || op === PREFIX_IY) {
      which = op === PREFIX_IX ? 1 : 2;
      wasted += WASTED_PREFIX_TSTATES;
      op = this.fetchOp();
    }
    if (op === 0xed) {
      this.idx = 0;
      return wasted + 4 + this.execED();
    }
    this.idx = which;
    if (op === 0xcb) {
      const cyc = this.execIndexedCB();
      this.idx = 0;
      return wasted + cyc;
    }
    const cyc = this.execMain(op);
    this.idx = 0;
    return wasted + cyc + 4;
  }

  /**
   * Executes an unprefixed opcode (or the instruction following DD/FD).
   * Opcodes are decoded by their octal fields: op = xx yyy zzz, with y = pp q.
   */
  private execMain(op: number): number {
    switch (op >> 6) {
      case 0:
        return this.execBlock0(op);
      case 1:
        return this.execLoad8(op);
      case 2:
        return this.execAlu8(op);
      default:
        return this.execBlock3(op);
    }
  }

  /** Extra T-states of an (IX+d) / (IY+d) operand compared to (HL). */
  private get indexedPenalty(): number {
    return this.idx === 0 ? 0 : 8;
  }

  /** 40-7F: LD r,r' and HALT. */
  private execLoad8(op: number): number {
    const y = (op >> 3) & 7;
    const z = op & 7;
    if (op === 0x76) {
      this.halted = true;
      return 4;
    }
    if (z === 6) {
      this.setRPlain(y, this.bus.read(this.addrHL()));
      return 7 + this.indexedPenalty;
    }
    if (y === 6) {
      this.bus.write(this.addrHL(), this.getRPlain(z));
      return 7 + this.indexedPenalty;
    }
    this.setR(y, this.getR(z));
    return 4;
  }

  /** 80-BF: ADD/ADC/SUB/SBC/AND/XOR/OR/CP A,r. */
  private execAlu8(op: number): number {
    const y = (op >> 3) & 7;
    const z = op & 7;
    if (z === 6) {
      this.alu(y, this.bus.read(this.addrHL()));
      return 7 + this.indexedPenalty;
    }
    this.alu(y, this.getR(z));
    return 4;
  }

  /** 00-3F: loads, 16-bit arithmetic, INC/DEC, relative jumps, accumulator ops. */
  private execBlock0(op: number): number {
    const y = (op >> 3) & 7;
    const p = y >> 1;
    const q = y & 1;
    switch (op & 7) {
      case 0:
        return this.execRelative(y);
      case 1:
        if (q === 0) {
          this.setRP(p, this.fetch16());
          return 10;
        }
        this.hlx = this.add16(this.hlx, this.getRP(p));
        return 11;
      case 2:
        return this.execIndirectLoad(y);
      case 3:
        this.setRP(p, this.getRP(p) + (q === 0 ? 1 : -1));
        return 6;
      case 4:
      case 5: {
        const increment = (op & 7) === 4;
        if (y === 6) {
          const addr = this.addrHL();
          const value = this.bus.read(addr);
          this.bus.write(addr, increment ? this.inc8(value) : this.dec8(value));
          return 11 + this.indexedPenalty;
        }
        const value = this.getR(y);
        this.setR(y, increment ? this.inc8(value) : this.dec8(value));
        return 4;
      }
      case 6:
        if (y === 6) {
          const addr = this.addrHL();
          this.bus.write(addr, this.fetch());
          return this.idx === 0 ? 10 : 15;
        }
        this.setR(y, this.fetch());
        return 7;
      default:
        this.execAccumulatorOp(y);
        return 4;
    }
  }

  /** NOP, EX AF,AF', DJNZ, JR and JR cc. */
  private execRelative(y: number): number {
    if (y === 0) return 4;
    if (y === 1) {
      [this.a, this.a_] = [this.a_, this.a];
      // Not a flag change for Q (as in MAME).
      [this.flags, this.f_] = [this.f_, this.flags];
      return 4;
    }
    const d = this.fetchDisp();
    if (y === 2) {
      this.b = (this.b - 1) & 0xff;
      if (this.b === 0) return 8;
      this.jumpRelative(d);
      return 13;
    }
    if (y === 3 || this.cond(y - 4)) {
      this.jumpRelative(d);
      return 12;
    }
    return 7;
  }

  private jumpRelative(d: number): void {
    this.pc = (this.pc + d) & 0xffff;
    this.wz = this.pc;
  }

  /** LD (BC)/(DE)/(nn),A, LD A,(BC)/(DE)/(nn), LD (nn),HL and LD HL,(nn). */
  private execIndirectLoad(y: number): number {
    switch (y) {
      case 0:
        this.storeA(this.bc);
        return 7;
      case 1:
        this.loadA(this.bc);
        return 7;
      case 2:
        this.storeA(this.de);
        return 7;
      case 3:
        this.loadA(this.de);
        return 7;
      case 4: {
        const addr = this.fetch16();
        this.write16(addr, this.hlx);
        this.wz = (addr + 1) & 0xffff;
        return 16;
      }
      case 5: {
        const addr = this.fetch16();
        this.hlx = this.read16(addr);
        this.wz = (addr + 1) & 0xffff;
        return 16;
      }
      case 6:
        this.storeA(this.fetch16());
        return 13;
      default:
        this.loadA(this.fetch16());
        return 13;
    }
  }

  private storeA(addr: number): void {
    this.bus.write(addr, this.a);
    this.wz = (this.a << 8) | ((addr + 1) & 0xff);
  }

  private loadA(addr: number): void {
    this.a = this.bus.read(addr);
    this.wz = (addr + 1) & 0xffff;
  }

  /** RLCA, RRCA, RLA, RRA, DAA, CPL, SCF, CCF. */
  private execAccumulatorOp(y: number): void {
    const carryIn = this.f & FLAG_C;
    const kept = this.f & (FLAG_S | FLAG_Z | FLAG_PV);
    let carryOut: number;
    switch (y) {
      case 0:
        carryOut = this.a >> 7;
        this.a = ((this.a << 1) | carryOut) & 0xff;
        break;
      case 1:
        carryOut = this.a & 1;
        this.a = (this.a >> 1) | (carryOut << 7);
        break;
      case 2:
        carryOut = this.a >> 7;
        this.a = ((this.a << 1) | carryIn) & 0xff;
        break;
      case 3:
        carryOut = this.a & 1;
        this.a = (this.a >> 1) | (carryIn << 7);
        break;
      case 4:
        this.daa();
        return;
      case 5:
        this.a ^= 0xff;
        this.f = kept | carryIn | FLAG_H | FLAG_N | (this.a & FLAGS_XY);
        return;
      case 6:
        this.f = kept | FLAG_C | this.scfCcfXY();
        return;
      default:
        // CCF: the old carry moves to H.
        this.f = kept | (carryIn << 4) | (carryIn ^ FLAG_C) | this.scfCcfXY();
        return;
    }
    this.f = kept | carryOut | (this.a & FLAGS_XY);
  }

  /**
   * X/Y of SCF and CCF on a Zilog NMOS Z80 (Patrik Rak, z80test): ((Q ^ F) | A).
   * After an instruction that changed the flags they are A's bits; otherwise
   * F's bits are ORed in as well.
   */
  private scfCcfXY(): number {
    return ((this.q ^ this.flags) | this.a) & FLAGS_XY;
  }

  /** C0-FF: stack, jumps, calls, I/O, exchanges, immediate ALU and prefixes. */
  private execBlock3(op: number): number {
    const y = (op >> 3) & 7;
    const p = y >> 1;
    const q = y & 1;
    switch (op & 7) {
      case 0:
        if (!this.cond(y)) return 5;
        this.pc = this.wz = this.pop();
        return 11;
      case 1:
        if (q === 0) {
          this.setRP2(p, this.pop());
          return 10;
        }
        return this.execReturnOrExchange(p);
      case 2: {
        const addr = (this.wz = this.fetch16());
        if (this.cond(y)) this.pc = addr;
        return 10;
      }
      case 3:
        return this.execMisc(y);
      case 4: {
        const addr = (this.wz = this.fetch16());
        if (!this.cond(y)) return 10;
        this.push(this.pc);
        this.pc = addr;
        return 17;
      }
      case 5:
        if (q === 0) {
          this.push(this.getRP2(p));
          return 11;
        }
        return this.execCallOrPrefix(p);
      case 6:
        this.alu(y, this.fetch());
        return 7;
      default:
        this.push(this.pc);
        this.pc = this.wz = y << 3;
        return 11;
    }
  }

  /** RET, EXX, JP (HL), LD SP,HL. */
  private execReturnOrExchange(p: number): number {
    switch (p) {
      case 0:
        this.pc = this.wz = this.pop();
        return 10;
      case 1:
        [this.b, this.b_] = [this.b_, this.b];
        [this.c, this.c_] = [this.c_, this.c];
        [this.d, this.d_] = [this.d_, this.d];
        [this.e, this.e_] = [this.e_, this.e];
        [this.h, this.h_] = [this.h_, this.h];
        [this.l, this.l_] = [this.l_, this.l];
        return 4;
      case 2:
        this.pc = this.hlx;
        return 4;
      default:
        this.sp = this.hlx;
        return 6;
    }
  }

  /** JP nn, CB prefix, OUT (n),A, IN A,(n), EX (SP),HL, EX DE,HL, DI, EI. */
  private execMisc(y: number): number {
    switch (y) {
      case 0:
        this.pc = this.wz = this.fetch16();
        return 10;
      case 1:
        return this.execCB();
      case 2: {
        const n = this.fetch();
        this.bus.ioWrite((this.a << 8) | n, this.a);
        this.wz = (this.a << 8) | ((n + 1) & 0xff);
        return 11;
      }
      case 3: {
        const port = (this.a << 8) | this.fetch();
        this.a = this.bus.ioRead(port);
        this.wz = (port + 1) & 0xffff;
        return 11;
      }
      case 4: {
        const value = this.read16(this.sp);
        this.write16(this.sp, this.hlx);
        this.hlx = this.wz = value;
        return 19;
      }
      case 5:
        // EX DE,HL always swaps the real HL, even after a DD/FD prefix.
        [this.d, this.h] = [this.h, this.d];
        [this.e, this.l] = [this.l, this.e];
        return 4;
      case 6:
        this.iff1 = this.iff2 = false;
        return 4;
      default:
        this.iff1 = this.iff2 = true;
        // Interrupts are only accepted after the instruction following EI.
        this.eiPending = true;
        return 4;
    }
  }

  /** CALL nn and the DD, ED, FD prefixes. */
  private execCallOrPrefix(p: number): number {
    switch (p) {
      case 0: {
        const addr = (this.wz = this.fetch16());
        this.push(this.pc);
        this.pc = addr;
        return 17;
      }
      case 1:
        return this.execIndexed(1);
      case 2:
        return this.execED();
      default:
        return this.execIndexed(2);
    }
  }

  private execCB(): number {
    const op = this.fetchOp();
    const x = op >> 6,
      y = (op >> 3) & 7,
      z = op & 7;
    if (z === 6) {
      const ad = this.hl;
      const v = this.bus.read(ad);
      if (x === 0) {
        this.bus.write(ad, this.rot(y, v));
        return 15;
      }
      if (x === 1) {
        this.bit(y, v, this.wz >> 8);
        return 12;
      }
      if (x === 2) {
        this.bus.write(ad, v & ~(1 << y));
        return 15;
      }
      this.bus.write(ad, v | (1 << y));
      return 15;
    }
    const v = this.getRPlain(z);
    if (x === 0) this.setRPlain(z, this.rot(y, v));
    else if (x === 1) this.bit(y, v, v);
    else if (x === 2) this.setRPlain(z, v & ~(1 << y));
    else this.setRPlain(z, v | (1 << y));
    return 8;
  }

  /** DD CB d op / FD CB d op */
  private execIndexedCB(): number {
    const ad = (this.hlx + this.fetchDisp()) & 0xffff;
    this.wz = ad;
    const op = this.fetch();
    const x = op >> 6,
      y = (op >> 3) & 7,
      z = op & 7;
    const v = this.bus.read(ad);
    if (x === 1) {
      this.bit(y, v, ad >> 8);
      return 20;
    }
    let res: number;
    if (x === 0) res = this.rot(y, v);
    else if (x === 2) res = v & ~(1 << y);
    else res = v | (1 << y);
    this.bus.write(ad, res);
    if (z !== 6) this.setRPlain(z, res);
    return 23;
  }

  /** ED-prefixed instructions. Undefined opcodes behave as an 8 T-state NOP. */
  private execED(): number {
    const op = this.fetchOp();
    const y = (op >> 3) & 7;
    const z = op & 7;
    if (op >> 6 === 1) return this.execEDBlock1(y, z);
    if (op >> 6 === 2 && z <= 3 && y >= 4) return this.execBlockTransfer(y, z);
    return 8;
  }

  /** ED 40-7F: port I/O, 16-bit ADC/SBC and loads, NEG, RETN/RETI, IM, I and R, RRD/RLD. */
  private execEDBlock1(y: number, z: number): number {
    const p = y >> 1;
    const q = y & 1;
    switch (z) {
      case 0: {
        const value = this.bus.ioRead(this.bc);
        this.wz = (this.bc + 1) & 0xffff;
        this.f = (this.f & FLAG_C) | SZP[value];
        // ED 70 (IN F,(C)) only affects the flags.
        if (y !== 6) this.setRPlain(y, value);
        return 12;
      }
      case 1:
        // ED 71 (OUT (C),0) outputs zero on an NMOS Z80.
        this.bus.ioWrite(this.bc, y === 6 ? 0 : this.getRPlain(y));
        this.wz = (this.bc + 1) & 0xffff;
        return 12;
      case 2:
        if (q === 0) this.sbc16(this.getRP(p));
        else this.adc16(this.getRP(p));
        return 15;
      case 3: {
        const addr = this.fetch16();
        if (q === 0) this.write16(addr, this.getRP(p));
        else this.setRP(p, this.read16(addr));
        this.wz = (addr + 1) & 0xffff;
        return 20;
      }
      case 4: {
        const value = this.a;
        this.a = 0;
        this.a = this.sub8(value, 0);
        return 8;
      }
      case 5:
        this.iff1 = this.iff2;
        this.pc = this.wz = this.pop();
        return 14;
      case 6:
        this.im = IM_MODES[y];
        return 8;
      default:
        return this.execEDRegisterOp(y);
    }
  }

  /** LD I,A, LD R,A, LD A,I, LD A,R, RRD, RLD. */
  private execEDRegisterOp(y: number): number {
    switch (y) {
      case 0:
        this.i = this.a;
        return 9;
      case 1:
        this.r = this.a;
        return 9;
      case 2:
      case 3:
        this.a = y === 2 ? this.i : this.r;
        // P/V reflects IFF2, which is how software reads the interrupt state.
        this.f = (this.f & FLAG_C) | SZ[this.a] | (this.iff2 ? FLAG_PV : 0);
        this.afterLdAir = true;
        return 9;
      case 4:
      case 5: {
        // Rotate a BCD digit between A and (HL): RRD to the right, RLD to the left.
        const addr = this.hl;
        const value = this.bus.read(addr);
        const lowA = this.a & 0x0f;
        if (y === 4) {
          this.bus.write(addr, ((lowA << 4) | (value >> 4)) & 0xff);
          this.a = (this.a & 0xf0) | (value & 0x0f);
        } else {
          this.bus.write(addr, ((value << 4) | lowA) & 0xff);
          this.a = (this.a & 0xf0) | (value >> 4);
        }
        this.f = (this.f & FLAG_C) | SZP[this.a];
        this.wz = (addr + 1) & 0xffff;
        return 18;
      }
      default:
        return 8;
    }
  }

  /**
   * ED A0-BB: block transfer, search and I/O. Bit 0 of y selects decrement,
   * and y >= 6 the repeating form, which re-executes itself until done.
   */
  private execBlockTransfer(y: number, z: number): number {
    const step = (y & 1) === 1 ? -1 : 1;
    let again: boolean;
    switch (z) {
      case 0:
        again = this.blockLoad(step);
        break;
      case 1:
        again = this.blockCompare(step);
        break;
      case 2:
        again = this.blockInput(step);
        break;
      default:
        again = this.blockOutput(step);
    }
    if (y < 6 || !again) return 16;
    this.pc = (this.pc - 2) & 0xffff;
    if (z <= 1) {
      this.wz = (this.pc + 1) & 0xffff;
      // David Banks: a repeating iteration takes X/Y from the high byte of PC,
      // which points back at the instruction.
      this.f = (this.f & ~FLAGS_XY) | ((this.pc >> 8) & FLAGS_XY);
    } else {
      this.setRepeatedIoFlags();
    }
    return 21;
  }

  /**
   * Flags of a repeating INIR/INDR/OTIR/OTDR iteration (David Banks' research,
   * MAME's block_io_interrupted_flags): X/Y from the high byte of PC, and with
   * a carry the ALU works out B - 1 (data bit 7 set) or B + 1 for H and P/V.
   */
  private setRepeatedIoFlags(): void {
    let parityOf = this.b;
    let halfCarry = 0;
    if (this.f & FLAG_C) {
      if (this.blockIoData & 0x80) {
        parityOf = this.b - 1;
        if ((this.b & 0x0f) === 0x00) halfCarry = FLAG_H;
      } else {
        parityOf = this.b + 1;
        if ((this.b & 0x0f) === 0x0f) halfCarry = FLAG_H;
      }
    }
    // P/V is inverted when the low three bits of that value have even parity.
    this.f =
      ((this.f & ~(FLAGS_XY | FLAG_H)) ^ (SZP[parityOf & 7] & FLAG_PV)) |
      ((this.pc >> 8) & FLAGS_XY) |
      halfCarry;
  }

  /** LDI / LDD. Returns whether a repeating form should continue. */
  private blockLoad(step: number): boolean {
    const value = this.bus.read(this.hl);
    this.bus.write(this.de, value);
    this.hl = (this.hl + step) & 0xffff;
    this.de = (this.de + step) & 0xffff;
    this.bc = (this.bc - 1) & 0xffff;
    const n = (value + this.a) & 0xff;
    this.f =
      (this.f & (FLAG_S | FLAG_Z | FLAG_C)) |
      (this.bc !== 0 ? FLAG_PV : 0) |
      (n & FLAG_X) |
      ((n << 4) & FLAG_Y);
    return this.bc !== 0;
  }

  /** CPI / CPD. Returns whether a repeating form should continue. */
  private blockCompare(step: number): boolean {
    const value = this.bus.read(this.hl);
    const result = (this.a - value) & 0xff;
    this.hl = (this.hl + step) & 0xffff;
    this.bc = (this.bc - 1) & 0xffff;
    this.wz = (this.wz + step) & 0xffff;
    const halfCarry = (this.a ^ value ^ result) & FLAG_H;
    const n = (result - (halfCarry ? 1 : 0)) & 0xff;
    this.f =
      (this.f & FLAG_C) |
      FLAG_N |
      (SZ[result] & ~FLAGS_XY) |
      halfCarry |
      (this.bc !== 0 ? FLAG_PV : 0) |
      (n & FLAG_X) |
      ((n << 4) & FLAG_Y);
    return this.bc !== 0 && result !== 0;
  }

  /** INI / IND. Returns whether a repeating form should continue. */
  private blockInput(step: number): boolean {
    const value = this.bus.ioRead(this.bc);
    this.wz = (this.bc + step) & 0xffff;
    this.bus.write(this.hl, value);
    this.hl = (this.hl + step) & 0xffff;
    this.b = (this.b - 1) & 0xff;
    this.setBlockIoFlags(value, value + ((this.c + step) & 0xff));
    return this.b !== 0;
  }

  /** OUTI / OUTD: B is decremented before it is placed on the address bus. */
  private blockOutput(step: number): boolean {
    const value = this.bus.read(this.hl);
    this.b = (this.b - 1) & 0xff;
    this.bus.ioWrite(this.bc, value);
    this.wz = (this.bc + step) & 0xffff;
    this.hl = (this.hl + step) & 0xffff;
    this.setBlockIoFlags(value, value + this.l);
    return this.b !== 0;
  }

  private setBlockIoFlags(value: number, k: number): void {
    this.blockIoData = value;
    this.f =
      SZ[this.b] |
      (value & 0x80 ? FLAG_N : 0) |
      (k > 0xff ? FLAG_H | FLAG_C : 0) |
      (SZP[(k & 7) ^ this.b] & FLAG_PV);
  }
}
