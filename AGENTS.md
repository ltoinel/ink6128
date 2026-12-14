# AGENTS.md

Guide for coding agents (and humans) working on **Ink6128**, an Amstrad CPC 6128 emulator
written in TypeScript that runs in the browser. Live at <https://ink6128.com/>.
User-facing docs are in [README.md](README.md), internals in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), contribution rules in
[CONTRIBUTING.md](CONTRIBUTING.md).

## Stack

- TypeScript (strict), Vite, no UI framework: plain DOM in `src/main.ts` and `src/ui/`.
- Vitest for tests (Node environment), ESLint (typescript-eslint, type-aware rules such as
  `no-unnecessary-condition`), Prettier.
- Node.js 22+ (the version CI uses). Husky git hooks: a fast pre-commit (lint-staged, types,
  no images) and a pre-push with tests and build
  (CI adds the coverage threshold).
- Deployed as static files (GitHub Pages, custom domain `ink6128.com`), installable PWA
  (`public/manifest.webmanifest`, `public/sw.js`, registered in production only).

## Commands

| Command                 | Use                                                           |
| ----------------------- | ------------------------------------------------------------- |
| `npm run dev`           | Dev server (checks the ROMs and builds the games first)       |
| `npm run check`         | Format, lint, types, tests with coverage (CI also builds)     |
| `npm test`              | Tests only                                                    |
| `npm run zexdoc`        | Z80 instruction exerciser, run after any change to `src/z80/` |
| `npm run disks`         | Build `disks/*` into `public/disks/` (dsk, label png, index)  |
| `npm run new-disk`      | Create `disks/<id>/` with the standard layout (`--asm`)       |
| `npm run mkdisk`        | Build a `.dsk` from BASIC listings and binaries               |
| `npm run basic`         | Copy `basic/*.bas` into `public/basic/` with an index         |
| `npm run play`          | Play a disc headless: `-- <id> actions...`, shots, profile    |
| `npm run neonheat:play` | Headless play-through of Neon Heat with screenshots           |

The pre-push hook runs the tests; `npm run check` adds coverage, as CI does. Coverage must stay at or above 90 % (85 % for branches), as `vitest.config.ts` sets.

## Layout

```
src/z80/        Z80 CPU, disassembler, assembler (used to build the games)
src/cpc/        The machine: memory and banking, CRTC (types 0-4), Gate Array, PPI,
                AY-3-8912, keyboard, video, wait states, snapshots, debugger
src/disk/       .DSK parsing and writing, uPD765 FDC, AMSDOS helpers
src/tape/       .CDT/.TZX tapes
src/basic/      Locomotive BASIC 1.1: detokeniser (a tokenised program as LIST shows it),
                syntax check of a listing (the editor's marks)
src/ui/         Browser UI: renderer (WebGL filters), toolbar, status bar, drives,
                tape, states, debugger panel, BASIC editor, Disks screen, page
                translation, keyboard shortcuts (shortcuts.ts), DOM helpers (dom.ts)
src/i18n/       Translations (en.ts holds the code's English; fr/es/de/it/pt)
src/main.ts     The frame loop, and wires the machine and the panels to the page
disks/<id>/     One folder per disc, standard layout (disks/README.md); disks/lib shared
basic/          BASIC examples for the editor (basic/README.md); published to public/basic
scripts/        CLI tools (ROM check, mkdisk, game build, page texts); roms.ts
                reads the ROMs into a CPC 6128 for scripts and tests
tests/          Vitest suites; tests/helpers builds the discs tests need; tests/fixtures
                holds ZEXDOC (GPL, with its source and licence)
public/         Static files: logo, icons, share image, manifest, service worker,
                robots, sitemap; roms/ holds the CPC 6128 ROMs; disks/ and basic/
                are built
```

## Rules

- **Never commit commercial disc images.** Keep them out of the
  repository (open or drop them on the page); tests build their own
  discs. The only third-party binaries are the CPC 6128 ROMs in `public/roms/` (Amstrad's
  permission) and ZEXDOC in `tests/fixtures/` (GPL), each with a README; the pre-commit hook refuses any other ROM or image.
- **Keep the core DOM-free.** `src/z80`, `src/cpc`, `src/disk`, `src/tape`, `src/basic` must run in
  Node. Browser code lives in `src/main.ts`, `src/audio.ts` and `src/ui/`. ESLint enforces
  it: no browser or Node global, no `node:` import and no import from the page there.
