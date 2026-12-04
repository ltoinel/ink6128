/**
 * Runs the ZEXDOC/ZEXALL Z80 instruction exerciser under a minimal CP/M BDOS stub.
 * Usage: npx tsx scripts/zex.ts tests/fixtures/zexdoc.com
 */
import { readFileSync } from 'node:fs';
import { Z80 } from '../src/z80/z80';

const mem = new Uint8Array(0x10000);
mem.set(readFileSync(process.argv[2] ?? 'tests/fixtures/zexdoc.com'), 0x100);
mem[0x0000] = 0x76; // warm boot -> HALT
mem[0x0005] = 0xc9; // BDOS -> RET (intercepted below)
const cpu = new Z80({
  read: (a) => mem[a],
  write: (a, v) => {
    mem[a] = v;
  },
  ioRead: () => 0xff,
  ioWrite: () => {},
});
cpu.pc = 0x100;
cpu.sp = 0xf000;
let out = '';
let errors = 0;
while (!cpu.halted) {
  if (cpu.pc === 0x0005) {
    if (cpu.c === 2) out += String.fromCharCode(cpu.e);
    else if (cpu.c === 9) {
      for (let a = cpu.de; mem[a] !== 0x24; a++) out += String.fromCharCode(mem[a]);
    }
    if (out.includes('\n')) {
      const lines = out.split('\n');
      out = lines.pop()!;
      for (const l of lines) {
        process.stdout.write(l + '\n');
        if (l.includes('ERROR')) errors++;
      }
    }
  }
  cpu.step();
}
process.stdout.write(out + '\n');
process.exit(errors ? 1 : 0);
