# Architecture

Ink6128 is split into an **emulation core** with no browser dependency (it runs as-is in
Node.js, which is how the tests boot the real firmware) and a thin **browser shell**.

```
src/
├── z80/
│   ├── z80.ts            Z80 CPU
│   ├── disasm.ts         Z80 disassembler
│   └── asm.ts            Z80 assembler (two passes), used to build the discs
├── cpc/
│   ├── cpc.ts            The machine: wires the chips together, I/O decoding, main loop
│   ├── clock.ts          The 4 MHz clock, T-states per microsecond, firmware boot time
│   ├── memory.ts         128K RAM banking, lower/upper ROM paging
│   ├── gate-array.ts     Palette, screen mode, ROM paging, 300 Hz interrupt
│   ├── crtc.ts           6845 CRT controller (types 0-4): counters, syncs, video address
│   ├── video.ts          Pixel decoding and the monitor's electron beam
│   ├── ppi.ts            8255 PPI: glue between the CPU, the PSG and the keyboard
│   ├── psg.ts            AY-3-8912 sound generator and keyboard port
│   ├── keyboard.ts       Keyboard matrix and character → key mapping
│   ├── palette.ts        The 32 Gate Array colour codes
│   ├── wait-states.ts    Gate Array wait states: CPC length of each instruction
│   ├── snapshot.ts       .SNA snapshots (read v1–3, write v3)
│   ├── debugger.ts       Registers, disassembly, memory, step over for the debugger
│   └── symbols.ts        A disc's labels for the debugger: address to name and back
├── disk/
│   ├── dsk.ts            .DSK parser (weak sectors), AMSDOS directory, start command
│   ├── dsk-writer.ts     Extended .DSK writer, blank formatted discs
│   ├── amsdos.ts         AMSDOS file system: write, read, delete files, BASIC sources
│   └── fdc.ts            µPD765 floppy disc controller
├── basic/
│   ├── detokenize.ts     Tokenised Locomotive BASIC 1.1 → the listing LIST shows
│   ├── syntax.ts         Syntax check of a listing, as the BASIC 1.1 ROM reads it
│   └── listing.ts        A BASIC file of the disc (tokens or ASCII) as text
├── tape/
│   ├── tzx.ts            .CDT / .TZX parser → pulse durations (16 million at most)
│   └── tape.ts           Tape deck: plays the pulses while the motor runs
├── input.ts              Browser keyboard events → CPC matrix, and which keys stay
│                         with the page (DOM-free, unit tested)
├── joystick.ts           Joystick keys and gamepad → CPC joystick
├── audio.ts              Web Audio output (AudioWorklet), machine sounds, browser only
├── audio-worklet.ts      The worklet that plays the PSG's samples (audio thread)
├── i18n/                 i18n.ts (language choice, t()), en.ts (the code's English),
│                         fr / es / de / it / pt translations, page-meta.ts (each
│                         language page's address, title and meta tags)
├── ui/                   The page around the machine:
│   ├── file-kind.ts      Routes an opened or dropped file: disc, snapshot, tape   ┐ DOM-free,
│   ├── fetch.ts          Files next to the page (fetchOk), error messages         │
│   ├── game-list.ts      disks/index.json (validated), shared links, game start   │ unit tested
│   ├── saved-disc.ts     A drive's discs from the last visit; damaged ones gone   │ and counted
│   ├── disc-set.ts       A drive's set of discs (multi-disc games), their order   │
│   ├── shortcuts.ts      The page's F keys: one table, one listener               │ in coverage
│   ├── disc-replace.ts   Asks before a drive's written discs are replaced         │
│   ├── debounce.ts       Batches disc saves, flushed when the page goes           │
│   ├── serial.ts         Runs a drive's saves one after the other                 │
│   ├── idb-store.ts      The IndexedDB store, one connection kept open            │
│   ├── safe-storage.ts   localStorage that never throws: memory when blocked      │
│   ├── machine-sounds.ts Drive and key sounds: setting, step timing, waveforms    │
│   ├── audio-queue.ts    The worklet's sound queue, pre-roll, rate steering       │
│   ├── basic-files.ts    The editor's files of drive A and its saved state        │
│   ├── basic-examples.ts The BASIC examples next to the page (basic/), loaded     │
│   ├── editor-status.ts  The editor's cursor place, row count and open tab        │
│   ├── saved-listings.ts BASIC listings kept in the browser                       │
│   ├── syntax-check.ts   The editor's syntax marks, problem list and summary      │
│   ├── toolbar-labels.ts Names and tooltips of the icon-only toolbar buttons      │
│   ├── fullscreen.ts     Fullscreen way (browser, or the page) and landscape      │
│   ├── touch-keys.ts     Keys held by fingers: minimum hold, SHIFT/CTRL latched   │
│   ├── touch-layout.ts   The touch keyboard's keys and its joystick face          │
│   ├── tab-keys.ts       The keys of every tab bar (arrows, Home, End)            │
│   ├── views.ts          The screen the URL hash shows, focus on a screen change  │
│   ├── frame-loop.ts     The animation loop, stopped and reported on an error     │
│   ├── speed-meter.ts    The emulation speed the status bar shows, per second     │
│   ├── boot-command.ts   The command typed once BASIC is ready (RUN"GAME)         │
│   ├── disc-reload.ts    npm run dev: whether a rebuilt disc boots again          ┘
│   ├── renderer.ts       WebGL filters, 2D canvas fallback, context loss restored ┐
│   ├── toolbar.ts        Pause, reset, full screen, sound, joystick, filter       │
│   ├── touch-keyboard.ts The on-screen keyboard under the monitor                 │
│   ├── status-bar.ts     Running light, short messages, speed readout             │
│   ├── drives.ts         Drive A and B panels; tape-panel.ts the cassette deck    │ browser only,
│   ├── snapshots.ts      Quick state, .SNA files; storage.ts (IndexedDB)          │ left out of
│   ├── debugger-panel.ts Registers, code, stack, memory, breakpoints              │ the coverage
│   ├── basic-editor.ts   BASIC editor panel; games.ts the Disks screen            │ figures
│   ├── tabs.ts           Panel tabs; icons.ts button icons; translate-page.ts     │
│   └── dom.ts            Shared element lookups, action buttons, file inputs      ┘
└── main.ts               Wires the machine and the panels to the page (browser only)
disks/                    One folder per disc, one layout (disks/README.md)
├── lib/                  manifest.ts (the layout, disk.json), disc.ts (writing a disc,
│                         assembling), png.ts (pictures in CPC colours), player.ts (the
│                         headless player and profiler), load.ts (a disc by its id);
│                         the game engine: asm/ (Z80: hardware and interrupt, input,
│                         two screens with XOR sprites, text, music) and its generators
│                         (palette, sprites, font, tables, input, music)
├── aurora/               Aurora Rescue: a shooter built on the engine (Z80)
├── bloblins/             Bloblins: a puzzle game of walking blobs, ten levels (Z80),
│                         with its level and sprite generators in tools/
└── neonheat/             Neon Heat: Z80 sources, asset generators, build and autopilot
scripts/
├── build-disks.ts        Checks and builds every disc into public/disks/ for the Disks screen
├── new-disk.ts           Creates a disc folder with the standard layout (npm run new-disk)
├── check-assets.mjs      Checks the SHA-256 of the committed ROMs and ZEXDOC
├── roms.ts               Reads the ROMs into a CPC 6128, boots it to Ready (scripts, tests)
├── boot.ts               Headless run with optional disc, saves a screenshot
├── play.ts               Plays a disc headless: actions, shots, profile (npm run play)
├── mkdisk.ts             Builds a .dsk from BASIC listings and binaries
├── build-basic.ts        Checks basic/*.bas and copies them to public/basic/ (npm run basic)
├── run-basic.ts          Runs a BASIC listing headless from a booted CPC, keeps what it prints
├── page-texts.ts         Lists the page texts marked for translation (data-i18n)
├── language-pages.ts     Vite plugin: one translated static page per language (/fr/…)
├── structured-data.ts    The JSON-LD of each page: WebApplication and the help's FAQPage
├── llms.ts               Vite plugin: /llms.txt and /llms-full.txt, the help in Markdown
├── service-worker.ts     Vite plugin: writes the build's id (its cache name) and assets in dist/sw.js
├── html-tree.ts          A small HTML reader for the scripts (no DOM)
├── disk-watch.ts         Vite plugin, dev server only: rebuilds a disc of disks/ when
│                         a file of it is saved, and the page boots it again
└── zex.ts                Runs ZEXDOC under a minimal CP/M stub: all 67 tests, a time limit
```

