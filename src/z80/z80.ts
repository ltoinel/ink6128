/**
 * Zilog Z80 CPU core.
 *
 * Implements the full documented instruction set plus the commonly used
 * undocumented behaviour (IXH/IXL/IYH/IYL, SLL, DDCB register copies,
 * X/Y flags). Interrupts are level-triggered (as on the CPC Gate Array).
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
export const FLAG_X = 0x08;
export const FLAG_H = 0x10;
export const FLAG_Y = 0x20;
export const FLAG_Z = 0x40;
export const FLAG_S = 0x80;

const SZ = new Uint8Array(256);
const SZP = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  SZ[i] = (i & (FLAG_S | FLAG_X | FLAG_Y)) | (i === 0 ? FLAG_Z : 0);
  let p = i;
  p ^= p >> 4;
  p ^= p >> 2;
  p ^= p >> 1;
  SZP[i] = SZ[i] | ((p & 1) === 0 ? FLAG_PV : 0);
}

const IM_MODES = [0, 0, 1, 2, 0, 0, 1, 2];

export class Z80 {
  a = 0xff; f = 0xff;
  b = 0; c = 0; d = 0; e = 0; h = 0; l = 0;
  a_ = 0; f_ = 0; b_ = 0; c_ = 0; d_ = 0; e_ = 0; h_ = 0; l_ = 0;
  ix = 0xffff; iy = 0xffff; sp = 0xffff; pc = 0;
  i = 0; r = 0;
  iff1 = false; iff2 = false; im = 0;
  halted = false;
  /** Level of the /INT line (true = asserted). */
  irq = false;
  /** Value placed on the data bus during interrupt acknowledge (IM 0 / IM 2). */
  irqData = 0xff;
  wz = 0;

  private eiPending = false;
  /** 0 = HL, 1 = IX, 2 = IY */
  private idx = 0;

  constructor(private readonly bus: Z80Bus) {}

  reset(): void {
    this.pc = 0; this.i = 0; this.r = 0;
    this.iff1 = this.iff2 = false; this.im = 0;
    this.halted = false; this.eiPending = false;
    this.sp = 0xffff; this.a = 0xff; this.f = 0xff;
  }

  // ---- 16-bit register pairs ------------------------------------------------
  get bc(): number { return (this.b << 8) | this.c; }
  set bc(v: number) { this.b = (v >> 8) & 0xff; this.c = v & 0xff; }
  get de(): number { return (this.d << 8) | this.e; }
  set de(v: number) { this.d = (v >> 8) & 0xff; this.e = v & 0xff; }
  get hl(): number { return (this.h << 8) | this.l; }
  set hl(v: number) { this.h = (v >> 8) & 0xff; this.l = v & 0xff; }
  get af(): number { return (this.a << 8) | this.f; }
  set af(v: number) { this.a = (v >> 8) & 0xff; this.f = v & 0xff; }

  /** HL, IX or IY depending on the active prefix. */
  private get hlx(): number {
    return this.idx === 0 ? this.hl : this.idx === 1 ? this.ix : this.iy;
  }
  private set hlx(v: number) {
    v &= 0xffff;
    if (this.idx === 0) this.hl = v; else if (this.idx === 1) this.ix = v; else this.iy = v;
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
      case 0: return this.b;
      case 1: return this.c;
      case 2: return this.d;
      case 3: return this.e;
      case 4: return this.idx === 0 ? this.h : this.idx === 1 ? this.ix >> 8 : this.iy >> 8;
      case 5: return this.idx === 0 ? this.l : this.idx === 1 ? this.ix & 0xff : this.iy & 0xff;
      default: return this.a;
    }
  }
  private setR(r: number, v: number): void {
    switch (r) {
      case 0: this.b = v; break;
      case 1: this.c = v; break;
      case 2: this.d = v; break;
      case 3: this.e = v; break;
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
      default: this.a = v;
    }
  }
  /** Register access without IX/IY substitution (used alongside (IX+d)). */
  private getRPlain(r: number): number {
    switch (r) {
      case 0: return this.b; case 1: return this.c; case 2: return this.d; case 3: return this.e;
      case 4: return this.h; case 5: return this.l; default: return this.a;
    }
  }
  private setRPlain(r: number, v: number): void {
    switch (r) {
      case 0: this.b = v; break; case 1: this.c = v; break; case 2: this.d = v; break;
      case 3: this.e = v; break; case 4: this.h = v; break; case 5: this.l = v; break;
      default: this.a = v;
    }
  }

  /** rp table: BC DE HL/IX/IY SP */
  private getRP(p: number): number {
    switch (p) { case 0: return this.bc; case 1: return this.de; case 2: return this.hlx; default: return this.sp; }
  }
  private setRP(p: number, v: number): void {
    v &= 0xffff;
    switch (p) { case 0: this.bc = v; break; case 1: this.de = v; break; case 2: this.hlx = v; break; default: this.sp = v; }
  }
  /** rp2 table: BC DE HL/IX/IY AF */
  private getRP2(p: number): number { return p === 3 ? this.af : this.getRP(p); }
  private setRP2(p: number, v: number): void { if (p === 3) this.af = v & 0xffff; else this.setRP(p, v); }

  private cond(y: number): boolean {
    switch (y) {
      case 0: return (this.f & FLAG_Z) === 0;
      case 1: return (this.f & FLAG_Z) !== 0;
      case 2: return (this.f & FLAG_C) === 0;
      case 3: return (this.f & FLAG_C) !== 0;
      case 4: return (this.f & FLAG_PV) === 0;
      case 5: return (this.f & FLAG_PV) !== 0;
      case 6: return (this.f & FLAG_S) === 0;
      default: return (this.f & FLAG_S) !== 0;
    }
  }

  // ---- ALU ---------------------------------------------------------------------
  private add8(v: number, carry: number): void {
    const a = this.a;
    const res = a + v + carry;
    this.f = SZ[res & 0xff] | ((res >> 8) & FLAG_C) | ((a ^ v ^ res) & FLAG_H) |
      ((((a ^ ~v) & (a ^ res)) & 0x80) >> 5);
    this.a = res & 0xff;
  }
  private sub8(v: number, carry: number): number {
    const a = this.a;
    const res = a - v - carry;
    this.f = SZ[res & 0xff] | ((res >> 8) & FLAG_C) | FLAG_N | ((a ^ v ^ res) & FLAG_H) |
      ((((a ^ v) & (a ^ res)) & 0x80) >> 5);
    return res & 0xff;
  }
  private alu(op: number, v: number): void {
    switch (op) {
      case 0: this.add8(v, 0); break;
      case 1: this.add8(v, this.f & FLAG_C); break;
      case 2: this.a = this.sub8(v, 0); break;
      case 3: this.a = this.sub8(v, this.f & FLAG_C); break;
      case 4: this.a &= v; this.f = SZP[this.a] | FLAG_H; break;
      case 5: this.a ^= v; this.f = SZP[this.a]; break;
      case 6: this.a |= v; this.f = SZP[this.a]; break;
      default:
        this.sub8(v, 0);
        this.f = (this.f & ~(FLAG_X | FLAG_Y)) | (v & (FLAG_X | FLAG_Y));
    }
  }
  private inc8(v: number): number {
    const r = (v + 1) & 0xff;
    this.f = (this.f & FLAG_C) | SZ[r] | (r === 0x80 ? FLAG_PV : 0) | ((r & 0x0f) === 0 ? FLAG_H : 0);
    return r;
  }
  private dec8(v: number): number {
    const r = (v - 1) & 0xff;
    this.f = (this.f & FLAG_C) | FLAG_N | SZ[r] | (r === 0x7f ? FLAG_PV : 0) | ((r & 0x0f) === 0x0f ? FLAG_H : 0);
    return r;
  }
  private add16(a: number, b: number): number {
    const res = a + b;
    this.wz = (a + 1) & 0xffff;
    this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | ((res >> 16) & FLAG_C) |
      ((res >> 8) & (FLAG_X | FLAG_Y)) | (((a ^ b ^ res) >> 8) & FLAG_H);
    return res & 0xffff;
  }
  private adc16(b: number): void {
    const a = this.hl;
    const res = a + b + (this.f & FLAG_C);
    this.wz = (a + 1) & 0xffff;
    this.f = ((res >> 8) & (FLAG_S | FLAG_X | FLAG_Y)) | ((res & 0xffff) === 0 ? FLAG_Z : 0) |
      ((res >> 16) & FLAG_C) | (((a ^ b ^ res) >> 8) & FLAG_H) |
      ((((a ^ ~b) & (a ^ res)) & 0x8000) >> 13);
    this.hl = res & 0xffff;
  }
  private sbc16(b: number): void {
    const a = this.hl;
    const res = a - b - (this.f & FLAG_C);
    this.wz = (a + 1) & 0xffff;
    this.f = FLAG_N | ((res >> 8) & (FLAG_S | FLAG_X | FLAG_Y)) | ((res & 0xffff) === 0 ? FLAG_Z : 0) |
      ((res >> 16) & FLAG_C) | (((a ^ b ^ res) >> 8) & FLAG_H) |
      ((((a ^ b) & (a ^ res)) & 0x8000) >> 13);
    this.hl = res & 0xffff;
  }
  private rot(y: number, v: number): number {
    let c: number;
    switch (y) {
      case 0: c = v >> 7; v = ((v << 1) | c) & 0xff; break;
      case 1: c = v & 1; v = (v >> 1) | (c << 7); break;
      case 2: c = v >> 7; v = ((v << 1) | (this.f & FLAG_C)) & 0xff; break;
      case 3: c = v & 1; v = (v >> 1) | ((this.f & FLAG_C) << 7); break;
      case 4: c = v >> 7; v = (v << 1) & 0xff; break;
      case 5: c = v & 1; v = (v >> 1) | (v & 0x80); break;
      case 6: c = v >> 7; v = ((v << 1) | 1) & 0xff; break;
      default: c = v & 1; v = v >> 1;
    }
    this.f = SZP[v] | c;
    return v;
  }
  private bit(n: number, v: number, xy: number): void {
    const set = v & (1 << n);
    this.f = (this.f & FLAG_C) | FLAG_H | (xy & (FLAG_X | FLAG_Y)) |
      (set ? (n === 7 ? FLAG_S : 0) : FLAG_Z | FLAG_PV);
  }
  private daa(): void {
    const a = this.a;
    let t = 0;
    let c = this.f & FLAG_C;
    const n = this.f & FLAG_N;
    if ((this.f & FLAG_H) || (a & 0x0f) > 9) t |= 0x06;
    if (c || a > 0x99) { t |= 0x60; c = FLAG_C; }
    let h: number;
    if (n) h = (this.f & FLAG_H) && (a & 0x0f) < 6 ? FLAG_H : 0;
    else h = (a & 0x0f) > 9 ? FLAG_H : 0;
    this.a = (n ? a - t : a + t) & 0xff;
    this.f = SZP[this.a] | h | n | c;
  }

  // ---- execution -----------------------------------------------------------
  /** Executes one instruction (or interrupt acknowledge). Returns T-states. */
  step(): number {
    if (this.irq && this.iff1 && !this.eiPending) return this.interrupt();
    this.eiPending = false;
    if (this.halted) {
      this.r = (this.r & 0x80) | ((this.r + 1) & 0x7f);
      return 4;
    }
    this.idx = 0;
    return this.execMain(this.fetchOp());
  }

  private interrupt(): number {
    if (this.halted) { this.halted = false; }
    this.iff1 = this.iff2 = false;
    this.r = (this.r & 0x80) | ((this.r + 1) & 0x7f);
    this.bus.interruptAck?.();
    this.push(this.pc);
    if (this.im === 2) {
      this.pc = this.read16(((this.i << 8) | (this.irqData & 0xfe)) & 0xffff);
      this.wz = this.pc;
      return 19;
    }
    // IM 0 with RST 38h on the bus (CPC data bus floats to 0xFF) and IM 1.
    this.pc = this.im === 0 ? this.irqData & 0x38 : 0x38;
    this.wz = this.pc;
    return 13;
  }

  private execIndexed(which: number): number {
    const op = this.fetchOp();
    if (op === 0xdd) return 4 + this.execIndexed(1);
    if (op === 0xfd) return 4 + this.execIndexed(2);
    if (op === 0xed) { this.idx = 0; return 4 + this.execED(); }
    this.idx = which;
    if (op === 0xcb) {
      const cyc = this.execIndexedCB();
      this.idx = 0;
      return cyc;
    }
    const cyc = this.execMain(op);
    this.idx = 0;
    return cyc + 4;
  }

  private execMain(op: number): number {
    const x = op >> 6;
    const y = (op >> 3) & 7;
    const z = op & 7;
    const extra = this.idx === 0 ? 0 : 8;

    if (x === 1) {
      if (op === 0x76) { this.halted = true; return 4; }
      if (z === 6) { const ad = this.addrHL(); this.setRPlain(y, this.bus.read(ad)); return 7 + extra; }
      if (y === 6) { const ad = this.addrHL(); this.bus.write(ad, this.getRPlain(z)); return 7 + extra; }
      this.setR(y, this.getR(z));
      return 4;
    }
    if (x === 2) {
      if (z === 6) { const ad = this.addrHL(); this.alu(y, this.bus.read(ad)); return 7 + extra; }
      this.alu(y, this.getR(z));
      return 4;
    }

    const p = y >> 1;
    const q = y & 1;

    if (x === 0) {
      switch (z) {
        case 0:
          switch (y) {
            case 0: return 4;
            case 1: {
              let t = this.a; this.a = this.a_; this.a_ = t;
              t = this.f; this.f = this.f_; this.f_ = t;
              return 4;
            }
            case 2: {
              const d = this.fetchDisp();
              this.b = (this.b - 1) & 0xff;
              if (this.b !== 0) { this.pc = (this.pc + d) & 0xffff; this.wz = this.pc; return 13; }
              return 8;
            }
            case 3: {
              const d = this.fetchDisp();
              this.pc = (this.pc + d) & 0xffff; this.wz = this.pc;
              return 12;
            }
            default: {
              const d = this.fetchDisp();
              if (this.cond(y - 4)) { this.pc = (this.pc + d) & 0xffff; this.wz = this.pc; return 12; }
              return 7;
            }
          }
        case 1:
          if (q === 0) { this.setRP(p, this.fetch16()); return 10; }
          this.hlx = this.add16(this.hlx, this.getRP(p));
          return 11;
        case 2:
          switch (y) {
            case 0: this.bus.write(this.bc, this.a); this.wz = ((this.a << 8) | ((this.bc + 1) & 0xff)); return 7;
            case 1: this.a = this.bus.read(this.bc); this.wz = (this.bc + 1) & 0xffff; return 7;
            case 2: this.bus.write(this.de, this.a); this.wz = ((this.a << 8) | ((this.de + 1) & 0xff)); return 7;
            case 3: this.a = this.bus.read(this.de); this.wz = (this.de + 1) & 0xffff; return 7;
            case 4: { const ad = this.fetch16(); this.write16(ad, this.hlx); this.wz = (ad + 1) & 0xffff; return 16; }
            case 5: { const ad = this.fetch16(); this.hlx = this.read16(ad); this.wz = (ad + 1) & 0xffff; return 16; }
            case 6: { const ad = this.fetch16(); this.bus.write(ad, this.a); this.wz = ((this.a << 8) | ((ad + 1) & 0xff)); return 13; }
            default: { const ad = this.fetch16(); this.a = this.bus.read(ad); this.wz = (ad + 1) & 0xffff; return 13; }
          }
        case 3:
          this.setRP(p, this.getRP(p) + (q === 0 ? 1 : -1));
          return 6;
        case 4:
          if (y === 6) { const ad = this.addrHL(); this.bus.write(ad, this.inc8(this.bus.read(ad))); return 11 + extra; }
          this.setR(y, this.inc8(this.getR(y)));
          return 4;
        case 5:
          if (y === 6) { const ad = this.addrHL(); this.bus.write(ad, this.dec8(this.bus.read(ad))); return 11 + extra; }
          this.setR(y, this.dec8(this.getR(y)));
          return 4;
        case 6:
          if (y === 6) {
            const ad = this.addrHL();
            this.bus.write(ad, this.fetch());
            return this.idx === 0 ? 10 : 15;
          }
          this.setR(y, this.fetch());
          return 7;
        default:
          switch (y) {
            case 0: {
              const c = this.a >> 7;
              this.a = ((this.a << 1) | c) & 0xff;
              this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | c | (this.a & (FLAG_X | FLAG_Y));
              return 4;
            }
            case 1: {
              const c = this.a & 1;
              this.a = (this.a >> 1) | (c << 7);
              this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | c | (this.a & (FLAG_X | FLAG_Y));
              return 4;
            }
            case 2: {
              const c = this.a >> 7;
              this.a = ((this.a << 1) | (this.f & FLAG_C)) & 0xff;
              this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | c | (this.a & (FLAG_X | FLAG_Y));
              return 4;
            }
            case 3: {
              const c = this.a & 1;
              this.a = (this.a >> 1) | ((this.f & FLAG_C) << 7);
              this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | c | (this.a & (FLAG_X | FLAG_Y));
              return 4;
            }
            case 4: this.daa(); return 4;
            case 5:
              this.a ^= 0xff;
              this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV | FLAG_C)) | FLAG_H | FLAG_N | (this.a & (FLAG_X | FLAG_Y));
              return 4;
            case 6:
              this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | FLAG_C | (this.a & (FLAG_X | FLAG_Y));
              return 4;
            default:
              this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | ((this.f & FLAG_C) << 4) |
                ((this.f & FLAG_C) ^ FLAG_C) | (this.a & (FLAG_X | FLAG_Y));
              return 4;
          }
      }
    }

    // x === 3
    switch (z) {
      case 0:
        if (this.cond(y)) { this.pc = this.pop(); this.wz = this.pc; return 11; }
        return 5;
      case 1:
        if (q === 0) { this.setRP2(p, this.pop()); return 10; }
        switch (p) {
          case 0: this.pc = this.pop(); this.wz = this.pc; return 10;
          case 1: {
            let t = this.b; this.b = this.b_; this.b_ = t;
            t = this.c; this.c = this.c_; this.c_ = t;
            t = this.d; this.d = this.d_; this.d_ = t;
            t = this.e; this.e = this.e_; this.e_ = t;
            t = this.h; this.h = this.h_; this.h_ = t;
            t = this.l; this.l = this.l_; this.l_ = t;
            return 4;
          }
          case 2: this.pc = this.hlx; return 4;
          default: this.sp = this.hlx; return 6;
        }
      case 2: {
        const ad = this.fetch16();
        this.wz = ad;
        if (this.cond(y)) this.pc = ad;
        return 10;
      }
      case 3:
        switch (y) {
          case 0: this.pc = this.fetch16(); this.wz = this.pc; return 10;
          case 1: return this.execCB();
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
            const v = this.read16(this.sp);
            this.write16(this.sp, this.hlx);
            this.hlx = v;
            this.wz = v;
            return 19;
          }
          case 5: {
            let t = this.d; this.d = this.h; this.h = t;
            t = this.e; this.e = this.l; this.l = t;
            return 4;
          }
          case 6: this.iff1 = this.iff2 = false; return 4;
          default: this.iff1 = this.iff2 = true; this.eiPending = true; return 4;
        }
      case 4: {
        const ad = this.fetch16();
        this.wz = ad;
        if (this.cond(y)) { this.push(this.pc); this.pc = ad; return 17; }
        return 10;
      }
      case 5:
        if (q === 0) { this.push(this.getRP2(p)); return 11; }
        switch (p) {
          case 0: { const ad = this.fetch16(); this.push(this.pc); this.pc = ad; this.wz = ad; return 17; }
          case 1: return this.execIndexed(1);
          case 2: return this.execED();
          default: return this.execIndexed(2);
        }
      case 6:
        this.alu(y, this.fetch());
        return 7;
      default:
        this.push(this.pc);
        this.pc = y << 3;
        this.wz = this.pc;
        return 11;
    }
  }

  private execCB(): number {
    const op = this.fetchOp();
    const x = op >> 6, y = (op >> 3) & 7, z = op & 7;
    if (z === 6) {
      const ad = this.hl;
      const v = this.bus.read(ad);
      if (x === 0) { this.bus.write(ad, this.rot(y, v)); return 15; }
      if (x === 1) { this.bit(y, v, this.wz >> 8); return 12; }
      if (x === 2) { this.bus.write(ad, v & ~(1 << y)); return 15; }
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
    const x = op >> 6, y = (op >> 3) & 7, z = op & 7;
    const v = this.bus.read(ad);
    if (x === 1) { this.bit(y, v, ad >> 8); return 20; }
    let res: number;
    if (x === 0) res = this.rot(y, v);
    else if (x === 2) res = v & ~(1 << y);
    else res = v | (1 << y);
    this.bus.write(ad, res);
    if (z !== 6) this.setRPlain(z, res);
    return 23;
  }

  private execED(): number {
    const op = this.fetchOp();
    const x = op >> 6, y = (op >> 3) & 7, z = op & 7;
    const p = y >> 1, q = y & 1;

    if (x === 1) {
      switch (z) {
        case 0: {
          const v = this.bus.ioRead(this.bc);
          this.wz = (this.bc + 1) & 0xffff;
          this.f = (this.f & FLAG_C) | SZP[v];
          if (y !== 6) this.setRPlain(y, v);
          return 12;
        }
        case 1:
          this.bus.ioWrite(this.bc, y === 6 ? 0 : this.getRPlain(y));
          this.wz = (this.bc + 1) & 0xffff;
          return 12;
        case 2:
          if (q === 0) this.sbc16(this.getRP(p)); else this.adc16(this.getRP(p));
          return 15;
        case 3: {
          const ad = this.fetch16();
          if (q === 0) this.write16(ad, this.getRP(p)); else this.setRP(p, this.read16(ad));
          this.wz = (ad + 1) & 0xffff;
          return 20;
        }
        case 4: {
          const v = this.a;
          this.a = 0;
          this.a = this.sub8(v, 0);
          return 8;
        }
        case 5:
          this.iff1 = this.iff2;
          this.pc = this.pop();
          this.wz = this.pc;
          return 14;
        case 6:
          this.im = IM_MODES[y];
          return 8;
        default:
          switch (y) {
            case 0: this.i = this.a; return 9;
            case 1: this.r = this.a; return 9;
            case 2:
              this.a = this.i;
              this.f = (this.f & FLAG_C) | SZ[this.a] | (this.iff2 ? FLAG_PV : 0);
              return 9;
            case 3:
              this.a = this.r;
              this.f = (this.f & FLAG_C) | SZ[this.a] | (this.iff2 ? FLAG_PV : 0);
              return 9;
            case 4: { // RRD
              const ad = this.hl;
              const v = this.bus.read(ad);
              this.bus.write(ad, ((this.a << 4) | (v >> 4)) & 0xff);
              this.a = (this.a & 0xf0) | (v & 0x0f);
              this.f = (this.f & FLAG_C) | SZP[this.a];
              this.wz = (ad + 1) & 0xffff;
              return 18;
            }
            case 5: { // RLD
              const ad = this.hl;
              const v = this.bus.read(ad);
              this.bus.write(ad, ((v << 4) | (this.a & 0x0f)) & 0xff);
              this.a = (this.a & 0xf0) | (v >> 4);
              this.f = (this.f & FLAG_C) | SZP[this.a];
              this.wz = (ad + 1) & 0xffff;
              return 18;
            }
            default: return 8;
          }
      }
    }

    if (x === 2 && z <= 3 && y >= 4) return this.blockOp(y, z);
    return 8; // invalid ED opcodes act as NOP NOP
  }

  private blockOp(y: number, z: number): number {
    const dec = (y & 1) === 1;
    const repeat = y >= 6;
    const step = dec ? -1 : 1;
    switch (z) {
      case 0: { // LDI / LDD / LDIR / LDDR
        const v = this.bus.read(this.hl);
        this.bus.write(this.de, v);
        this.hl = (this.hl + step) & 0xffff;
        this.de = (this.de + step) & 0xffff;
        this.bc = (this.bc - 1) & 0xffff;
        const n = (v + this.a) & 0xff;
        this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_C)) | (this.bc !== 0 ? FLAG_PV : 0) |
          (n & FLAG_X) | ((n << 4) & FLAG_Y);
        if (repeat && this.bc !== 0) {
          this.pc = (this.pc - 2) & 0xffff;
          this.wz = (this.pc + 1) & 0xffff;
          return 21;
        }
        return 16;
      }
      case 1: { // CPI / CPD / CPIR / CPDR
        const v = this.bus.read(this.hl);
        const res = (this.a - v) & 0xff;
        this.hl = (this.hl + step) & 0xffff;
        this.bc = (this.bc - 1) & 0xffff;
        this.wz = (this.wz + step) & 0xffff;
        const hf = (this.a ^ v ^ res) & FLAG_H;
        const n = (res - (hf ? 1 : 0)) & 0xff;
        this.f = (this.f & FLAG_C) | FLAG_N | (SZ[res] & ~(FLAG_X | FLAG_Y)) | hf |
          (this.bc !== 0 ? FLAG_PV : 0) | (n & FLAG_X) | ((n << 4) & FLAG_Y);
        if (repeat && this.bc !== 0 && res !== 0) {
          this.pc = (this.pc - 2) & 0xffff;
          this.wz = (this.pc + 1) & 0xffff;
          return 21;
        }
        return 16;
      }
      case 2: { // INI / IND / INIR / INDR
        const v = this.bus.ioRead(this.bc);
        this.wz = (this.bc + step) & 0xffff;
        this.bus.write(this.hl, v);
        this.hl = (this.hl + step) & 0xffff;
        this.b = (this.b - 1) & 0xff;
        const k = v + ((this.c + step) & 0xff);
        this.f = SZ[this.b] | (v & 0x80 ? FLAG_N : 0) | (k > 0xff ? FLAG_H | FLAG_C : 0) |
          (SZP[(k & 7) ^ this.b] & FLAG_PV);
        if (repeat && this.b !== 0) { this.pc = (this.pc - 2) & 0xffff; return 21; }
        return 16;
      }
      default: { // OUTI / OUTD / OTIR / OTDR
        const v = this.bus.read(this.hl);
        this.b = (this.b - 1) & 0xff;
        this.bus.ioWrite(this.bc, v);
        this.wz = (this.bc + step) & 0xffff;
        this.hl = (this.hl + step) & 0xffff;
        const k = v + this.l;
        this.f = SZ[this.b] | (v & 0x80 ? FLAG_N : 0) | (k > 0xff ? FLAG_H | FLAG_C : 0) |
          (SZP[(k & 7) ^ this.b] & FLAG_PV);
        if (repeat && this.b !== 0) { this.pc = (this.pc - 2) & 0xffff; return 21; }
        return 16;
      }
    }
  }
}
