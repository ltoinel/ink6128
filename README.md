<div align="center">

<img src="public/logo.svg" alt="Ink6128 logo" width="120" />

# Ink6128

**An Amstrad CPC 6128 emulator written in TypeScript, running in your browser.**

[![CI](https://github.com/ltoinel/ink6128/actions/workflows/ci.yml/badge.svg)](https://github.com/ltoinel/ink6128/actions/workflows/ci.yml)
[![Deploy](https://github.com/ltoinel/ink6128/actions/workflows/deploy.yml/badge.svg)](https://github.com/ltoinel/ink6128/actions/workflows/deploy.yml)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646cff?logo=vite&logoColor=white)

[**▶ Try it online**](https://ltoinel.github.io/ink6128/) · [Features](#features) · [Getting started](#getting-started) · [Architecture](#architecture) · [Roadmap](#roadmap)

<img src="docs/screenshot.png" alt="Ink6128 running Locomotive BASIC 1.1 in MODE 0" width="760" />

</div>

---

## Why "Ink6128"?

`INK` is the Locomotive BASIC command that paints the CPC's famous 27-colour palette,
and `6128` is the machine it brings back to life — no plugins, no install, just a tab.

## Features

- 🧠 **Full Z80 core**: every documented opcode plus the undocumented ones
  (`IXH`/`IXL`, `SLL`, `DDCB` register copies, X/Y flags), checked against **ZEXDOC**
- 🖥️ **Accurate video pipeline**: 6845 CRTC + Gate Array rendered one character (1 µs) at a time,
  with modes 0, 1 and 2, the 27 hardware colours, border, and mid-frame mode changes at HSYNC
- 🧩 **128K memory**: all eight 6128 RAM banking configurations, lower/upper ROM paging
- ⏱️ **Real CPC timing**: 4 MHz CPU with instructions aligned on the 1 µs bus cycle,
  Gate Array interrupts every 52 lines synchronised with VSYNC
- ⌨️ **Layout-independent keyboard**: type on AZERTY, QWERTZ or QWERTY and get the character
  printed on your key; fast typing is buffered so no keystroke is lost
- 📋 **Paste to type**: `Ctrl+V` types a whole BASIC listing for you
- 📺 **CRT look**: optional scanlines and vignette, fullscreen mode, pause/reset
- ✅ **Tested**: unit tests for the CPU, integration tests that boot the real firmware,
  type BASIC and read the result back from video memory

## Getting started

Requires **Node.js 20+**.

```bash
git clone https://github.com/ltoinel/ink6128.git
cd ink6128
npm install
npm run dev        # downloads the ROMs on first run, then opens http://localhost:5173
```

| Command             | What it does                                         |
| ------------------- | ---------------------------------------------------- |
| `npm run dev`       | Development server with hot reload                   |
| `npm run build`     | Type check and production build into `dist/`         |
| `npm test`          | Unit and integration tests (Vitest)                  |
| `npm run roms`      | Download and verify (SHA-1) the CPC 6128 ROMs        |
| `npm run zexdoc`    | Run the ZEXDOC Z80 exerciser (needs `tests/fixtures/zexdoc.com`) |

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

## Architecture

```
src/
├── z80/z80.ts          Z80 CPU: decoder, ALU, prefixes (CB/ED/DD/FD), interrupts
├── cpc/
│   ├── cpc.ts          The machine: memory map, Gate Array, PPI 8255, PSG registers,
│   │                   I/O decoding, video rendering and the main timing loop
│   ├── crtc.ts         6845 CRTC: counters, HSYNC/VSYNC, display enable, MA/RA
│   ├── keyboard.ts     10×8 keyboard matrix and character → key mapping
│   ├── palette.ts      The 32 Gate Array colour codes
│   └── screen-text.ts  Reads text back from video RAM (used by tests)
├── input.ts            Browser keyboard → CPC matrix, paste-to-type
└── main.ts             UI: canvas, controls, requestAnimationFrame loop
```

The emulator core has no DOM dependency: it runs as-is in Node.js, which is how the
integration tests boot the real firmware headlessly (`scripts/boot.ts` dumps a screenshot).

**Timing model.** Each Z80 instruction is rounded up to a multiple of 4 T-states, as on the
real machine where the Gate Array stretches memory accesses. For every microsecond, the
Gate Array renders one CRTC character (two bytes of video RAM) and the CRTC advances.

## Roadmap

- [ ] 🔊 AY-3-8912 sound through Web Audio
- [ ] 💾 µPD765 floppy controller, AMSDOS and `.DSK` images (drag & drop)
- [ ] 📼 Cassette loading (`.CDT`)
- [ ] 🕹️ Joystick via keyboard and Gamepad API
- [ ] 💾 Snapshots (`.SNA`) and save states
- [ ] 🎯 CRTC type selection and cycle-exact edge cases for demos

## ROMs and legal notice

The CPC 6128 firmware (OS, BASIC 1.1) and AMSDOS ROMs are **© Amstrad / Locomotive Software**.
Amstrad has allowed them to be distributed for use with emulators, provided the copyright
notices are kept. They are **not** part of this repository and are **not** covered by its
licence: `npm run roms` downloads them and checks their SHA-1.

Ink6128 is an independent project, not affiliated with or endorsed by Amstrad.

## License

Ink6128 is free software, released under the [GNU General Public License v3.0 or later](LICENSE).
