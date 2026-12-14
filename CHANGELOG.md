# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [1.7.0] - 2026-12-14

### Changed

- Bloblins shows its controls before each level (#149): the level's card lists the keys
  (arrows, Space or Copy, 1 to 7 and Tab, - and +, P and F, Esc twice, the joystick), shows
  the seven roles' icons with their keys and how many of each the level gives, and ends on
  the hill of the title picture. The ground looks richer: pebbles in the earth, and a
  frosting two lines thick with drips. The blobs read the ground as before, and every
  level's recorded solution still wins.

## [1.6.0] - 2026-12-14

### Added

- Games on several discs (#122): choose or drop all their `.dsk` files at once and they make
  a set, in the order of their names (Disk 1, Disk 2, Disk 10, Side A, Side B). The drive
  panel lists them, and the list, **Next disc** or F3 (drive A, also in full screen) puts the
  next one in when the game asks for it. Each disc keeps what the CPC wrote to it, and the
  whole set comes back on the next visit.
- An on-screen CPC keyboard for touch screens (#117): a toolbar button, and one over the
  picture in full screen, opens the CPC 6128's main keys (with CTRL, COPY and the cursor
  keys) or a joystick face. Several fingers work together, and a tap on SHIFT or CTRL latches
  it for the next key.
- `window.ink6128.audio` gives the sound queue's last report in the browser console, to
  describe a sound problem (#104).
- The CPC screen takes the focus when the CPC has started, so keys reach it without a click
  (#102).

### Changed

- Every language page has correct and complete meta tags: locale alternates, image
  descriptions, a translated `<noscript>`, shorter descriptions, and `<lastmod>` in the
  sitemap (#105). The site address, languages and meta tags are described in one place
  (#106).
- The offline cache is complete after an update (#124). The new service worker precaches the
  scripts, styles and audio worklet of its build, and its cache id hashes the content of
  every file it serves, so a deployment that changes only a disc, a label or a ROM is picked
  up. The build is reproducible: `dateModified` and the sitemap take the last commit's date
  instead of the day of the build.
- The checks fail when they did not check (#125): ZEXDOC passes only when all 67 tests ran
  and the run ended, within a time limit; the tests of the built pages run in CI instead of
  being skipped there; a manual deployment runs `npm run check` first, and a deployment in
  progress is no longer cancelled by the next one.
- Shared logic is written once (#107) and the page's state and decisions live in tested
  DOM-free modules (#108).

### Fixed

- AltGr and Option characters are typed as themselves (#127): `@ | # [ ] { } \` on AZERTY,
  QWERTZ, Spanish, Italian and Portuguese layouts no longer press CONTROL or COPY, so
  `|TAPE` and `|CPM` can be typed. A paste no longer leaves a key held when a host key is
  down, Ctrl+V in the debugger's fields stays in the field, text can be dragged inside the
  BASIC editor, an on-screen key released off the key is let go, and holding a shortcut
  such as F2 or F12 no longer repeats it.
- Z80 (#129): interrupt mode 2 reads its vector with the whole bus byte (&FF on the CPC); a
  long run of DD or FD prefixes no longer overflows the stack; LD A,I and LD A,R, SCF and
  CCF, and the repeating block instructions set the undocumented flags as an NMOS Z80 does.
- CPC hardware (#141): repeating OTIR and OTDR take 6 microseconds instead of 7; a save state
  taken during a HALT resumes in the HALT; a save state restores the cassette motor; the
  PSG ignores register addresses of 16 and above, reads R14 as an output port as the chip
  does, and resets all of its state; I/O reads see the video as it is at that moment.
- The BASIC editor no longer marks lines the CPC runs as errors (#132): `PEN 1,1`,
  `PEN ,1`, `MOVE 100,100,,1` and the other graphics commands with an empty ink,
  `GRAPHICS PEN ,1`, `GO TO`, `GO SUB`, `< >` and `> =` with a space, and `LIST #8`. Every
  form was checked on the CPC's own ROM. A cut-short number in a tokenised program is
  reported instead of listed as `NaN`.
- Disc images (#131): a truncated or malformed `.dsk` is refused with a message instead of
  failing later; an extended image's sector of length 0 no longer takes the next sector's
  data; a Write Data over deleted or CRC-error sectors writes them all; Format Track, Seek,
  Recalibrate and Read Track behave as the uPD765 does; an image that cannot be saved is
  reported instead of written corrupt.
- AMSDOS (#126): any file a disc lists can be read, so one unusual name no longer breaks the
  editor's disc list; a corrupted directory is reported; saving a larger version of a file
  onto a full disc keeps the old copy instead of deleting it.
- Tapes (#130): a crafted `.cdt` can no longer block the page for minutes; direct recordings
  of any length load; CSW recordings, generalized data blocks and loops are played; unknown
  blocks are skipped instead of refusing the tape.
- The page (#136): sound that failed to start can be retried, and sound the browser
  suspended (iOS in the background, a phone call) comes back; the picture falls back to 2D
  when WebGL fails to compile; replacing or ejecting a disc the CPC wrote to and that was not
  downloaded asks first; a drive's saves no longer interleave; Reset leaves the focus where
  it was.
- Assembler of the bundled games (#128): circular EQUs, code past &FFFF, a negative DS and
  out-of-range values are errors instead of silent; forward references work in BIT, SET,
  RES, RST and IM; `0B1h`, `"A"+&80`, `add b` and `in f,(c)` are read.
- Two builds of the same game at once no longer read a half-written source, which made the
  tests fail now and then (#146).
- The speed readout measures the emulation against real time instead of always showing
  100 % (#103).
- Fullscreen works on iPhone, where the monitor covers the page, and phones turn to
  landscape (#116).

## [1.5.0] - 2026-12-12

### Changed

- The service worker keeps each build in a cache of its own and deletes the older ones when
  it takes over, instead of one cache growing with every deployment (#73). The disc list,
  the discs' labels and the BASIC examples come from the network first, so a new disc shows
  on the first visit after it is deployed, and from the cache offline.

- Steadier sound (#71): playback starts once 3 CPC frames (60 ms) of sound are queued, and
  again after the queue runs dry, and the queue level the audio worklet reports steers the
  emulation rate by at most 0.5 %, so the latency stays steady instead of drifting until
  sound is dropped at 150 ms. The worklet is its own TypeScript module, and its queue and
  the steering are unit-tested (`src/ui/audio-queue.ts`).
- Faster, steadier tests (#72): the firmware boots and the games load once for the whole
  run, in `tests/global-setup.ts` outside the coverage, and each test resumes a snapshot
  (`tests/helpers/snapshots.ts`); the BASIC syntax tests type their error trap once, and the
  long play-throughs of Aurora Rescue and Bloblins are split in halves, the second resuming
  a snapshot of where the first ends. The machines of the tests draw no picture unless the
  test looks at it (`Video.drawsPicture`, about 40 % of the emulation). The Gate Array wait
  states of an instruction are kept by bus pattern rather than worked out again each time,
  which makes the emulation about a quarter faster under coverage. The suite takes about
  half the CPU time, and no test or hook may take more than 30 seconds.
- `SECURITY.md` says which versions are supported and how to report a vulnerability
  (GitHub private vulnerability reporting), and `docs/ARCHITECTURE.md` is up to date: the
  Bloblins disc, every test file by level, the approximated timing of the interrupt
  acknowledge, and what a save state leaves out (#73).

### Fixed

- The screen no longer tears (#70). The page showed the frame buffer wherever the
  emulation stopped in the CPC frame, mixing the top of a new frame with the bottom of the
  old one, and with 50 Hz emulated on a 60 Hz screen the seam moved. The video now draws
  into one buffer while the other holds the last whole frame, and swaps them at VSYNC.
- An error in the frame loop no longer leaves a frozen screen with the error only in the
  console (#73): the loop stops and an overlay shows the error, with buttons to reset the
  CPC or reload the page.
- The screen comes back after the browser loses the WebGL context (a GPU reset, too many
  contexts) (#73): the renderer rebuilds its programs and texture and shows the last frame
  again, even while paused. A frame drawn between the loss and its event no longer throws.
- The view routing and the command typed after a boot left `src/main.ts` for tested
  DOM-free modules (`src/ui/views.ts`, `src/ui/boot-command.ts`, `src/ui/frame-loop.ts`).
  A reset by hand now drops a command still waiting to be typed (#73).

### Security

- A Content-Security-Policy in the page and the language pages (#73): only the site's own
  scripts, styles, pictures and data load, with no eval, no inline script and no plug-in.
- A crafted .cdt can no longer exhaust memory (#73): a tape holds at most 16 million pulses
  (over an hour of signal), and a file larger than any real one (8 MB for a disc, 16 MB for
  a tape, 1 MB for a snapshot) is refused unread, with a translated message.
- The site deploys only once CI has passed on main, and deploys the commit CI tested (#73).

## [1.4.0] - 2026-12-12

### Added

- A shared game engine for Z80 discs in `disks/lib/asm` (#60): the hardware set-up and an
  interrupt handler with an optional raster hook, keyboard and joystick input, two screens
  with XOR sprites (clipped at the edges) and per-screen lists, text and the music player,
  each file included on its own. Generators in `disks/lib/` write the palette, sprites drawn
  as text, the font, the line table, the key table and the music. `tests/engine.test.ts`
  runs the routines on the Z80, and `disks/README.md` explains how to use them.
- The debugger names the code of a game written in Z80 assembly (#59). `npm run disks`
  writes the labels of a disc built from assembly sources next to it (`<id>.sym.json`); when
  the game runs from the Disks screen, each line at a label shows the label, a jump or a call
  to a label shows its name, and a breakpoint can be set by name (`kill_ship`). A rebuilt disc
  brings its new labels; other discs show addresses as before.

### Changed

- Aurora Rescue is built on the engine and plays the same, as fast as before (16.0 % of an
  update free with a full screen, 15.9 % before).

## [1.3.0] - 2026-12-12

### Added

- Bloblins, a new game on the Disks screen: an original puzzle game in Z80 assembly.
  Round jelly blobs drop from a jar and walk on regardless; give them roles (bouncer,
  stretcher, sticky, bubble, melter, squeezer, splitter) with a pointer so that enough of
  them reach the pot. Ten levels with codes, ground that changes pixel by pixel, its own
  music, and a recorded solution of every level replayed by the tests (#66).

### Changed

- The BASIC editor is one code window (#88). The listing sits on the CPC's blue screen,
  under the stripes of the 6128's badge, with a block cursor and its row lit; the file name
  is the window's tab (a dot marks unsaved changes), with New beside it, Keep, Save to A and
  Download grouped, and **Start** named in words. A status bar gives the check's result, the
  cursor's row and column, the number of rows and where the listing comes from; the problems
  fold under it. Drive A, the listings kept in the browser and the examples share one panel
  with a tab each (arrow keys move between them, the last one is kept); each entry shows its
  icon, an example also what it shows, and an empty tab says how to fill it. On a phone the
  listing comes first and the panel below it.
- Issues and pull requests are named the GitHub way: an issue's title starts with its
  template's prefix (`[Feature]`, `[Bug]`, `[Game]`), a pull request's follows Conventional
  Commits (`feat(editor): ...`), Dependabot's too, and a pull request template says what to
  fill in (#87).

## [1.2.0] - 2026-12-11

### Added

- 18 BASIC examples to learn from, in a new `basic/` folder: text and colours, the screen
  modes, graphics, animation, sound, keyboard and joystick, timers, DATA and subroutines,
  and three small games (Guess the Number, Snake, Meteor Dodge). The BASIC editor lists them
  under **Examples**: one click opens one (asking first if the listing has unsaved changes),
  and **Start** runs it. `npm run basic` publishes them, and a test runs every one on the
  emulated CPC 6128 and fails on any BASIC error (#67).
- The BASIC editor checks the listing while you type, as the BASIC 1.1 ROM would read it:
  unknown or misspelt commands (and keywords glued to a name, `FORI=1TO10`), wrong numbers
  or types of arguments, missing brackets and operands, a `GOTO`, `GOSUB`, `THEN`, `ELSE`,
  `RESTORE` or `RUN` to a line that does not exist, unmatched `FOR`/`NEXT` and
  `WHILE`/`WEND`, duplicate and missing line numbers. A mark beside the line and a list
  under the listing say what and where; the list moves the cursor to the problem, and the
  count is announced to screen readers. The check never blocks saving or running (#65).
- AI answer engines can read and cite the site (#68): the build writes `/llms.txt` (a
  summary with links, in the llms.txt format) and `/llms-full.txt` (the whole English help,
  the discs, the features, the licence and the version) from the page's own texts, and checks
  that their links exist. Each language page carries `WebApplication` data with the version,
  the date and the features, and `FAQPage` data, in its language. `robots.txt` names the main
  AI crawlers as welcome and points to `llms.txt`; every page links it in its head.
- The help starts with the key facts in short sentences (CPC 6128 with BASIC 1.1, .dsk,
  .cdt and .tzx, CRTC types, offline as an app, free and MIT licensed), has a section of
  frequently asked questions, and the BASIC cheat sheet an introduction, in six languages.
- `npm run play -- <id> actions...` plays any disc headless, for its author: it builds the
  disc, boots it with the command the disc suggests, follows a script of waits, keys,
  screenshots (to `disks/<id>/build/shots/`) and reads or writes of the program's variables
  by label. `--profile <routine>` prints the share of time spent in that routine and the
  routines that take the most time. A disc's `build.ts` may export `buildWithSymbols()`
  for the labels, and its `tools/player.ts` its own keys and actions. It replaces Aurora's
  and Neon Heat's own `tools/play.ts`; `npm run neonheat:play` runs it for Neon Heat (#61).
- `bootDisc(id)` in `tests/helpers` boots a disc for a test and returns the machine, its
  symbols and an input helper; Aurora Rescue's tests use it (#61).
- `npm run dev` rebuilds a disc of `disks/` when one of its files is saved, and the page
  boots it again if it is the disc running; a build error shows under the screen with its
  file and line, and the machine carries on. Nothing of it is in the built site (#58).

### Changed

- The service worker leaves `llms.txt` and `llms-full.txt` to the network: they are for
  crawlers, not for playing offline (#68).

### Fixed

- A file that cannot be read (a picture, an archive, a damaged .dsk or .cdt) no longer
  ejects the disc in the drive or the tape in the deck, nor deletes the disc saved in the
  browser: it is refused, and the status bar says why. Files other than .dsk, .cdt, .tzx
  and .sna are refused before they reach a drive (#74).
- The page starts when the browser blocks site storage: the language, the tab, the
  display filter, the sounds and the BASIC editor's draft are then kept for the visit only.
  When the browser refuses to keep the draft (blocked or full), the editor says so (#76).
- A disc the browser refuses to keep (storage full, private browsing) is no longer lost
  without a word: the status bar says so and suggests downloading it. Saves to IndexedDB
  only count once their transaction has completed, and a disc written just before the
  tab is closed or hidden is saved at once instead of after the usual one second delay (#75).

## [1.1.0] - 2026-12-10

### Added

- `disks/README.md` has a guide to making a game (working loop, pitfalls, speed, tests),
  and Claude Code a project skill, `new-disk`, that follows it.
- `npm run new-disk -- <id> [--asm]` creates a new disc folder that already builds and
  runs: a BASIC program, or Z80 assembly with its BASIC loader.
- Aurora Rescue, a new game on the Disks screen: an original side-scrolling shooter in
  Z80 assembly. Guard the colonists of Aurora from the raiders, with a laser, smart bombs
  and hyperspace, a scanner of the whole planet and its own music.
- Machine sounds: the disc drive hums while its motor turns and clicks for each track the
  head steps (at the step rate AMSDOS gives the FDC, 12 ms a track), and keys click when
  pressed (the real CPC 6128 has no key click: an option for the feel of it). The
  **Drive sounds** button turns them off, and the choice is remembered. They play on their
  own gain nodes: the AY output is unchanged.
- The BASIC editor opens the BASIC programs of the disc in drive A, saved as text or in
  tokens (shown as LIST shows them), and saves the listing back, asking before it replaces
  a file. Listings can be kept in the browser under a name, and a new one started. A
  single **Start** button puts the program on a new disc in drive A and runs it.
- Accessibility for visually impaired and keyboard users (WCAG 2.2 AA for the page's own
  interface): a skip link, a visible focus ring on every control and on the CPC screen,
  the tab bar under the screen with Home and End, the focus moved to the screen chosen in
  the top bar, status messages announced to screen readers from any screen, the CPC screen
  described as taking the keys, stronger borders on text fields, reduced motion and
  Windows high contrast respected.

### Changed

- The BASIC editor's buttons under the listing show icons instead of text (keep in browser,
  save to drive A, download .dsk, and Start in the accent colour); their names stay as
  tooltips and for screen readers.
- Aurora Rescue looks richer: a raster sky shading from night blue to purple over a
  maroon ground, sprites with two frames of animation, sparks that cool from white to red,
  a smart bomb flash that fades through colours, a screen shake when the ship is hit and
  a shimmering aurora on the title. It still runs at 25 updates a second.
- The bundled programs live in `disks/<id>/`, all laid out the same way: `disk.json`
  (title, tagline, label colour), `label.png` (the picture on the disc label), `build.ts`,
  `README.md` and `src/`. `npm run disks` (formerly `npm run games`) checks the layout and
  builds them into `public/disks/`.
- The emulator screen is no taller than the window leaves room for: on a tablet or a
  laptop, the status bar and the drive panel, with its Insert button, show without
  scrolling.
- The top bar stays on one line as the window narrows: the toolbar shows its icons only
  first, then the view links, which keep their names as tooltips and for screen readers.
  Below 1000px it lays out on three lines, as on phones.
- The machine toolbar (Pause, Reset, Sound, Drive sounds, Joystick, display filter,
  Fullscreen) shows its icons only, at every width. Each button keeps a translated name
  for screen readers and a tooltip; Pause, Sound and the filter name follow their state.

### Removed

- The local `disk/` folder and the dev server plugin that inserted its first image at
  start-up: discs are opened or dropped on the page. Neon Heat's tools use
  `disks/neonheat/build/neonheat.dsk`.

### Fixed

- The page could not be used from the keyboard: the CPC took Tab, Enter and Space whatever
  had the focus. Tab now always moves the focus (the CPC's TAB key is no longer mapped),
  and Enter and Space press the focused button; every key typed on the CPC screen still
  goes to the CPC, and a mouse click on a toolbar button gives the focus back to it.
- The page no longer flashes white while it loads: the stylesheet is linked in the head
  instead of being injected by the script, and the dark background is painted before it.
- Fullscreen showed a black screen on high-density displays (Retina): the canvas grew
  every frame until WebGL gave up. It is now sized from the display.
- Disc bytes come at the disk's rate even when the CPU takes each one a little late: fast
  loaders that read a whole track per turn (The Great Escape 2.0) loaded several times too
  slowly, a turn lost after every sector.

## [1.0.1] - 2026-12-07

### Changed

- The share image shows the CPC 6128 BASIC 1.1 Ready screen, captured from the emulator.
- The CPC 6128 ROMs and ZEXDOC (with its source and GPL licence) are in the repository:
  it builds and tests offline, and their SHA-256 is still checked.
- Git hooks: a fast pre-commit (refuses disc, tape and ROM images, lint-staged, types) and
  a pre-push running the tests and the build.
- ESLint keeps the core (`src/z80`, `src/cpc`, `src/disk`, `src/tape`) free of browser and
  Node code.
- Node.js 22 or later, as CI.
- The service worker keeps the five translated pages for offline use.

### Removed

- Leftovers of the in-place language switch.

## [1.0.0] - 2026-12-06

First stable release, live at <https://ink6128.com/>.

### Added

- Disks screen: the games built from `games/` shown as 3" discs; a click inserts the disc,
  resets the CPC and starts the game. Each disc has a shareable link
  (`?disk=neonheat#emulator`) and a **Copy link** button.
- Neon Heat, an original top-down crime game written in Z80 assembly, with the project's
  own Z80 assembler (`npm run games`, `npm run neonheat:play` for a headless play-through).
- CRTC types 0 to 4 (`?crtc=`), with their differences in registers, status and timing;
  Gate Array interrupt and screen mode timing as on the real machine.
- Six languages: English, French, Spanish, German, Italian and Portuguese. Each language
  has its own page already translated in the HTML (`/fr/`, `/es/`, `/de/`, `/it/`, `/pt/`).
- SEO: description, canonical address, hreflang links, Open Graph and Twitter cards with a
  share image, structured data, `robots.txt` and `sitemap.xml`.
- Help page: contact address and a comparison with the other CPC emulators.
- Installable PWA with a service worker: the emulator, ROMs and games work offline.
- MIT licence, security policy, `AGENTS.md` for coding agents.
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

- Browser layer cleanup: one place builds the CPC 6128, shared DOM helpers, one table for
  the keyboard shortcuts, the toolbar and status bar out of `main.ts`, and the page's
  DOM-free logic tested and counted in coverage (590+ tests).
- The language menu loads the other language's page instead of translating in place.
- Vite 8 and TypeScript 6; Dependabot keeps the dependencies and actions up to date.
- The machine is split into one module per chip (`memory`, `gate-array`, `ppi`, `psg`,
  `video`); the Z80 decoder is split into small, documented methods.
- ROM and ZEXDOC downloads are pinned to a commit and verified by SHA-256; GitHub Actions
  are pinned by commit SHA.

### Fixed

- The service worker fetches pages from the network first: after a deployment, a cached
  page asked for scripts that no longer existed and the emulator stayed on "Booting".
- A damaged disc saved in the browser no longer stops the emulator from starting.
- The CRT filter shows its scanlines again, with a CSS fallback without WebGL.
- Keys typed in a text field of the page (BASIC editor, debugger) were also sent to the CPC.
- `Cpc.reset()` now also resets the beam position and the pending cycle count.

## [0.1.0] - 2026-12-04

### Added

- First release: Z80, CRTC, Gate Array, 128K banking, keyboard; boots to BASIC 1.1.

[Unreleased]: https://github.com/ltoinel/ink6128/compare/v1.7.0...HEAD
[1.7.0]: https://github.com/ltoinel/ink6128/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/ltoinel/ink6128/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/ltoinel/ink6128/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/ltoinel/ink6128/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/ltoinel/ink6128/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/ltoinel/ink6128/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/ltoinel/ink6128/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/ltoinel/ink6128/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/ltoinel/ink6128/releases/tag/v1.0.0
