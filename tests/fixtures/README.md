# Test fixtures

## ZEXDOC

`zexdoc.com` is the Z80 instruction set exerciser by Frank D. Cringle (1994), a CP/M program
that runs every Z80 instruction on many operands and compares a CRC of the results with
those of a real Z80. `npm run zexdoc` runs it on Ink6128's CPU (`scripts/zex.ts`).

| File              | Contents                       | SHA-256                                                            |
| ----------------- | ------------------------------ | ------------------------------------------------------------------ |
| `zexdoc.com`      | The program, as run by the CPU | `34923a7ed82285d3038b2d54bd64899e12173eebb61f9d07b4fc72e78af2ae8f` |
| `zexdoc.z80`      | Its source code                | `4f7b83d5ed1b4ce34f1b6f19b996e40588e3698db9aa2e31bece377db5b91d99` |
| `COPYING.GPL-2.0` | The GNU General Public License |                                                                    |

ZEXDOC is free software under the GNU General Public License, version 2 or later (see
`COPYING.GPL-2.0`); it is **not** covered by Ink6128's MIT licence. Ink6128 only runs it as
a test and does not link to it. Both files are unmodified copies from
[z80emu](https://github.com/anotherlin/z80emu/tree/1c418fa0d719abab9273131113defbe276101d95/testfiles)
(commit `1c418fa`).