- **Test the page's logic.** Decisions in the UI (which file goes where, what a saved
  disc or a game list entry must hold) go in DOM-free modules of `src/ui/`, which are
  tested and counted in coverage; only the files listed in `vitest.config.ts` are left out.
- **Emulate the hardware, cite the behaviour.** Named constants rather than magic numbers;
  a comment says which datasheet or real-machine behaviour a line reproduces. A hardware
  change comes with a test of what the real machine does, and a firmware-visible change
  with an end-to-end test in `tests/firmware.test.ts`.
- **Never skip the git hooks** (`--no-verify`).
- **Writing style** for docs and UI text: plain English, no em dash characters.

## Translations

The site speaks English, French, Spanish, German, Italian and Portuguese.

- Page texts stay in English in `index.html`, marked with `data-i18n="key"` (content, may
  hold HTML), `data-i18n-title` or `data-i18n-aria-label`. An element whose text the code
  changes must not carry `data-i18n`.
- Texts set by code go through `t('key', { param })`; their English is in `src/i18n/en.ts`.
- Every locale file (`src/i18n/<lang>.ts`) holds every page key and every `en.ts` key.
  `tests/i18n.test.ts` checks that, and that each translation keeps the same tags, links
  and `{placeholders}`. `npx tsx scripts/page-texts.ts` prints the page's English texts.
- `npm run build` also writes `dist/<lang>/index.html` for each language (scripts/language-pages.ts):
  index.html with its marked texts and head already translated, so search engines index every
  language. The dev server serves `/fr/` and the others the same way.
- When you add or change an English text, update the five translations too. Do not
  translate BASIC, CPC key names, product names or file extensions.

## Discs

A disc is a folder `disks/<id>/` laid out as `disks/README.md` describes: `disk.json`
(title, tagline, label colour), `label.png` (512 x 208, the picture on the label),
`build.ts` exporting `build()` (the `.dsk` bytes), `README.md` and `src/`; `assets/` and
`tools/` when needed. Start one with `npm run new-disk -- <id>`, never by hand.
`npm run disks` checks the layout and writes them to `public/disks/` (git-ignored), and
the Disks screen boots them with the command their disc suggests (`RUN"NAME`).
Discs are original works: never recreate an existing commercial game.
Before writing a game, read "Making a game" in `disks/README.md` (working loop, pitfalls,
speed, tests); Claude Code loads it through the project skill `.claude/skills/new-disk`.

## Issues

Every feature the maintainer asks for is tracked in a GitHub issue before the work starts,
written with `.github/ISSUE_TEMPLATE/feature.yml`:

- **User story**: As a <user>, I want <what>, so that <why>.
- **Context**: what happens today and what is missing.
- **Acceptance criteria**: a checklist of Given / When / Then scenarios (Gherkin), each one
  confirmed by a test or a check in the browser.
- **Out of scope** and **Technical notes**: limits of the issue, decisions taken with the
  maintainer.

One feature per issue, label `enhancement` (`bug` for a defect). The branch and the pull
request deliver one issue; the pull request says `Closes #<number>`, and its commits refer
to the issue. A decision taken during the work is added to the issue.

An issue's title starts with its template's prefix, then says what the issue is about in
sentence case, without a final full stop: `[Feature] Live syntax check of the BASIC
listing`, `[Bug] Dropping an unreadable file ejects drive A's disc`, `[Game] Bloblins`.
Use `[Feature]` for a feature or a change, `[Bug]` for a defect, `[Game]` for a disc.

## Git and pull requests

- Branch from `main`, one topic per pull request, imperative commit subjects with the why
  in the body. CI (`.github/workflows/ci.yml`) runs `npm run check`; CodeQL also scans.
- A branch is named after its issue: `feature/<number>-<topic>`, `fix/<number>-<topic>`,
  `docs/<number>-<topic>`.
- A pull request's title follows [Conventional Commits](https://www.conventionalcommits.org/):
  `<type>(<optional scope>): <imperative summary>`, in lower case after the colon and
  without a final full stop, for example `feat(editor): check the BASIC listing while it is
typed` or `fix(drives): keep the disc when a dropped file cannot be read`. The types are
  `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci` and `chore` (a release is
  `chore: release 1.2.0`). Pull requests are squash merged, so the title becomes the commit
  subject on `main`. The body follows `.github/pull_request_template.md` and says
  `Closes #<number>`.
- TypeScript stays below 6.1 until typescript-eslint supports TypeScript 7 (see
  `.github/dependabot.yml`).
