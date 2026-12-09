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

## lib/

Shared by the discs: `manifest.ts` (the layout and `disk.json`), `disc.ts` (building a disc),
`png.ts` (pictures in CPC colours).
