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
- 💾 **Disc drive**: µPD765 floppy controller with AMSDOS, standard and extended `.DSK`
  images, read and write, deleted-data marks and recorded FDC errors (enough for many
  copy-protected originals). Drop a `.dsk` on the screen to insert it.
- 🔊 **Sound**: AY-3-8912 — three tone channels, noise, all 16 envelope shapes, CPC stereo
  wiring (A left, B centre, C right) — played through Web Audio.
- ⌨️ **Keyboard**: layout-independent — AZERTY, QWERTZ or QWERTY all type the character
  printed on the key; fast typing is buffered so no keystroke is lost; `Ctrl+V` types a listing.
- 📺 **Display**: optional CRT scanlines, fullscreen, pause and reset.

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

### Keyboard

| PC key                 | CPC key        |
| ---------------------- | -------------- |
| `Enter`                | RETURN         |
| `Numpad Enter`         | ENTER          |
| `Backspace` / `Delete` | DEL / CLR      |
| `Esc`                  | ESC            |
| `Alt`                  | COPY           |
| `Ctrl`                 | CONTROL        |
| Arrows                 | Cursor keys    |
| Numpad `0`–`9`, `.`    | f0–f9, f.      |
| `F12`                  | Pause / resume |

Sound starts on the first click or key press (browsers block audio before that).

## Discs

- **Drag and drop** a `.dsk` file onto the screen to insert it into drive A.
- **Local folder**: when running locally, the first image of the `disk/` directory is
  inserted at start-up. Images in `disk/` are ignored by git and never published.
- Nothing is started automatically. The drive panel suggests the command that starts the
  disc (`RUN"DISC`, `|CPM`…) and its **Run** button types it for you. `CAT` lists the files.
- Writes (`SAVE`) go to the in-memory copy of the disc and are lost on reload.

## Roadmap

**Done:** Z80 · CRTC · Gate Array · 128K banking · keyboard · AY sound · µPD765 + AMSDOS · `.DSK` read/write · drag and drop.

Still missing, roughly by priority:

- [ ] 💾 **Save discs**: download the modified `.dsk`, persist it in the browser (IndexedDB)
- [ ] 📸 **Snapshots**: load and save `.SNA` files, instant save states
- [ ] 🕹️ **Joystick**: keyboard mapping and the Gamepad API
- [ ] 📼 **Cassette**: `.CDT` / `.TZX` tape images (the 464's medium, still common for games)
- [ ] 🎨 **Video filters**: WebGL shaders — CRT (curvature, mask, bloom) and pixel-art upscalers (xBR, Scale2x)
- [ ] 🎯 **Accuracy**: per-memory-access wait states, CRTC types 0–4, cycle-exact Gate Array — needed by demos
- [ ] 🛡️ **Disc protections**: weak/random sectors, sector timing, index pulse
- [ ] 💽 **Drive B** and disc formatting
- [ ] 🐞 **Debugger**: disassembler, breakpoints, memory and register views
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
