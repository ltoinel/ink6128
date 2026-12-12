; AURORA RESCUE - guard the colonists of Aurora from the sky raiders.
; An original side-scrolling shooter for the Amstrad CPC 6128.
;
; Memory: code, data and variables from &0100 to below &4000; a copy of the
; title picture in bank 4; two screens at &8000 and &C000, drawn on in turn.
; The firmware is not used.
;
; Built on the game engine of disks/lib/asm: hardware and interrupts with a
; raster hook (the sky), input, two screens with XOR sprites, text, music.

        include "constants.asm"

; ---- The engine --------------------------------------------------------------------
ENGINE_RASTER  equ 1            ; raster_band paints the sky (sky.asm)
ENGINE_MUSIC   equ 1            ; the title plays a song
FLIP_FRAMES    equ 2            ; 25 updates a second
RAM_TITLE      equ &C4          ; bank 4 at &4000: a copy of the title picture

; ---- The screen ----------------------------------------------------------------
HUD_TEXT       equ 0            ; the score line
SCANNER_TOP    equ 9            ; the scanner: lines 9-29, bytes 8-71
SCANNER_LEFT   equ 8
SCANNER_WIDTH  equ 64
HUD_LINE       equ 30           ; under the HUD
PLAY_TOP       equ 32           ; the playfield below it
MESSAGE_LINE   equ 96
TITLE_TEXT     equ 177
GROUND_Y       equ 190          ; colonists stand on lines 190-196

; ---- The raster sky (hw.asm) ---------------------------------------------------
SKY_LATE_BAND  equ 2            ; the band that starts inside the HUD, on line 28
SKY_LATE_WAIT  equ 50           ; DJNZ turns (4 µs) to wait: about 3 lines, to line 31
SKY_BLEND_FIRST equ 3           ; bands from this one blend with the one above
SKY_BLEND_PAIRS equ 2           ; pairs of alternating lines where two bands meet
SKY_LINE_TURNS equ 12           ; DJNZ turns that, with the call and the OUT, make a line

; ---- Sizes ------------------------------------------------------------------------
SHIP_WIDTH     equ 6
SHIP_HEIGHT    equ 7
ENEMY_WIDTH    equ 5
ENEMY_HEIGHT   equ 8
COLONIST_WIDTH equ 2
COLONIST_HEIGHT equ 7
RAIDER_MIDDLE  equ 16           ; units from a raider's left edge to its middle
DRIFTER_MIDDLE equ 16

MAX_ENEMIES    equ 12
MAX_ACTIVE     equ 8            ; raiders and drifters in the sky at once
MAX_BULLETS    equ 10
MAX_PARTICLES  equ 32
MAX_COLONISTS  equ 8            ; a power of two
MAX_SPRITES    equ 32
MAX_DOTS       equ 120
NO_TERRAIN     equ &FFFF         ; no hills drawn on that screen

; ---- The ship -----------------------------------------------------------------------
START_LIVES    equ 3
START_BOMBS    equ 3
THRUST         equ 5            ; units per update, per update
MAX_SPEED      equ 40           ; units per update: 5 bytes
SHIP_CLIMB     equ 3
SHIP_TOP       equ PLAY_TOP+1
SHIP_BOTTOM    equ GROUND_Y-SHIP_HEIGHT+3
SHIP_START_Y   equ 100
LEAD_RIGHT     equ 14           ; the ship's column facing right
LEAD_LEFT      equ 80-14-SHIP_WIDTH
LEAD_STEP      equ 3
SAFE_TIME      equ 50           ; updates without harm after it appears
HYPER_SAFE     equ 12
SHIP_DEATH     equ 40
LASER_RELOAD   equ 4
LASER_SHOWN    equ 2
FLASH_TIME     equ 6            ; updates: one colour of flash_colours each

; ---- Raiders ------------------------------------------------------------------------
ENEMY_TOP      equ PLAY_TOP+2
ENEMY_BOTTOM   equ GROUND_Y-ENEMY_HEIGHT
GRAB_Y         equ GROUND_Y-ENEMY_HEIGHT
GRAB_RANGE     equ 12           ; units: over a colonist
RAIDER_CRUISE  equ 60
RAIDER_SPEED   equ 10
RAIDER_DIVE    equ 2
RAIDER_CLIMB   equ &ff          ; -1: slowly up, giving the ship time
RAIDER_FIRE    equ 2            ; in 256, each update
HUNTER_SPEED   equ 22
HUNTER_CLIMB   equ 2
HUNTER_FIRE    equ 6
DRIFTER_SPEED  equ 5
DRIFTER_TURN   equ 30
MINE_EVERY     equ 36
MINE_LIFE      equ 250
SHOT_LIFE      equ 60
SHOT_SPEED     equ 20
ENEMY_SPARKS   equ 10
SPARK_LIFE     equ 8
SPARK_HOT      equ 18           ; life above which a spark is white
SPARK_COOL     equ 6            ; life below which a spark is red
SHAKE_TIME     equ 12           ; flips the screen shakes for when the ship dies
SHIMMER_EVERY  equ 8            ; frames (a power of two) between steps of the title's shimmer
HSYNC_POS      equ 46           ; CRTC R2 as the firmware sets it

SPAWN_FIRST    equ 25
SPAWN_EVERY    equ 70
SPAWN_SOON     equ 20
SPAWN_QUICK    equ 3
WAVE_PAUSE     equ 60
MESSAGE_TIME   equ 45
GAME_OVER_TIME equ 75

; ---- Colonists ----------------------------------------------------------------------
COLONIST_SPEED equ 6
FALL_MAX       equ 4
SAFE_FALL      equ 140          ; a fall from below this line is safe

; ---- Points (BCD) -------------------------------------------------------------------
RAIDER_POINTS  equ &0150
DRIFTER_POINTS equ &0250
CATCH_POINTS   equ &0250
LAND_POINTS    equ &0250

        org &0100
start:
        di
        ld sp,&0100
        call hw_init
        jp title

        ; the engine (disks/lib/asm)
        include "hw.asm"
        include "input.asm"
        include "screen.asm"
        include "text.asm"
        include "music.asm"
        ; the game
        include "sky.asm"
        include "game.asm"
        include "actors.asm"
        include "draw.asm"
        include "vars.asm"
        ; the engine's variables
        include "hw_vars.asm"
        include "input_vars.asm"
        include "keys.asm"      ; the key table of the controls (build.ts)
        include "screen_vars.asm"
        include "text_vars.asm"
        include "music_vars.asm"
code_end:
        include "data.asm"
data_end:
        assert data_end <= &4000, "the game does not fit below &4000"
