# Aurora Rescue

Under the northern lights of the colony world Aurora, raiders come down from the sky to
carry the colonists away. Fly the guardian ship round the planet, shoot the raiders
before they reach the top of the sky with their catch, and bring falling colonists back
to the ground. A side-scrolling shooter in mode 0, written in Z80 assembly.

An original game in the spirit of the 1980s defender shooters: its own world, ships,
graphics and music.

## How to play

`RUN"AURORA`, or click the disc on the Disks screen.

| Key               | Action                                       |
| ----------------- | -------------------------------------------- |
| Arrows            | Fly; left and right turn the ship round      |
| `Space` or `Copy` | Fire the laser                               |
| `B`               | Smart bomb: every raider on screen is gone   |
| `H`               | Hyperspace: a jump to anywhere on the planet |
| Joystick          | Flies, fire 1 fires, fire 2 drops a bomb     |

- A raider takes a colonist up to the top of the sky and turns into a fast hunter there.
- Shoot it on the way up and the colonist falls: catch it, then fly low to set it down.
  A colonist dropped from too high does not survive the fall.
- Drifters float along and leave mines behind them.
- The scanner at the top shows the whole planet, centred on the ship.
- A wave ends when its raiders are gone: 100 points for each colonist still alive.
  When every colonist is lost, all the raiders turn into hunters until the colony is
  settled again, every fourth wave.
- A ship every 10 000 points.

## How it looks

- **Raster sky.** The interrupt, six times a frame, sets the colour of pen 0 for the band
  of lines below it: black behind the HUD, then night blue, purple behind the hills and a
  maroon ground. Where two bands meet, their colours alternate line by line. Sprites are
  drawn in XOR over pen 0, so they need no change.
- **Hills.** Drawn by a routine of their own, not through the dot list: each screen keeps
  the camera it drew them with and draws them again there to erase them.
- **Animation.** Every sprite has two frames: the ship's flame flickers, the raiders'
  tendrils sway, the hunters spin, the drifters pulse and the colonists walk.
- **Effects.** Sparks cool from white through their colour to red, the smart bomb's
  flash fades through pink and mauve, the screen shakes when the ship is hit (the
  horizontal sync moves, CRTC R2, so the sky's bands stay in place), and on the title the
  aurora's greens turn round so that the light runs up the curtains.

## Folder

| Path        | What it holds                                                                    |
| ----------- | -------------------------------------------------------------------------------- |
| `disk.json` | Title, tagline and label colour on the Disks screen                              |
| `label.png` | The disc label picture, drawn by `assets/label.ts` from the title                |
| `build.ts`  | Generates the data and the controls, assembles `src/main.asm`, writes the disc   |
| `src/`      | The Z80 source: game, actors, drawing, the raster sky                            |
| `assets/`   | Generators: palette, sprites, music, title picture, label                        |
| `build/`    | Generated assembly (`constants.asm`, `data.asm`, `keys.asm`) and shots, not kept |

The game is built on the shared engine of `disks/lib/asm` (see "The engine" in
`disks/README.md`): the hardware set-up and the interrupt, whose raster hook paints the sky
(`src/sky.asm`), the keyboard and joystick, the two screens with XOR sprites, the text and
the music player. It draws on one screen while the other is shown, 25 times a second.
Moving things are drawn with XOR over the black sky, and each screen keeps a list of what
was drawn on it, so it can be erased the same way before the next drawing.

## Commands

```sh
npx tsx disks/aurora/build.ts          # writes disks/aurora/build/aurora.dsk
npm run play -- aurora wait:25 hold:f:0.3 wait:2 shot:game   # disks/aurora/build/shots/game.png
npm run play -- aurora --profile flip wait:25 hold:f:0.3 wait:2 profile hold:rf:5
npx tsx disks/aurora/assets/label.ts   # redraws label.png after a title change
```