## Dependencies between components

```
              ┌────────── Cpc (Z80Bus, CrtcListener) ──────────┐
   Z80 ──bus──┤  Memory   GateArray   Crtc   Ppi ── Psg ── KeyboardMatrix
              │                ▲        │                         ▲
              │                └─ sync ─┘                   KeyboardInput (browser)
              │  Video (reads Crtc + GateArray + RAM)   Fdc ── DiskImage
              └────────────────────────────────────────────────┘
```

Chips never reference `Cpc`: they receive what they need through small interfaces
(`GateArrayHost`, `CrtcListener`, a VSYNC callback), so each can be tested on its own.

## Timing model

- The CPU executes one instruction at a time (`Z80.step()` returns its T-states).
- The Gate Array only gives the CPU the bus one T-state in four: every memory or I/O
  access is stretched until the Z80 samples /WAIT on that T-state. `Cpc` records the
  accesses of each instruction (the refresh register tells how many were opcode fetches)
  and `BusTimer` (`wait-states.ts`) works out its real length: `PUSH` 4 µs,
  `OUT (C),r` 4, `EX (SP),HL` 6… An I/O write first brings the screen up to the moment it
  happens within the instruction, so palette and CRTC changes land on the right character.
- For every microsecond, `Video.renderChar()` draws one CRTC character (two bytes, 16
  mode-2 pixels) and `Crtc.clock()` advances; the PSG advances by the same amount.
