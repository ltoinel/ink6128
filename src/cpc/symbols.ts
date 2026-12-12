/**
 * A program's labels for the debugger: the assembler's symbol table of a disc
 * built from Z80 sources (npm run disks writes it as <id>.sym.json next to the
 * .dsk), read back to name addresses and to take an address by its name.
 */

/** The labels file's name next to a disc: neonheat.dsk, neonheat.sym.json. */
export const SYMBOLS_EXTENSION = '.sym.json';

/** A label as the assembler reads it (src/z80/asm.ts): local labels are qualified, GLOBAL.LOCAL. */
const LABEL_NAME = /^[A-Za-z_.@][\w.@]*$/;
const ADDRESS_SPACE = 0x10000;
/** Instructions whose operand is where the code goes: JP, JR, CALL, DJNZ to &nnnn (not JP (HL)). */
const JUMP = /^(?:JP|JR|CALL|DJNZ)\b.*?&([0-9A-F]{4})$/;

/** Labels by address and addresses by name. */
export class SymbolTable {
  private readonly names = new Map<number, string>();
  private readonly addresses = new Map<string, number>();

  /** Labels in the order the program defines them, name and address. */
  constructor(labels: Iterable<readonly [string, number]>) {
    for (const [name, address] of labels) {
      const key = name.toUpperCase();
      if (this.addresses.has(key)) continue;
      this.addresses.set(key, address);
      const shown = this.names.get(address);
      // Several labels at one address: the first global one names it, rather than a local one.
      if (shown === undefined || (isLocal(shown) && !isLocal(key))) this.names.set(address, key);
    }
  }

  get size(): number {
    return this.addresses.size;
  }

  /** The label at this address, if there is one. */
  labelAt(address: number): string | undefined {
    return this.names.get(address & 0xffff);
  }

  /** The address of a label, whatever the case it is typed in (kill_ship is KILL_SHIP). */
  address(name: string): number | undefined {
    return this.addresses.get(name.trim().toUpperCase());
  }

  /** The label a jump or a call of the disassembly goes to: "CALL &4A12" gives KILL_SHIP. */
  jumpTarget(text: string): string | undefined {
    const match = JUMP.exec(text);
    return match ? this.labelAt(parseInt(match[1], 16)) : undefined;
  }
}

const isLocal = (name: string): boolean => name.includes('.');

/**
 * The symbols file of a disc, as npm run disks writes it: the labels (not the
 * EQU constants, which are not addresses in the code) in address order.
 */
export function symbolsFile(
  symbols: ReadonlyMap<string, number>,
  labels: ReadonlySet<string> | undefined,
): Record<string, number> {
  const entries = [...symbols].filter(([name]) => labels?.has(name) ?? true);
  // A stable sort keeps the program's order between labels at one address.
  entries.sort((a, b) => a[1] - b[1]);
  return Object.fromEntries(entries);
}

/** Reads a symbols file; entries that are not a label and an address are skipped. */
export function parseSymbols(json: unknown): SymbolTable | undefined {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return undefined;
  const labels = Object.entries(json as Record<string, unknown>).filter(
    (entry): entry is [string, number] =>
      LABEL_NAME.test(entry[0]) &&
      Number.isInteger(entry[1]) &&
      (entry[1] as number) >= 0 &&
      (entry[1] as number) < ADDRESS_SPACE,
  );
  return new SymbolTable(labels);
}
