# Architecture

Ink6128 is split into an **emulation core** with no browser dependency (it runs as-is in
Node.js, which is how the tests boot the real firmware) and a thin **browser shell**.

```
src/
├── z80/z80.ts            Z80 CPU
├── cpc/
│   ├── cpc.ts            The machine: wires the chips together, I/O decoding, main loop
│   ├── memory.ts         128K RAM banking, lower/upper ROM paging
│   ├── gate-array.ts     Palette, screen mode, ROM paging, 300 Hz interrupt
│   ├── crtc.ts           6845 CRT controller: counters, sync pulses, video address
│   ├── video.ts          Pixel decoding and the monitor's electron beam
│   ├── ppi.ts            8255 PPI: glue between the CPU, the PSG and the keyboard
│   ├── psg.ts            AY-3-8912 sound generator and keyboard port
│   ├── keyboard.ts       Keyboard matrix and character → key mapping
│   └── palette.ts        The 32 Gate Array colour codes
├── disk/
│   ├── dsk.ts            .DSK parser, AMSDOS directory, start command
│   └── fdc.ts            µPD765 floppy disc controller
├── input.ts              Browser keyboard events → CPC matrix (DOM-free, unit tested)
├── audio.ts              Web Audio output (AudioWorklet)   ┐ browser only,
└── main.ts               UI: canvas, controls, disc drop    ┘ not unit tested
scripts/
├── disk-server.ts        Vite plugin publishing disk/ to the dev and preview servers
├── fetch-assets.mjs      Downloads ROMs / ZEXDOC from pinned commits, checks SHA-256
├── boot.ts               Headless run with optional disc, saves a screenshot
└── zex.ts                Runs ZEXDOC under a minimal CP/M stub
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
- The CPC's Gate Array stretches memory accesses so that the CPU runs in lockstep with the
  1 MHz video clock. Ink6128 approximates this by **rounding each instruction up to a
  multiple of 4 T-states** (1 µs). Most software does not notice; cycle-exact demos will.
- For every microsecond, `Video.renderChar()` draws one CRTC character (two bytes, 16
  mode-2 pixels) and `Crtc.clock()` advances; the PSG advances by the same amount.
- The CRTC's sync pulses drive the Gate Array (mode changes, the interrupt every 52 lines,
  resynchronised by VSYNC) and the monitor's beam position.
- `Cpc.run(tStates)` carries any overshoot over to the next call, so the browser can run
  exactly `elapsed ms × 4000` T-states per animation frame.

## I/O decoding

The CPC decodes ports partially; a device is selected when "its" address line is low:

| Device      | Select       | Typical port  | Notes                               |
| ----------- | ------------ | ------------- | ----------------------------------- |
| Gate Array  | A15=0, A14=1 | `&7Fxx`       | function in data bits 7-6           |
| RAM banking | A15=0        | `&7Fxx`       | data `&C0-&FF`, decoded by the PAL  |
| CRTC        | A14=0        | `&BCxx-&BFxx` | A9-A8: select / write / – / read    |
| Upper ROM   | A13=0        | `&DFxx`       |                                     |
| PPI         | A11=0        | `&F4xx-&F7xx` | A9-A8: port A / B / C / control     |
| FDC         | A10=0, A7=0  | `&FA7E-&FB7F` | A8=0: motor; A8=1: A0 status / data |

## Disc controller

The µPD765 is emulated without mechanics: seeks are instant and bytes are available as
fast as the CPU polls for them. As on the CPC, Terminal Count is not connected, so every
multi-sector read ends with "end of cylinder", which AMSDOS treats as success.
Extended `.DSK` images keep per-sector FDC status (CRC errors, deleted data marks,
non-standard sizes), which is what many copy protections check.

## Sound

The PSG is stepped every 8 µs (tone counters), with noise and envelope at half that rate.
When output is enabled, the three channels are mixed to stereo, averaged down to the
AudioContext's sample rate and collected once per animation frame. An `AudioWorklet`
queues those bursts, drops the oldest audio if latency exceeds 150 ms, and a 20 Hz
high-pass filter removes the DC offset of the chip's unipolar output.

## Testing strategy

| Level          | Files                           | What it guarantees                                  |
| -------------- | ------------------------------- | --------------------------------------------------- |
| Unit           | `tests/<component>.test.ts`     | each chip against its datasheet behaviour           |
| Machine        | `tests/cpc-bus.test.ts`         | I/O decoding, interrupt rate, timing, reset         |
| Firmware (E2E) | `tests/firmware.test.ts`        | real ROMs: boot, BASIC, 128K, AMSDOS `CAT/SAVE/RUN` |
| CPU exerciser  | `npm run zexdoc` (weekly in CI) | every Z80 instruction and flag against real silicon |

Disc tests build their images in memory (`tests/helpers/dsk-builder.ts`): no commercial
software is needed or stored.