- The CRTC's sync pulses drive the Gate Array and the monitor's beam position. A mode
  written to the Gate Array is applied on the character where the next HSYNC starts. The
  interrupt counter advances on the character where each HSYNC ends: it raises the
  interrupt at 52, is reset two HSYNCs after VSYNC starts (raising the interrupt only if it
  had reached 32), loses bit 5 when the CPU acknowledges, and is cleared by `R52` (bit 4 of
  the mode/ROM register).
- The interrupt acknowledge is timed apart, as an approximation: the bus accesses of the
  acknowledge cycle (with its two automatic wait states) and of the push of PC are not
  placed on the 1 µs grid. Its length is the Z80's T-states rounded up to whole
  microseconds (`BusTimer.interrupt`), and the screen is not brought up to date during it.
  The Gate Array's interrupt counter is acknowledged exactly; only the length of those few
  microseconds may differ from the real machine.
- `Cpc.run(tStates)` carries any overshoot over to the next call, so the browser can run
  exactly `elapsed ms × 4000` T-states per animation frame.
- `Video` keeps two pictures: the beam draws into one while `Video.frameBuffer` returns the
  other, the last whole frame. VSYNC (the monitor's vertical flyback) swaps them, a pointer
  swap with no copy, so the page, the screenshots and the tests never see a frame half drawn
  wherever `run()` stops. What the beam did not reach before an early HSYNC or VSYNC is left
  black, as on the monitor. Read `frameBuffer` again after each frame: the array changes.

## CRTC types

`new Cpc(roms, { crtcType })`, or `cpc6128(system, amsdos, { crtcType })` which puts AMSDOS in
its slot (`?crtc=` in the browser), picks one of the five CRTCs found
in CPCs; type 0 is the default. `Crtc` keeps a single counting engine and branches on the
type only where the chips are known to differ:

| Difference                   | 0 HD6845S   | 1 UM6845R           | 2 MC6845    | 3 / 4 AMS    |
| ---------------------------- | ----------- | ------------------- | ----------- | ------------ |
| `R12`/`R13` read at `&BFxx`  | yes         | no (0)              | no (0)      | yes          |
| `&BExx` read                 | floating    | status (bit 5)      | floating    | as `&BFxx`   |
| VSYNC height                 | `R3` 7-4    | 16 lines            | 16 lines    | `R3` 7-4     |
| HSYNC width 0                | none        | none                | 16 chars    | 16 chars     |
| `R8` display skew (bits 5-4) | yes         | no                  | no          | not emulated |
| `R6 = 0`                     | next frame  | border at once      | next frame  | next frame   |
| `R12`/`R13` taken            | frame start | every line of row 0 | frame start | frame start  |

The vertical display flag follows the 6845: set at the start of the frame, cleared when the
row counter becomes equal to `R6`. Interlace and the exact moment within a line at which
each type compares `R4`, `R5`, `R7` and `R9` are not modelled: every type compares them when
a line ends.

## I/O decoding

The CPC decodes ports partially; a device is selected when "its" address line is low:

| Device      | Select       | Typical port  | Notes                                 |
| ----------- | ------------ | ------------- | ------------------------------------- |
| Gate Array  | A15=0, A14=1 | `&7Fxx`       | function in data bits 7-6             |
| RAM banking | A15=0        | `&7Fxx`       | data `&C0-&FF`, decoded by the PAL    |
| CRTC        | A14=0        | `&BCxx-&BFxx` | A9-A8: select / write / status / read |
| Upper ROM   | A13=0        | `&DFxx`       |                                       |
| PPI         | A11=0        | `&F4xx-&F7xx` | A9-A8: port A / B / C / control       |
| FDC         | A10=0, A7=0  | `&FA7E-&FB7F` | A8=0: motor; A8=1: A0 status / data   |

## Disc controller

The disks turn (300 rpm) while the motor is on, with the sectors of a track evenly spread
around it. A sector is read or written when it passes under the head, then one byte every
32 µs; Read ID returns the next ID field; a missing sector is given up at the second index
pulse. Sectors are matched on C, H, R and N. Seeks are instant and overrun is not
emulated; each Seek or Recalibrate reports its head steps (tracks moved, step rate from
SPECIFY) to `onHeadStep` for the drive sounds. Weak sectors (several copies stored in an extended image) return a different
copy at each read. As on the CPC, Terminal Count is not connected, so every
multi-sector read ends with "end of cylinder", which AMSDOS treats as success.
Extended `.DSK` images keep per-sector FDC status (CRC errors, deleted data marks,
non-standard sizes), which is what many copy protections check.

## Debugger

`Cpc.breakpoints` is checked before each instruction only when it is not empty, so it
costs nothing otherwise; `run()` stops there and sets `breakpointHit`, and passes over that
breakpoint when it resumes. `Cpc.stepInstruction()` runs one instruction with every chip
clocked. Step over sets a temporary breakpoint after a `CALL`, `RST`, `DJNZ`, `HALT` or block
instruction.

A disc of `disks/` whose `build.ts` exports `buildWithSymbols()` gets its labels written by
`npm run disks` as `public/disks/<id>.sym.json` (label: address, without the `EQU`
constants), named by the `symbols` field of its entry in `index.json`. The page fetches the
file when it starts the game (again, uncached, when the dev server rebuilds it) and the
debugger uses it while that disc is in drive A: a label heads the line at its address, a
jump or a call shows the name of where it goes, and the address fields take a label
(`src/cpc/symbols.ts`). A hexadecimal number or a register name is read as before, even if
a label has the same name.

## Save states

**Save state** (F2), **Load state** (F4) and the `.sna` files use one format, the version 3
"MV - SNA" snapshot every CPC emulator reads (`src/cpc/snapshot.ts`): the Z80 registers,
interrupt mode and flip-flops, the Gate Array (pen, inks, mode and ROM configuration, its
interrupt counter), the RAM banking and upper ROM, the CRTC and PSG registers with the one
selected, the PPI ports (with the cassette motor), and the full 128K of RAM. A HALT in
progress is saved as the address of the HALT, as other emulators do: it runs again on
load, and the CPU waits for the next interrupt. Loading a state resets the machine first,
then sets those values. The rest is not saved, and starts from its reset state; version 3
defines fields for some of it (the CRTC counters, the interrupt request, the drive motor
and tracks) that Ink6128 does not write or read yet:

- the Z80's hidden state: the internal WZ (MEMPTR) register, an EI whose effect is
  pending, the level of /INT (a Gate Array interrupt not yet acknowledged is dropped);
- the CRTC's counters (character, line, row, sync widths): the frame starts again at its
  top, so a picture split by raster tricks can take one frame to settle;
- the PSG's tone, noise and envelope counters (the registers are kept, so the sound goes
  on, with an envelope restarted);
