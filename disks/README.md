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
├── tools/        Scripts for the author (previews), player.ts      when needed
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
file (or `DISC`). A disc with assembled code also exports `buildWithSymbols()`, which
returns the same disc with the assembler's `symbols` and `labels` (the `--asm` template
does): the headless player and the tests then name the program's variables and routines,
and `npm run disks` writes its labels next to the disc (`<id>.sym.json`) for the page's
debugger, which shows them in the code and takes a breakpoint by name.

```ts
export function buildWithSymbols(): DiskWithSymbols; // { disk, symbols, labels }
```

`disks/lib/disc.ts` has what most discs need: `dataDisc()` writes the files
(BASIC listings as ASCII, binaries with their load and run addresses), `assembleFile()`
assembles Z80 code with the project's assembler, `readText()` reads a source.

## Making a game

What writing Neon Heat and Aurora Rescue taught, for a Z80 program (`--asm`) that takes the
machine over. `disks/aurora` is the most complete example to copy from.

### The working loop

1. `npm run new-disk -- <id> --asm`, then open an issue for the disc (see AGENTS.md).
2. Build alone while writing: `npx tsx disks/<id>/build.ts` assembles and writes
   `disks/<id>/build/<id>.dsk`; assembler errors give the file and line.
3. Play it headless with `npm run play -- <id> actions...` (below). Look at the pictures
   rather than guessing: it is much faster than the browser for checking a change.
4. Play it in the page: `npm run dev`, then the Disks screen. While the dev server runs,
   each save of a file of the disc rebuilds it and the page boots it again; an assembler
   error shows under the screen with its file and line.
5. Measure the speed (below), write the tests (below), then the pull request.

### The headless player

```sh
npm run play -- <id> [--profile ROUTINE] [--top N] [--out DIR] action...
npm run play -- aurora wait:25 hold:f:0.3 wait:2 shot:game peek:lives set:shake:6
```

It builds the disc with its `build.ts`, boots a CPC 6128 in Node with the command the disc
suggests (as the Disks screen does), runs the actions in turn and writes the screenshots to
`disks/<id>/build/shots/`. A mistake in the script stops it before anything runs.

| Action                      | What it does                                          |
| --------------------------- | ----------------------------------------------------- |
| `wait:SECONDS`              | Lets the machine run                                  |
| `hold:KEYS:SECONDS`         | Holds keys down, lets them go, then runs 0.1 s        |
| `press:KEYS` `release:KEYS` | The keys stay down between the two                    |
| `shot:NAME`                 | The screen as `NAME.png`                              |
| `peek:WHERE[:COUNT]`        | Prints bytes of RAM                                   |
| `set:WHERE:VALUE`           | Writes a byte of RAM (`VALUE` in decimal or `&hex`)   |
| `profile`                   | Starts the profile again from here (with `--profile`) |

`KEYS` are joined with `+`: `u d l r f` are the cursor keys and the space bar (`rf` is right
and fire), and any CPC key goes by its name (`space`, `return`, `esc`, `shift`, `up`, `fire1`)
or its letter or digit. `WHERE` is a label of the program, `&hex`, or `label+offset`.

A game's own keys and actions go in `tools/player.ts`, which exports `keys` (names for
`KEYS`) and `actions` (functions of the player and the words after the action's name). Neon
Heat's adds `auto:SECONDS[:MISSION]` (an autopilot), `seek:SECONDS` and `tp:SX:SY:X:Y`.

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
update fits in 40 ms. Measure it headless: `--profile` steps the Z80 through the run and
prints the share of time spent in a routine, the one that waits for the flip, and the
routines that take the most time (each address counts for the global label before it).
`profile` in the script leaves the loading out:

```sh
npm run play -- aurora --profile flip wait:25 hold:f:0.3 wait:2 profile hold:rf:5
```

Aurora keeps 18 % of each update free with a full screen. Profile before optimising: in
Aurora 80 dots of hills through the generic dot list cost a fifth of the time, and a
routine of their own won it back.

### Tests

Each game has `tests/<id>.test.ts`:

- the generators (maps, tables, music) give what the game expects;
- boot from the disc, start a game, play with random input for some seconds, then check that
  the code and data are intact and that updates kept their pace. `bootDisc('<id>')` of
  `tests/helpers/boot-disc.ts` boots it as the page does and returns the machine, the
  symbols and the input (`hold`, `press`, `run`, `until`), as `tests/aurora.test.ts` uses it;
- a test for each bug found, on the routine itself when it can be called alone.

Keep a test under a minute even under coverage: CI runs them all.

## lib/

Shared by the discs: `manifest.ts` (the layout and `disk.json`), `disc.ts` (building a disc),
`png.ts` (pictures in CPC colours), `player.ts` (the headless player and its profiler) and
`load.ts` (builds a disc by its id, for the player and the tests).
