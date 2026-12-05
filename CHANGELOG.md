# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Drive B and Format Track; modified discs are kept in IndexedDB and can be downloaded.
- BASIC editor screen: write a listing, put it on a disc, run it or download it;
  `npm run mkdisk` builds discs from BASIC listings and binaries (AMSDOS file system writer).
- Cassettes: `.CDT` / `.TZX` player, tape motor driven by the firmware.
- Save states (`F2` / `F4`) and `.SNA` snapshot import/export (versions 1–3).
- Joystick: keyboard mapping and the Gamepad API.
- WebGL display filters: CRT, Sharp (sharp bilinear) and Smooth (Scale2x).
- Debugger: Z80 disassembler, breakpoints, step into / over, registers, stack, memory.
- Gate Array wait states per memory and I/O access; I/O writes reach the screen at the
  right character.
- Disc protections: weak sectors, write protection, rotation timing (sector latency,
  32 µs per byte, index pulses), sectors matched by C/H/R/N with wrong-cylinder status.
- Help page, views (Emulator / BASIC editor / Help), icons in the toolbar and panels.
- µPD765 floppy disc controller and AMSDOS: standard and extended `.DSK` images, read and
  write, deleted-data marks and recorded FDC errors.
- Disc drive panel: drag and drop a `.dsk`, suggested start command with a **Run** button,
  eject. The first image of the local `disk/` directory is inserted at start-up.
- AY-3-8912 sound (tone, noise, envelopes, CPC stereo) through Web Audio, with a mute button.
- `start.sh` to run the emulator locally in one command.
- ESLint (strict type-checked rules), Prettier, Husky pre-commit hook, coverage threshold.
- 300+ tests: every chip unit tested, firmware end-to-end tests including AMSDOS.
- Architecture notes, contributing guide, this changelog.

### Changed

- The machine is split into one module per chip (`memory`, `gate-array`, `ppi`, `psg`,
  `video`); the Z80 decoder is split into small, documented methods.
- ROM and ZEXDOC downloads are pinned to a commit and verified by SHA-256; GitHub Actions
  are pinned by commit SHA.

### Fixed

- Keys typed in a text field of the page (BASIC editor, debugger) were also sent to the CPC.
- `Cpc.reset()` now also resets the beam position and the pending cycle count.

## [0.1.0] — 2026-12-04

### Added

- First release: Z80, CRTC, Gate Array, 128K banking, keyboard; boots to BASIC 1.1.
