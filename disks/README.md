# disks/

The discs that come with Ink6128, one folder each, all laid out the same way. `npm run disks`
builds them into `public/disks/` (not committed), and the **Disks** screen shows each one as a
3" disc: its title and label picture on the paper label, its tagline underneath. It runs by
itself before `npm run dev` and `npm run build`.

Discs are original works: never recreate an existing commercial game.

## A new disc

```sh
npm run new-disk -- <id> [--title "My Game"] [--tagline "One line."] [--asm]
```

`<id>` is the folder name and the name in shared links (`?disk=<id>`): lower case letters,
digits and `-`, starting with a letter. The new folder already builds and runs: a BASIC
program, or with `--asm` a Z80 program and its BASIC loader. Then:

1. replace `label.png` with the disc's own picture;
2. write the program in `src/`;
3. `npm run dev`: the disc is on the Disks screen.

## Layout

```
disks/<id>/
├── disk.json     The card: title, tagline, label colour            required
├── label.png     The picture on the label, 512 x 208               required
├── build.ts      Exports build(): the .dsk bytes                   required
├── README.md     What it is, how to play, how it is made           required
├── src/          The sources: BASIC (.bas), Z80 assembly (.asm)    required
├── assets/       Generators of graphics, music, maps, texts        when needed
├── tools/        Scripts for the author (headless play, previews)  when needed
└── build/        Generated files, ignored by git                   when needed
```

`npm run disks` refuses a folder that misses a required file, and says which.

### disk.json

```json
{
  "title": "Neon Heat",
  "tagline": "Palmera Bay after dark: steal, drive, get rich.",
  "labelColour": "#f7f6f2"
}
```

| Field         | Shown                                                      |
| ------------- | ---------------------------------------------------------- |
| `title`       | On the label, in capitals, and under the disc              |
| `tagline`     | Under the disc                                             |
| `labelColour` | The label's paper around the picture (`#rgb` or `#rrggbb`) |

### label.png

The picture on the bottom of the disc, beside the title. It is shown at a ratio of
512 x 208, cropped to fit when it has another shape: a 128 x 104 mode 0 picture with each
pixel drawn as 4 x 2 PNG pixels gives exactly that. `disks/lib/png.ts` writes one from CPC
colours (`mode0Png`), as `neonheat/assets/label.ts` does from the game's title screen.

### build.ts

```ts
export function build(): Uint8Array; // the .dsk bytes
```

The page starts the disc with the command the disc suggests: `RUN"` and its first BASIC
file (or `DISC`). `disks/lib/disc.ts` has what most discs need: `dataDisc()` writes the files
(BASIC listings as ASCII, binaries with their load and run addresses), `assembleFile()`
assembles Z80 code with the project's assembler, `readText()` reads a source.

## Making a game

What writing Neon Heat and Aurora Rescue taught, for a Z80 program (`--asm`) that takes the
machine over. `disks/aurora` is the most complete example to copy from.

### The working loop

1. `npm run new-disk -- <id> --asm`, then open an issue for the disc (see AGENTS.md).
2. Build alone while writing: `npx tsx disks/<id>/build.ts` assembles and writes
   `disks/<id>/build/<id>.dsk`; assembler errors give the file and line.
3. Play it headless: copy `disks/aurora/tools/play.ts`. It boots the disc in a CPC 6128 in
   Node and follows a script of actions (`wait:2 hold:f:0.5 shot:title peek:lives
set:shake:6`), writing screenshots to `build/shots/`. Look at the pictures rather than
   guessing: it is much faster than the browser for checking a change.
4. Play it in the page: `npm run dev`, then the Disks screen. While the dev server runs,
   each save of a file of the disc rebuilds it and the page boots it again; an assembler
   error shows under the screen with its file and line.
5. Measure the speed (below), write the tests (below), then the pull request.

### Pitfalls

| What happens                                            | Why, and what to do                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "Symbol ... is defined twice" for two names that differ | The assembler ignores case: `LASER_TIME` and `laser_time` are the same symbol. Give constants and variables different words.                                                                                                                                                                                                                                       |
| "... out of range" on a `jr` or `djnz`                  | They reach -128 to +127 bytes. Use `jp`, or move the code closer.                                                                                                                                                                                                                                                                                                  |
| The loading picture disappears when the game starts     | `RUN"GAME.BIN` clears the screen. Load the picture into a bank the game does not use (`OUT &7F00,&C4:LOAD"TITLE.SCR",&4000:OUT &7F00,&C0` puts it in bank 4) and copy it to the screen from the game.                                                                                                                                                              |
| The disc takes long to load                             | AMSDOS reads at the real drive's speed: Aurora's 29 K take about 20 seconds. Leave no empty space in the binary: pack the data right after the code, and generate tables at start-up when they are cheap to compute.                                                                                                                                               |
| The machine crashes into BASIC or garbage after a while | Often a register a routine did not keep. A routine called from a loop that walks a table with IX or IY must keep them (`push ix` / `pop ix`). In Aurora a lost IX made a loop write over the palette table, and one of those bytes, sent to the Gate Array, switched the ROMs back on. Test it: call the routine on the Z80 and check IX (`tests/aurora.test.ts`). |
| The game crashes when the firmware is paged out         | With the ROMs off and your own interrupt handler at &0038, nothing of the firmware may be called. Keep code and data below the screen banks you use (Aurora: code and data under &4000, screens at &8000 and &C000) and `assert` it at the end of the source.                                                                                                      |
| A colour change lands on the wrong line                 | The Gate Array interrupts every 52 lines, 300 times a second; the one during the VSYNC (bit 0 of PPI port B, `IN A,(&F5xx)`) starts the frame's count. A change made in the handler applies from that line; wait with a timed loop (64 µs a line) to move it lower.                                                                                                |
| Moving the picture breaks the raster colours            | Moving it vertically (R5, R7) changes the frame's timing. To shake the screen, move the horizontal sync (R2) instead: the lines stay where they are.                                                                                                                                                                                                               |

### Speed

A double-buffered game that flips every 2 frames runs at 25 updates a second only if an
update fits in 40 ms. Measure it headless: step the Z80 for a few seconds of play and count
the time the program spends waiting in its flip routine. Aurora keeps 18 % of each update
free with a full screen. Profile by routine (the label under the program counter) before
optimising: in Aurora 80 dots of hills through the generic dot list cost a fifth of the
time, and a routine of their own won it back.

### Tests

Each game has `tests/<id>.test.ts`:

- the generators (maps, tables, music) give what the game expects;
- boot from the disc, start a game, play with random input for some seconds, then check that
  the code and data are intact and that updates kept their pace;
- a test for each bug found, on the routine itself when it can be called alone.

Keep a test under a minute even under coverage: CI runs them all.

## lib/

Shared by the discs: `manifest.ts` (the layout and `disk.json`), `disc.ts` (building a disc),
`png.ts` (pictures in CPC colours).
