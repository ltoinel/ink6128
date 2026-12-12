---
name: new-disk
description: Make a new disc for Ink6128's Disks screen, a game or a program in BASIC or Z80 assembly, or change an existing one (disks/<id>/). Use when someone asks to create, write or improve a CPC game, demo or program that comes with Ink6128.
---

# Making a disc for Ink6128

The guide is `disks/README.md`: the layout, the working loop, the pitfalls, the speed
budget and the tests. Read it all before writing code; this skill only orders the steps.
`disks/aurora/` is the most complete example (Z80, double buffer, raster interrupt,
headless player, tests).

## Rules first

- **Original work only.** No recreation of an existing game: not its name, characters,
  art, music, levels or look, even renamed. A genre or a mechanic is fine. If the request
  names a commercial game, propose an original game in its genre and say so.
- Follow AGENTS.md: an issue before the work (user story, Given / When / Then), one pull
  request that says `Closes #<number>`, plain English without em dashes, never
  `--no-verify`, never a commercial disc image in the repository.

## Steps

1. **Issue.** Open it with `.github/ISSUE_TEMPLATE/feature.yml`'s sections, label
   `enhancement`. Agree on the game's idea with the maintainer first: theme, controls,
   what the player does, in a few lines.
2. **Folder.** `npm run new-disk -- <id> [--title "..."] [--tagline "..."] [--asm]` on a
   new branch. Never create the folder by hand.
3. **Small, running steps.** Build alone with `npx tsx disks/<id>/build.ts`. Get a
   picture on the screen, then input, then one actor, and so on. For a Z80 action game,
   start from the engine of `disks/lib/asm` ("The engine" in the guide) rather than
   copying another game's plumbing. Generate graphics, music and tables from TypeScript
   (the generators of `disks/lib/`, the game's own in `assets/`) rather than writing bytes
   by hand.
4. **Look at it.** `npm run play -- <id> wait:20 hold:space:0.2 shot:title`, then read
   the PNG in `disks/<id>/build/shots/`, after every visible change. Export
   `buildWithSymbols()` from `build.ts` (the `--asm` template does) so that `peek:` and
   `set:` take labels. Check the title, a game in progress, a death, the game over and a
   second game.
5. **Speed.** `npm run play -- <id> --profile <wait routine> ...` with the screen full:
   the share of time in the routine that waits is the free time of an update, and the
   list below it is where to optimise (see the guide).
6. **Tests.** `tests/<id>.test.ts` as the guide says, booting with `bootDisc('<id>')`:
   generators, a boot and random play that checks memory and pace, and a test for each
   bug found. Each under a minute.
7. **Finish.**
   - The disc's `README.md` (how to play, how it is made).
   - A real `label.png` drawn by `assets/label.ts`.
   - A CHANGELOG entry under Unreleased.
   - `npm run check` passes.
   - The pull request lists what was checked, with the measured speed.

## When stuck

- A crash after a while: suspect a register a routine does not keep (IX, IY) or a stray
  write to a port; peek the game's variables with the headless player to find where it
  went.
- A Z80 change to the emulator itself is not part of a disc: if the emulator seems wrong,
  check with `npm run zexdoc` and open a separate issue.
