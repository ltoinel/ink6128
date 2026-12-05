<div align="center">

<img src="public/logo.svg" alt="Ink6128 logo" width="120" />

# Ink6128

**An Amstrad CPC 6128 emulator written in TypeScript, running in your browser.**

[![CI](https://github.com/ltoinel/ink6128/actions/workflows/ci.yml/badge.svg)](https://github.com/ltoinel/ink6128/actions/workflows/ci.yml)
[![Deploy](https://github.com/ltoinel/ink6128/actions/workflows/deploy.yml/badge.svg)](https://github.com/ltoinel/ink6128/actions/workflows/deploy.yml)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Coverage](https://img.shields.io/badge/coverage-%E2%89%A590%25-brightgreen)

[**▶ Try it online**](https://ltoinel.github.io/ink6128/) · [Features](#features) · [Getting started](#getting-started) · [Discs](#discs) · [Roadmap](#roadmap) · [Architecture](docs/ARCHITECTURE.md)

<img src="docs/screenshot.png" alt="Ink6128 running Locomotive BASIC 1.1 in MODE 0" width="760" />

</div>

---

## Why "Ink6128"?

`INK` is the Locomotive BASIC command that paints the CPC's 27-colour palette,
and `6128` is the machine it brings back to life — no plugin, no install, just a tab.

## Features

- 🧠 **Z80 CPU**: every documented instruction plus the undocumented ones
  (`IXH`/`IXL`, `SLL`, `DDCB` register copies, X/Y flags). Passes all 67 **ZEXDOC** tests.
- 🖥️ **Video**: 6845 CRTC and Gate Array rendered one character (1 µs) at a time —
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
- 🎮 **Games**: the games of `games/` (starting with **Neon Heat**, an original top-down
  crime game in Z80) wait as 3" discs in the **Games** tab — one click loads and starts them.
- ✍️ **BASIC editor**: write a program in the browser, put it on a disc and run it — or
  download the `.dsk`. `npm run mkdisk` does the same from the command line.
- 🐞 **Debugger**: Z80 disassembler, breakpoints, step into / over, registers, flags,
  stack and memory views.
- 🔊 **Sound**: AY-3-8912 — three tone channels, noise, all 16 envelope shapes, CPC stereo
  wiring (A left, B centre, C right) — played through Web Audio.
- ⌨️ **Keyboard**: layout-independent — AZERTY, QWERTZ or QWERTY all type the character
  printed on the key; fast typing is buffered so no keystroke is lost; `Ctrl+V` types a listing.
- 📺 **Display**: WebGL filters — CRT (curved glass, scanlines, phosphor mask), Sharp
  (crisp pixels at any size) and Smooth (Scale2x) — fullscreen, pause and reset.
- 🎯 **Timing**: Gate Array wait states applied to every memory and I/O access, and I/O
  writes landing on the right character of the screen, for raster effects.
- ❓ **Help page** in the app: keyboard, joystick, discs, cassettes, states, debugger, BASIC.

## Getting started

Requires **Node.js 20+**.

```bash
git clone https://github.com/ltoinel/ink6128.git
cd ink6128
./start.sh             # installs dependencies, downloads the ROMs, opens the emulator
```

`./start.sh --prod` serves the optimised build, `--port 8080` changes the port,
`--no-open` does not open a browser.

| Command            | What it does                                                 |
| ------------------ | ------------------------------------------------------------ |
| `npm run dev`      | Development server with hot reload                           |
| `npm run build`    | Type check and production build into `dist/`                 |
| `npm test`         | Unit and integration tests (Vitest)                          |
| `npm run coverage` | Tests with a coverage report (fails under 90 %)              |
| `npm run check`    | Everything CI runs: format, lint, types, tests with coverage |
| `npm run zexdoc`   | ZEXDOC Z80 instruction exerciser (a few minutes)             |
| `npm run roms`     | Download and verify (SHA-256) the CPC 6128 ROMs              |
| `npm run mkdisk`   | Build a `.dsk` from BASIC listings and binaries (see below)  |

### Keyboard

| PC key                 | CPC key                                        |
| ---------------------- | ---------------------------------------------- |
| `Enter`                | RETURN                                         |
| `Numpad Enter`         | ENTER                                          |
| `Backspace` / `Delete` | DEL / CLR                                      |
| `Esc`                  | ESC                                            |
| `Alt`                  | COPY                                           |
| `Ctrl`                 | CONTROL                                        |
| Arrows                 | Cursor keys                                    |
| Numpad `0`–`9`, `.`    | f0–f9, f.                                      |
| `F12`                  | Pause / resume                                 |
| `F2` / `F4`            | Save / restore the machine state               |
| `F9` / `F7` / `F8`     | Debugger: break or continue / step / step over |
| Arrows, `X`, `Z`       | Joystick (in joystick mode)                    |

Sound starts on the first click or key press (browsers block audio before that).

## Discs

- **Drag and drop** a `.dsk` file onto the screen to insert it into drive A.
- **Local folder**: when running locally, the first image of the `disk/` directory is
  inserted at start-up. Images in `disk/` are ignored by git and never published.
- Nothing is started automatically, except the discs of the **Games** tab. The drive panel suggests the command that starts the
  disc (`RUN"DISC`, `|CPM`…) and its **Run** button types it for you. `CAT` lists the files.
- Writes (`SAVE`, formatting) are kept in your browser and restored on the next visit;
  **Save** downloads the modified `.dsk`. Drive B works the same way (`|B` in BASIC).
- **Your own programs**: the **BASIC editor** screen puts a listing on a disc and runs it.
  From the command line:

  ```bash
  npm run mkdisk -- -o game.dsk game.bas loader.bin@4000,4010
  ```

  `.bas` / `.txt` files are stored as ASCII BASIC (lines without numbers are numbered
  10, 20…); other files as binaries loaded at the given address (and executed at the
  second one). `--add` adds files to an existing disc, `--system` makes a system-format disc.

## Games

Each game has its own folder, `games/<id>/`, with its sources and a `game.ts` that exports
its title, a tagline, its disc and the picture for the disc label (see `games/types.ts`).
`npm run games` builds them all into `public/games/` (with an `index.json`), and runs by
itself before `npm run dev` and `npm run build`, so the deployed page carries them too.
The **Games** tab shows each one as a 3" disc: a click puts it in drive A, restarts the CPC
and types the command that starts it.

- **Neon Heat** (`games/neonheat`): Palmera Bay after dark — steal cars, lose the police,
  five missions, a synthwave soundtrack. Written in Z80 assembly with the project's own
  assembler (`src/z80/asm.ts`); `npm run neonheat` builds `disk/neonheat.dsk`, and
  `npm run neonheat:play` plays it headless (screenshots, autopilot).

## Roadmap

**Done:** Z80 · CRTC · Gate Array · 128K banking · keyboard · AY sound · µPD765 + AMSDOS ·
`.DSK` read/write/format · drives A and B · disc persistence · cassettes · `.SNA` snapshots ·
joystick and gamepads · WebGL filters · wait states · disc protection timing · debugger ·
BASIC editor and `mkdisk`.

Still missing, roughly by priority:

- [ ] 🎯 **Accuracy**: CRTC types 0–4 and their differences, Gate Array interrupt and
      mode-change timing to the cycle — needed by the most demanding demos
- [ ] 🛡️ **Disc protections**: FDC overrun, gap and sync data (needs a richer image format)
- [ ] 📱 **Touch devices**: on-screen keyboard and joystick
- [ ] 🖥️ **Other models**: CPC 464 / 664, 6128 Plus (ASIC: sprites, DMA sound, 4096 colours)
- [ ] 📦 **Offline**: installable PWA

## ROMs and legal notice

The CPC 6128 firmware (OS, BASIC 1.1) and AMSDOS ROMs are **© Amstrad / Locomotive Software**.
Amstrad has allowed them to be distributed for use with emulators, provided the copyright
notices are kept. They are **not** part of this repository and **not** covered by its
licence: `npm run roms` downloads them from a pinned commit and checks their SHA-256.

Do not commit commercial disc images: use the git-ignored `disk/` directory or drag and drop.

Ink6128 is an independent project, not affiliated with or endorsed by Amstrad.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [architecture notes](docs/ARCHITECTURE.md).

## License

Ink6128 is free software, released under the [GNU General Public License v3.0 or later](LICENSE).
