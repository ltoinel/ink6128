# BASIC examples

Short Locomotive BASIC 1.1 programs to learn from, for the Amstrad CPC 6128. The BASIC
editor of Ink6128 lists them under **Examples**: open one, read it, change it, then press
**Start** to run it on the CPC. They are plain text, so you can also type them in on a real
machine.

## The examples

From the first steps to small games:

| File                    | What it shows                                                     |
| ----------------------- | ----------------------------------------------------------------- |
| `hello-colours.bas`     | `PRINT`, `INK`, `PEN`, `PAPER`, `BORDER` and `LOCATE`             |
| `screen-modes.bas`      | The three screen modes: columns, pens and pixels                  |
| `colour-palette.bas`    | The 27 colours, flashing inks and `SPEED INK`                     |
| `times-tables.bas`      | `INPUT`, `FOR...NEXT`, `PRINT USING` and arithmetic               |
| `string-fun.bas`        | String functions, Caesar's code and palindromes                   |
| `guess-the-number.bas`  | A game: `RND`, `INPUT` and `WHILE...WEND`                         |
| `line-art.bas`          | `MOVE`, `DRAW` and `DRAWR`: string art, a spiral, a star          |
| `circles-and-fills.bas` | Circles from `SIN` and `COS`, `DEF FN`, `FILL` and `TEST`         |
| `function-plotter.bas`  | `ORIGIN`, `DEF FN` and `ON...GOSUB` to plot curves                |
| `bouncing-ball.bas`     | `SYMBOL`, `TAG` and `FRAME` for smooth movement, with `SOUND`     |
| `star-field.bas`        | Arrays (`DIM`) and `PLOT`: flying through the stars               |
| `music-box.bas`         | A tune in `DATA`, `READ`, `RESTORE` and a volume envelope (`ENV`) |
| `sound-effects.bas`     | `ENV`, `ENT` and noise: laser, explosion, siren, bell, jump       |
| `keys-and-joystick.bas` | `INKEY`, `JOY` and `BIN$`: move a face around                     |
| `clock-and-timers.bas`  | `EVERY`, `AFTER`, `REMAIN` and `TIME`                             |
| `bar-chart.bas`         | `DATA`, `RESTORE`, `GOSUB` and `TAG` to draw a chart              |
| `snake.bas`             | A game: arrays as a grid and a snake that grows                   |
| `meteor-dodge.bas`      | A game: scrolling, `EVERY` and `COPYCHR$` to see what you hit     |

## Adding an example

1. Write `basic/<name>.bas`, its name in lower case words joined by hyphens
   (`my-example.bas`). Number every line, as you would type it on the CPC.
2. Start it with `REM` lines: the first gives the title the editor shows, the next ones
   (up to an empty `REM`) say what it shows. Comments are in English.
3. Keep it under 100 lines, readable and original: it is teaching material.
4. Run `npm test -- basic-examples`: the test checks the name, the header and the length,
   then runs the program on the emulated CPC 6128, pressing some keys, and fails on any
   BASIC error. `npx tsx scripts/run-basic.ts basic/<name>.bas` saves screenshots of it
   in `basic/build/shots/` to check what it draws.
5. Add it to the table above. `npm run basic` (run by `npm run dev` and `npm run build`)
   copies it into `public/basic/` and lists it in `index.json` for the editor.

The name it gets on the CPC's disc is made from the file name: letters and digits, cut to
eight, in capitals (`meteor-dodge.bas` becomes `METEORDO.BAS`). Two examples must not end
up with the same name; the test checks that too.
