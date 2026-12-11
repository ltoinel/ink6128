# Neon Heat

Palmera Bay after dark. Steal cars, lose the police, five missions and a synthwave
soundtrack. Top-down, mode 0, written in Z80 assembly.

Inspired by Grand Theft Auto VI and its neon-lit, sun-soaked city, brought back to 1986 as
an original game: its own city, characters, graphics and music. Not affiliated with
Rockstar Games.

## How to play

`RUN"NEONHEAT`, or click the disc on the Disks screen. Arrows to move, `Space` to get in
or out of a car; a joystick works too.

## Folder

| Path        | What it holds                                                        |
| ----------- | -------------------------------------------------------------------- |
| `disk.json` | Title, tagline and label colour on the Disks screen                  |
| `label.png` | The disc label picture, drawn by `assets/label.ts` from the title    |
| `build.ts`  | Generates the data, assembles `src/main.asm`, writes the disc        |
| `src/`      | The Z80 source: main loop, player, AI, screen, music, texts          |
| `assets/`   | Generators: palette, font, sprites, city map, story, music, title    |
| `tools/`    | `player.ts`: the game's actions for `npm run play` and an autopilot  |
| `build/`    | Generated assembly (`constants.asm`, `data.asm`) and shots, not kept |

## Commands

```sh
npm run neonheat        # writes disks/neonheat/build/neonheat.dsk
npm run neonheat:play -- wait:50 hold:f:0.3 wait:3 shot:brief   # npm run play -- neonheat ...
npm run neonheat:play -- wait:50 hold:f:0.3 wait:3 hold:f:0.3 auto:120:2 shot:mission2
npx tsx disks/neonheat/assets/label.ts    # redraws label.png after a title change
npx tsx disks/neonheat/assets/preview.ts  # PNG previews of the city and the sprites
```
