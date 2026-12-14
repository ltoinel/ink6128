# Contributing to Ink6128

Thanks for your interest! Bug reports, accuracy fixes and new hardware support are welcome.

## Setup

```bash
npm install        # also installs the git hooks (Husky)
npm run dev        # builds the discs, then starts the dev server
```

## Before you push

Two git hooks run for you:

- **pre-commit** (a few seconds): refuses disc, tape and ROM images, runs Prettier and ESLint
  on the staged files, then the type checker.
- **pre-push** (about a minute): format, lint, types, tests and build, plus the ZEXDOC Z80
  exerciser when `src/z80/` changed. CI also checks the coverage threshold
  (`npm run check`, slower).

Run the same checks by hand with:

```bash
npm run check
```

If you touch the Z80 core, also run the instruction exerciser (a few minutes):

```bash
npm run zexdoc
```

## Guidelines

- **Keep the core DOM-free.** Everything under `src/z80`, `src/cpc`, `src/disk`, `src/tape` and `src/basic`
  must run in Node.js. Browser code lives in `src/main.ts`, `src/audio.ts` and `src/ui/`.
- **Name the hardware.** Prefer named constants (`ST1_END_OF_CYLINDER`, `Reg.VerticalTotal`)
  to magic numbers, and say in a comment which datasheet behaviour a line reproduces.
- **Test against behaviour, not implementation.** A new chip feature comes with a unit test
  describing what the real hardware does; a firmware-visible change also gets an end-to-end
  test in `tests/firmware.test.ts`.
- **Coverage must stay at or above 90 %, 85 % for branches** (the thresholds of
  `vitest.config.ts`, enforced by `npm run coverage`).
- **Never commit commercial disc images** (the only third-party binaries are the CPC 6128
  ROMs in `public/roms/` and ZEXDOC in `tests/fixtures/`, each with its README). Tests build the discs they need with
  `tests/helpers/dsk-builder.ts`.

## Commit messages

Use the imperative mood and explain _why_ in the body when it is not obvious:
`fdc: end multi-sector reads with "end of cylinder"`.