- the floppy controller: a command in progress, the motor and the head positions. The discs
  are not part of a state: drives A and B keep the discs they hold;
- the tape and its position, the keyboard keys held, and the picture being drawn.

## Sound

The PSG is stepped every 8 µs (tone counters), with noise and envelope at half that rate.
When output is enabled, the three channels are mixed to stereo, averaged down to the
AudioContext's sample rate and collected once per animation frame. An `AudioWorklet`
(`src/audio-worklet.ts`, bundled on its own by Vite) queues those bursts and a 20 Hz
high-pass filter removes the DC offset of the chip's unipolar output.

The queue (`SampleQueue` in `src/ui/audio-queue.ts`, DOM-free and tested) starts playing
once it holds 3 CPC frames (60 ms), so the next burst arrives before it runs dry; when it
does run dry, it waits for that pre-roll again. If latency still exceeds 150 ms, the oldest
sound is dropped down to the pre-roll level in one jump. The emulation runs on the page's
clock (`requestAnimationFrame`) and playback on the sound card's, so every 50 ms of sound
the worklet reports its queue level, and `RateSteer` runs the CPC up to 0.5 % faster or
slower to keep it at the pre-roll level instead of drifting to a drop. While the sound is
muted or the queue waits for its pre-roll, the CPC runs at real time.

