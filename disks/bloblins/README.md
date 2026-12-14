# Bloblins

Round jelly blobs drop from a jar and walk straight ahead, whatever lies in front of
them: walls, cliffs, hot syrup. Give them jobs so that enough of them reach the pot.
Ten levels, from easy to hard, in mode 0, written in Z80 assembly.

An original game in a classic puzzle genre: its own name, creatures, roles, levels,
graphics, sounds and music.

## How to play

`RUN"BLOBLINS`, or click the disc on the Disks screen.

| Key               | Action                                                  |
| ----------------- | ------------------------------------------------------- |
| Arrows            | Move the pointer; it goes faster while held             |
| `Space` or `Copy` | Fire: give the chosen role, or press the button pointed |
| `1` to `7`        | Choose a role                                           |
| `Tab`             | The next role                                           |
| `-` and `;` (`+`) | Drop blobs slower or faster                             |
| `P`               | Pause                                                   |
| `F`               | Fast forward                                            |
| `Esc` twice       | Give up: every blob splits                              |
| Joystick          | Moves the pointer, fire 1 fires, fire 2 the next role   |

On the title, the arrows choose a level already reached, fire plays it and `P` lets you
type a level's code. Each level's card, before it starts, shows these controls, the seven
roles with their keys and how many of each the level gives, and the level's code; the end
of a level shows the next code.

The bar at the bottom holds, from the left: slower and faster drops (the rate above
them, never below the level's own), the seven roles (how many are left above each), pause,
fast forward and give up. Above it: blobs
out, saved out of those needed, and the time left.

### The roles

| Key | Role      | What the blob does                                                    |
| --- | --------- | --------------------------------------------------------------------- |
| `1` | Bouncer   | Stands still and turns back every blob that walks into it             |
| `2` | Stretcher | Walks to the next edge and stretches into a jelly bridge across a gap |
| `3` | Sticky    | Climbs the walls it meets, for good                                   |
| `4` | Bubble    | Floats down in a bubble from any height, for good                     |
| `5` | Melter    | Melts down through soft ground                                        |
| `6` | Squeezer  | Walks to a wall and squeezes sideways through soft ground             |
| `7` | Splitter  | Counts 3, 2, 1, then splits and blasts a hole round it                |

- A blob that falls too far splats; hot syrup fizzes it away.
- Earth and jelly are soft; steel is hard, and no role gets through it.
- A level ends when every blob is home or gone (bouncers do not wait for the clock), or
  when the time is up. Save as many as the level needs to go on.

## How it is made

- **The ground.** A level is a 40 x 40 map of cells (`assets/levels/*.txt`), drawn into
  a master picture of the playfield at the start: earth with pebbles, frosted two lines
  thick with drips hanging under it (`DRIP_MASKS` in `assets/terrain.ts`; frosting and
  earth are both soft ground). The blobs read the ground from it, pixel by pixel: the pens tell air from soft and hard ground (pens 8 to 15 are solid, 12
  to 15 hard, 7 is syrup), so a single table lookup answers. Melting, squeezing and
  blasting change the master and the screen pixel by pixel.
- **Drawing.** The game draws on one screen while the other is shown, at 16.7 updates a
  second (every third frame). Each sprite drawn is recorded with its place on the screen
  and in the master; the next time this screen is drawn on, the master's bytes are copied
  back there. The masked sprites (even and odd pixel shapes) and the copies are unrolled
  for each width, the sprites drawn through the stack.
- **Speed.** With 40 blobs walking, an update's work takes about 55 ms of the 60 ms it
  has (57.5 ms at most, 8 % of the time left free): the pace stays steady. The HUD redraws
  only the characters that changed. `npm run play -- bloblins ... speed:6` measures it.
- **The level's card.** The level's name and numbers, the seven roles' icons (from the
  bar) with their keys and how many the level gives, the controls, the code, and at the
  bottom the hill of the title picture, copied from bank 4.
- **Memory.** The code, sprites and level records sit from &0100; the master picture at
  &4000; the screens at &8000 and &C000. The font, the bar's icons, the level maps and the
  music are in bank 5, paged in at &4000 only while they are read; bank 4 keeps the title
  picture. The loader shows the title picture while the rest loads.
- **Proof.** Each level has a recorded solution (`assets/solutions.ts`): the update, the
  place and the role of each move. `tests/bloblins.test.ts` writes it into the game's
  replay buffer and plays the level without drawing, as if the player pointed and pressed
  fire, and checks that it is won.

## Folder

| Path        | What it holds                                                            |
| ----------- | ------------------------------------------------------------------------ |
| `disk.json` | Title, tagline and label colour on the Disks screen                      |
| `label.png` | The disc label picture, drawn by `assets/label.ts` from the title        |
| `build.ts`  | Generates the data, assembles `src/main.asm`, writes the disc            |
| `src/`      | The Z80 source: game, blobs, terrain, screen, text, hardware, music      |
| `assets/`   | Generators: palette, font, sprites, terrain, levels, music, title, label |
| `tools/`    | `player.ts`: actions of its own for `npm run play` (below)               |
| `build/`    | Generated assembly and shots, not kept                                   |

## Commands

`tools/player.ts` adds these actions to the shared headless player: `title` (wait for the
title), `level:N`, `solve:N` (replay a level's recorded solution), `move:AT:X:Y:ROLE`,
`until:TICK`, `blobs`, `map:NAME` (the level's picture, also with `set:turbo:1`, which draws
nothing) and `speed:SECONDS`; and the keys `t` (Tab), `e` (Esc) and `p`.

```sh
npx tsx disks/bloblins/build.ts          # writes disks/bloblins/build/bloblins.dsk
# level 1 won with its recorded solution, with screenshots in build/shots/
npm run play -- bloblins title shot:title solve:1 hold:f:0.3 wait:2 shot:card hold:f:0.3 until:250 shot:melting until:700 wait:1 shot:won peek:saved
# level 10 played without drawing, its map and blobs at the end
npm run play -- bloblins title set:turbo:1 level:10 solve:10 hold:f:0.3 until:3000 map:end blobs
# the free time with 40 blobs out
npm run play -- bloblins title hold:f:0.3 wait:2 hold:f:0.3 set:total:40 set:rate:99 until:400 speed:6
npx tsx disks/bloblins/assets/label.ts   # redraws label.png after a title change
```
