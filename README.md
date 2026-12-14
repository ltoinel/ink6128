<div align="center">

<img src="public/logo.svg" alt="Ink6128 logo" width="120" />

# Ink6128

**An Amstrad CPC 6128 emulator written in TypeScript, running in your browser.**

[![CI](https://github.com/ltoinel/ink6128/actions/workflows/ci.yml/badge.svg)](https://github.com/ltoinel/ink6128/actions/workflows/ci.yml)
[![Deploy](https://github.com/ltoinel/ink6128/actions/workflows/deploy.yml/badge.svg)](https://github.com/ltoinel/ink6128/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Coverage](https://img.shields.io/badge/coverage-%E2%89%A590%25-brightgreen)

[**▶ Try it online**](https://ink6128.com/) · [Features](#features) · [Getting started](#getting-started) · [Discs](#discs) · [Games](#games) · [Roadmap](#roadmap) · [Architecture](docs/ARCHITECTURE.md)

<img src="docs/screenshot.png" alt="Ink6128 running Locomotive BASIC 1.1 in MODE 0" width="760" />

</div>

---

## Why "Ink6128"?

`INK` is the Locomotive BASIC command that paints the CPC's 27-colour palette,
and `6128` is the machine it brings back to life. No plugin, no install, just a browser tab.

## Features

- 🧠 **Z80 CPU**: every documented instruction plus the undocumented ones
  (`IXH`/`IXL`, `SLL`, `DDCB` register copies, X/Y flags). Passes all 67 **ZEXDOC** tests.
- 🖥️ **Video**: 6845 CRTC and Gate Array rendered one character (1 µs) at a time:
  modes 0, 1, 2 (and the undocumented mode 3), 27 colours, border, mode changes at HSYNC.
- 🧩 **128K memory**: the eight 6128 RAM banking configurations, lower/upper ROM paging.
- 💾 **Disc drives A and B**: µPD765 floppy controller with AMSDOS, standard and extended
  `.DSK` images, read, write and format. Copy protections: deleted-data marks, recorded FDC
  errors, weak sectors, full sector ID matching and real rotation timing (sector latency,
  32 µs per byte, index pulses). Modified discs are kept in the browser (IndexedDB) and can
  be downloaded.
- 📼 **Cassette**: `.CDT` / `.TZX` tape images, with the motor driven by the firmware
  (`|TAPE`, `RUN""`).
- 📸 **Save states**: one-key save and restore (`F2` / `F4`), `.SNA` import and export
  (versions 1–3).
- 🕹️ **Joystick**: arrows + `X`/`Z` in joystick mode, or any gamepad (Gamepad API).
- 📱 **Touch screens**: an on-screen CPC keyboard with a joystick face, also in fullscreen.
- 🎮 **Disks screen**: the games that come with Ink6128 (starting with **Neon Heat**, an
  original top-down crime game in Z80) shown as Amstrad 3" discs with their picture on the
  label. One click puts the disc in drive A, restarts the CPC and starts the game.
- 🛠️ **Z80 assembler**: two passes, labels and local labels, every CPC number notation,
  `INCLUDE` / `INCBIN`, `IF` / `REPT` / `ASSERT`. The games are built with it.
- ✍️ **BASIC editor**: write a program in the browser, put it on a disc and run it, or
  download the `.dsk`. Open the BASIC files of drive A (tokenised ones are listed as `LIST`
  shows them), save them back, and keep listings in the browser. Syntax errors are marked
  while you type. `npm run mkdisk` builds discs from the command line.
- 🐞 **Debugger** (tab under the screen): Z80 disassembler, breakpoints, step into / over,
  registers, flags, stack and memory views. A game of the Disks screen written in Z80
  assembly brings its labels: the code shows them, and a breakpoint can be set by name.
- 🔊 **Sound**: AY-3-8912 with three tone channels, noise, all 16 envelope shapes, CPC stereo
  wiring (A left, B centre, C right), played through Web Audio. Machine sounds besides: the
  disc drive's motor hum and head steps, and key clicks (**Drive sounds** turns them off).
- ⌨️ **Keyboard**: layout-independent: AZERTY, QWERTZ or QWERTY all type the character
  printed on the key; fast typing is buffered so no keystroke is lost; `Ctrl+V` types a listing.
- 📺 **Display**: WebGL filters: CRT (curved glass, scanlines, phosphor mask), Sharp
  (crisp pixels at any size) and Smooth (Scale2x). Fullscreen, pause and reset. Without
  WebGL, CRT falls back to a scanline overlay.
- 🎯 **Timing**: Gate Array wait states applied to every memory and I/O access, and I/O
  writes landing on the right character of the screen, for raster effects. The 300 Hz
  interrupt is raised on the character where HSYNC ends, with the 52-line counter
  resynchronised two HSYNCs after VSYNC, acknowledge and `R52` reset as on the real chip.
- 📟 **CRTC types 0 to 4**: HD6845S/UM6845 (0, the default), UM6845R (1), MC6845 (2),
  AMS40489 (3, 6128 Plus ASIC) and AMS40226 (4), chosen with `?crtc=1` in the URL. Emulated
  differences: which registers read back (`R12`/`R13` on 0, 3, 4), the type 1 status
  register at `&BExx`, VSYNC height (`R3` high nibble ignored, 16 lines, on 1 and 2), HSYNC
  width 0 (none on 0 and 1, 16 characters on 2, 3, 4), the `R8` display skew of type 0,
  `R6 = 0` bringing the border at once on type 1, and the display start (`R12`/`R13`)
  reloaded at every line of the first row on type 1.
- 📦 **Installable app (PWA)**: install Ink6128 from the browser; the page, the ROMs and the
  games are kept for offline use.
- 🌍 **Six languages**: English, French, Spanish, German, Italian and Portuguese, each with its
  own page ([ink6128.com/fr/](https://ink6128.com/fr/), `/es/`, `/de/`, `/it/`, `/pt/`) built
  already translated for search engines. The root page follows the browser's language; the
  menu in the top bar switches page (`?lang=fr` works too).
- ❓ **Help page** in the app: getting started, keyboard, joystick, discs, cassettes, BASIC
  editor, states, display and sound, debugger, BASIC cheat sheet, troubleshooting, contact.

## Getting started

Requires **Node.js 22+**.

```bash
git clone https://github.com/ltoinel/ink6128.git
cd ink6128
./start.sh             # installs dependencies, builds the games, opens the emulator
```

`./start.sh --prod` serves the optimised build, `--port 8080` changes the port,
`--no-open` does not open a browser.

URL parameters: `?crtc=0` to `?crtc=4` picks the CRTC type (0 by default), for software
that detects it or only runs on one; `?filter=sharp` (or `crt`, `smooth`) picks the display
filter; `?lang=fr` (or `en`, `es`, `de`, `it`, `pt`) the language; `?disk=neonheat` starts a
game of the Disks screen.

| Command            | What it does                                                |
| ------------------ | ----------------------------------------------------------- |
| `npm run dev`      | Development server with hot reload                          |
| `npm run build`    | Type check and production build into `dist/`                |
| `npm test`         | Unit and integration tests (Vitest)                         |
| `npm run coverage` | Tests with coverage (fails under 90 %, 85 % for branches)   |
| `npm run check`    | Format, lint, types, tests with coverage (CI also builds)   |
| `npm run zexdoc`   | ZEXDOC Z80 instruction exerciser (a few minutes)            |
| `npm run roms`     | Verify the CPC 6128 ROMs (SHA-256)                          |
| `npm run mkdisk`   | Build a `.dsk` from BASIC listings and binaries (see below) |
| `npm run disks`    | Build every disc of `disks/` for the Disks screen           |
| `npm run new-disk` | Create a new disc folder in `disks/` (see below)            |
| `npm run basic`    | Publish the BASIC examples of `basic/` for the editor       |
| `npm run neonheat` | Build Neon Heat into `disks/neonheat/build/neonheat.dsk`    |

### Keyboard

| PC key                     | CPC key                                        |
| -------------------------- | ---------------------------------------------- |
| `Enter`                    | RETURN                                         |
| `Numpad Enter`             | ENTER                                          |
| `Backspace` / `Delete`     | DEL / CLR                                      |
| `Esc`                      | ESC                                            |
| `Alt`                      | COPY                                           |
| `Ctrl`                     | CONTROL                                        |
| `AltGr` / `Option` + a key | The character it composes (`@`, `\|`, `{`...)  |
| Arrows                     | Cursor keys                                    |
| Numpad `0`–`9`, `.`        | f0–f9, f.                                      |
| `F12`                      | Pause / resume                                 |
| `F2` / `F4`                | Save / restore the machine state               |
| `F9` / `F7` / `F8`         | Debugger: break or continue / step / step over |
| Arrows, `X`, `Z`           | Joystick (in joystick mode)                    |

Sound starts on the first click or key press (browsers block audio before that).

## Discs

- **Drag and drop** a `.dsk` file anywhere on the page to insert it into drive A (onto
  drive B's panel or tab for drive B). `.sna` snapshots and `.cdt` / `.tzx` tapes can be
  dropped too.
- **Games on several discs**: drop or choose all their `.dsk` files at once. They make a set
  in the order of their names (Disk 1, Disk 2, Side A, Side B); the drive panel lists them,
  and **Next disc** (or F3 for drive A) swaps to the next one when the game asks for it.
  Each disc keeps what the CPC wrote to it, and the whole set is restored on the next visit.
- **Disks screen**: a click on one of the bundled games starts it by itself (see [Games](#games)).
- Any other disc waits for you: the drive panel suggests the command that starts it
  (`RUN"DISC`, `|CPM`…) and its **Run** button types it. `CAT` lists the files.
- Writes (`SAVE`, formatting) are kept in your browser and restored on the next visit;
  **Save** downloads the modified `.dsk`. Drive B works the same way (`|B` in BASIC).
- **Your own programs**: the **BASIC editor** screen puts a listing on a disc and runs it,
  opens and saves the `.BAS` files of drive A, and keeps listings in your browser.
  From the command line:

  ```bash
  npm run mkdisk -- -o game.dsk game.bas loader.bin@4000,4010
  ```

  `.bas` / `.txt` files are stored as ASCII BASIC (lines without numbers are numbered
  10, 20…); other files as binaries loaded at the given address (and executed at the
  second one). `--add` adds files to an existing disc, `--system` makes a system-format disc.

## Games

The **Disks** screen (next to **Emulator** at the top) shows the games that come with
Ink6128 as Amstrad 3" discs, the game's picture on the label. A click puts the disc in
drive A, restarts the CPC, switches to the emulator and types the command that starts it.
Each disc is also a link that can be shared: `https://ink6128.com/?disk=neonheat` opens the
emulator with the game already starting (**Copy link** under the disc copies it).

- **Neon Heat** (`disks/neonheat`): Palmera Bay after dark. Steal cars, lose the police,
  five missions and a synthwave soundtrack. Top-down, mode 0, written in Z80 assembly.
  Inspired by Grand Theft Auto VI and its neon-lit, sun-soaked city, brought back to 1986
  as an original game: its own city, characters, graphics and music. Not affiliated with
  Rockstar Games.
  Arrows to move, `Space` to get in or out of a car; a joystick works too.
- **Aurora Rescue** (`disks/aurora`): raiders come down from the northern lights to carry
  the colonists away. A side-scrolling shooter in mode 0, written in Z80 assembly, with a
  scanner of the whole planet, smart bombs and hyperspace. An original game in the spirit
  of the 1980s defender shooters. Arrows to fly, `Space` to fire, `B` for a smart bomb,
  `H` for hyperspace.

### Adding a game

Each disc has its own folder, `disks/<id>/`, laid out the same way: `disk.json` (title,
tagline, label colour), `label.png` (the picture on the label), `build.ts` (exports
`build()`, the `.dsk` bytes), `README.md` and its sources in `src/`. One command creates
a folder that already builds and runs:

```sh
npm run new-disk -- mygame --title "My Game"          # a BASIC program
npm run new-disk -- mygame --title "My Game" --asm    # Z80 assembly and its BASIC loader
```

Replace `label.png` with your picture, write the program in `src/`, then `npm run dev`:
the disc is on the Disks screen. [disks/README.md](disks/README.md) describes the layout.

`npm run disks` builds every disc into `public/disks/` with an `index.json`. It runs by
itself before `npm run dev` and `npm run build`, so the deployed page carries the discs too;
`public/disks/` is not committed. The page starts a disc with the command it suggests
(`RUN"NAME` for the first BASIC program), so a disc that starts with `RUN"` needs nothing more.

`npm run play -- <id> wait:20 hold:space:0.2 shot:start` plays a disc headless: it builds and
boots it as the page does, follows the actions and writes the screenshots to
`disks/<id>/build/shots/` (`disks/README.md` lists the actions and `--profile`).

While `npm run dev` runs, saving a file of `disks/<id>/` (but `build/`) rebuilds that disc,
and the page boots it again if it is the disc running; a change in `disks/lib/` rebuilds
them all. A build error, such as an assembler error with its file and line, shows under
the screen and the machine carries on.

Neon Heat also has `npm run neonheat` (builds `disks/neonheat/build/neonheat.dsk`) and
`npm run neonheat:play` (`npm run play -- neonheat`, with an autopilot, `auto:`, that
completes the missions with the keys only).

## BASIC examples

The top-level `basic/` folder holds short Locomotive BASIC programs to learn from, from
text and colours to small games, each under 100 lines and commented. The BASIC editor lists
them under **Examples**: open one, read it, change it and press **Start**.
`npm run basic` copies them into `public/basic/` with an `index.json` (it runs by itself
before `npm run dev` and `npm run build`), and `tests/basic-examples.test.ts` runs every one
on the emulated CPC. [basic/README.md](basic/README.md) lists them and says how to add one.

## Roadmap

**Done:** Z80 · CRTC · Gate Array · 128K banking · keyboard · AY sound · µPD765 + AMSDOS ·
`.DSK` read/write/format · drives A and B · disc persistence · cassettes · `.SNA` snapshots ·
joystick and gamepads · WebGL filters · wait states · disc protection timing · debugger ·
BASIC editor and `mkdisk` · Z80 assembler · Disks screen with a first original game ·
installable PWA that works offline · CRTC types 0 to 4 · Gate Array interrupt and
mode-change timing.

Not emulated yet: CRTC interlace (`R8` bits 1-0) and the finer per-type timings of
`R4`/`R5`/`R7`/`R9` writes within a line, which only a few demos depend on.

Still missing, roughly by priority:

- [ ] 🛡️ **Disc protections**: FDC overrun, gap and sync data (needs a richer image format)
- [ ] 📱 **Touch devices**: on-screen keyboard and joystick
- [ ] 🖥️ **Other models**: CPC 464 / 664, 6128 Plus (ASIC: sprites, DMA sound, 4096 colours)

## ROMs and legal notice

The CPC 6128 firmware (OS, BASIC 1.1) and AMSDOS ROMs are **© Amstrad / Locomotive Software**.
Amstrad has allowed them to be distributed for use with emulators, provided the copyright
notices are kept. They are included in `public/roms/` with that notice, and are **not**
covered by this project's licence. `npm run roms` checks their SHA-256.

Do not commit commercial disc images: keep them out of the repository, and open or drop them
on the page.

The ZEXDOC Z80 exerciser used by `npm run zexdoc` is © Frank D. Cringle, under the GPL
(version 2 or later); it is in `tests/fixtures/` with its source and licence.

Ink6128 is an independent project, not affiliated with or endorsed by Amstrad.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [architecture notes](docs/ARCHITECTURE.md).

## License

Ink6128 is free software, released under the [MIT License](LICENSE).