To check the sound, type `ink6128.audio` in the browser console once the sound is on: it
gives the queue's last report, `{ level, playing, underruns, drops }`, where `level` is in
seconds and the two counters run from the moment the sound started. After 10 minutes of
play on an unloaded machine, `drops` should still be 0.

The machine sounds play beside that path, on their own gain nodes, and never touch it.
The page follows `Fdc.motorOn` each frame for the motor hum, spreads the clicks of
`Fdc.onHeadStep` at the step rate (12 ms a track with AMSDOS), and plays a key click for
`KeyboardInput.onKeyPress` (the real CPC 6128 has none). The decisions and the generated
waveforms are in `src/ui/machine-sounds.ts`; the **Drive sounds** button turns them off.

## Testing strategy

| Level          | Files                           | What it guarantees                                             |
| -------------- | ------------------------------- | -------------------------------------------------------------- |
| Unit           | `tests/<component>.test.ts`     | each chip against its datasheet behaviour                      |
| Machine        | `tests/cpc-bus.test.ts`         | I/O decoding, interrupt rate, timing, reset                    |
| Firmware (E2E) | `tests/firmware.test.ts`        | real ROMs: boot, BASIC, 128K, AMSDOS, drive B, tape, snapshots |
| Page logic     | `tests/ui-logic.test.ts` and co | file routing, saved discs, game list, shortcuts (DOM-free)     |
| Discs          | `tests/disks.test.ts` and co    | each disc builds, boots and plays; the engine on the Z80       |
| Site           | `tests/i18n.test.ts` and co     | translations, language pages, structured data, llms.txt        |
| CPU exerciser  | `npm run zexdoc` (weekly in CI) | every Z80 instruction and flag against real silicon            |

The files behind each level:

- **Unit**: `z80`, `asm`, `disasm` (the CPU and its tools); `memory`, `gate-array`, `crtc`,
  `video`, `ppi`, `psg`, `keyboard`, `wait-states`, `fdc`, `dsk`, `dsk-writer`, `amsdos`,
  `tape`, `snapshot`, `debugger`, `symbols`, `basic` (detokeniser), `basic-syntax` (with the
  corpus in `basic-syntax-corpus.ts`).
- **Machine**: `cpc-bus`, `cpc` (breakpoints and stepping).
- **Page logic**: `ui-logic`, `shortcuts`, `input`, `joystick`, `accessibility` (keys of the
  tab bar), `toolbar-labels`, `editor-status`, `machine-sounds`, `audio-queue`,
  `safe-storage`, `file-store` (IndexedDB, with `helpers/fake-indexeddb.ts`), `disc-reload`,
  `page-logic` (screens, frame loop, boot command), `file-limits`, `fullscreen`, `touch-keyboard`.
- **Discs**: `disks` (every disc of `disks/` builds with its layout), `engine` (the shared
  Z80 engine run routine by routine), `aurora`, `bloblins`, `player` (the headless player
  and its scripts), `basic-examples` (the listings of `basic/`).
- **Site**: `i18n`, `language-pages`, `structured-data`, `llms`, `csp`, `service-worker`.
- **The tests' own set-up**: `global-setup` (which snapshots a run makes, see below).

Disc tests build their images in memory (`tests/helpers/dsk-builder.ts`): no commercial
software is needed or stored.

Tests that run the firmware start from snapshots: `tests/global-setup.ts` boots the firmware
and loads the games once for the run, outside the coverage where the emulation is ten times
slower, and each test resumes a snapshot in a new machine (`tests/helpers/snapshots.ts`). The
long play-throughs of the games are split in halves, the second half resuming a snapshot of
where the first one ends (`tests/helpers/play-throughs.ts`). Their machines draw no picture
unless the test looks at it (`Video.drawsPicture`), and no test or hook may take more than 30
seconds.
