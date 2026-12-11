/** Size of one memory bank: the CPC maps memory in four 16K slots. */
const BANK_SIZE = 0x4000;
const BANK_MASK = BANK_SIZE - 1;
const RAM_SIZE = 128 * 1024;

/**
 * 6128 RAM banking configurations: the 16K RAM bank mapped in each of the
 * four address slots. Banks 0-3 are the base 64K, banks 4-7 the second 64K.
 */
const RAM_CONFIGS: readonly (readonly [number, number, number, number])[] = [
  [0, 1, 2, 3],
  [0, 1, 2, 7],
  [4, 5, 6, 7],
  [0, 3, 2, 7],
  [0, 4, 2, 3],
  [0, 5, 2, 3],
  [0, 6, 2, 3],
  [0, 7, 2, 3],
];

export interface CpcRoms {
  /** 32K image: 16K OS firmware followed by 16K BASIC 1.1. */
  system: Uint8Array;
  /** Optional expansion ROMs by slot number (e.g. AMSDOS in slot 7). */
  upper?: Record<number, Uint8Array>;
}

/**
 * CPC 6128 memory: 128K of banked RAM, the lower (OS) ROM over &0000-&3FFF
 * and a selectable upper ROM over &C000-&FFFF. Writes always reach the RAM
 * underneath a ROM.
 */
export class Memory {
  readonly ram = new Uint8Array(RAM_SIZE);

  private readonly lowerRom: Uint8Array;
  private readonly basicRom: Uint8Array;
  private readonly upperRoms = new Map<number, Uint8Array>();

  private ramConfig = 0;
  private upperRomSlot = 0;
  private lowerRomEnabled = true;
  private upperRomEnabled = true;

  /** Per-slot read source and offset, rebuilt whenever the mapping changes. */
  private readonly readSource: Uint8Array[] = [];
  private readonly readOffset = [0, 0, 0, 0];
  private readonly writeOffset = [0, 0, 0, 0];

  constructor(roms: CpcRoms) {
    if (roms.system.length < 2 * BANK_SIZE) {
      throw new Error('CPC 6128 system ROM must be 32K (OS + BASIC)');
    }
    this.lowerRom = roms.system.subarray(0, BANK_SIZE);
    this.basicRom = roms.system.subarray(BANK_SIZE, 2 * BANK_SIZE);
    for (const [slot, data] of Object.entries(roms.upper ?? {})) {
      this.upperRoms.set(Number(slot), data);
    }
    this.remap();
  }

  reset(): void {
    this.ram.fill(0);
    this.ramConfig = 0;
    this.upperRomSlot = 0;
    this.lowerRomEnabled = true;
    this.upperRomEnabled = true;
    this.remap();
  }

  read(addr: number): number {
    const slot = addr >> 14;
    return this.readSource[slot][this.readOffset[slot] + (addr & BANK_MASK)];
  }

  write(addr: number, value: number): void {
    this.ram[this.writeOffset[addr >> 14] + (addr & BANK_MASK)] = value;
  }

  /** Selects one of the eight RAM banking configurations. */
  selectRamConfig(config: number): void {
    this.ramConfig = config & 7;
    this.remap();
  }

  /** Pages the lower and upper ROMs in or out. */
  setRomEnabled(lower: boolean, upper: boolean): void {
    this.lowerRomEnabled = lower;
    this.upperRomEnabled = upper;
    this.remap();
  }

  /** Whether a read at this address comes from the RAM, not from a ROM paged in over it. */
  readsRam(addr: number): boolean {
    return this.readSource[(addr >> 14) & 3] === this.ram;
  }

  /** RAM banking configuration and selected upper ROM, for snapshots. */
  get state(): { ramConfig: number; upperRomSlot: number } {
    return { ramConfig: this.ramConfig, upperRomSlot: this.upperRomSlot };
  }

  /** Selects the expansion ROM visible at &C000 (BASIC when the slot is empty). */
  selectUpperRom(slot: number): void {
    this.upperRomSlot = slot & 0xff;
    this.remap();
  }

  private remap(): void {
    const config = RAM_CONFIGS[this.ramConfig];
    for (let slot = 0; slot < 4; slot++) {
      const offset = config[slot] * BANK_SIZE;
      this.writeOffset[slot] = offset;
      this.readOffset[slot] = offset;
      this.readSource[slot] = this.ram;
    }
    if (this.lowerRomEnabled) {
      this.readSource[0] = this.lowerRom;
      this.readOffset[0] = 0;
    }
    if (this.upperRomEnabled) {
      this.readSource[3] = this.upperRoms.get(this.upperRomSlot) ?? this.basicRom;
      this.readOffset[3] = 0;
    }
  }
}
