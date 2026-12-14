; BLOBLINS - guide the jelly blobs from the jar to the pot.
; An original puzzle game for the Amstrad CPC 6128.
;
; Memory: code, data and variables from &0100 to below &4000; the level's
; master picture at &4000 and the game's tables and lists above it, to
; &7FFF; two screens at &8000 and &C000, drawn on in turn; a copy of the
; title picture in bank 4; the font, the icons, the levels' maps and the
; music in bank 5, switched in at &4000 only to read them (RAM_BANK). The
; firmware is not used.
;
; BLOBLINS.BAS shows the screen at &4000 and loads the title picture
; there, the font, icons, maps and music into bank 5, and this program into
; bank 6 at &4000; it calls it there, and the first bytes copy the rest
; down to &0100.

        include "constants.asm"

; ---- The screen ----------------------------------------------------------------
PLAY_W         equ 160          ; the playfield: pixels
PLAY_H         equ 160          ; and lines
HUD_LINE       equ 160          ; the line under it
STATUS_X       equ 5            ; "OUT 00 SAVED 00/00 0:00"
STATUS_Y       equ 162
BAR_TOP        equ 170          ; the bar: a button every 6 bytes
BAR_X          equ 4
BUTTON_W       equ 6
BUTTONS        equ 12
DIGITS_Y       equ 171
ICON_Y         equ 179
ICON_H         equ 16
MARK_Y         equ 196
MARK_H         equ 3
BUTTON_SLOWER  equ 0
BUTTON_FASTER  equ 1
BUTTON_ROLES   equ 2            ; 2-8: the roles in ROLE_ order
BUTTON_PAUSE   equ 9
BUTTON_FAST    equ 10
BUTTON_NUKE    equ 11
TITLE_LEVEL_LINE equ 177
TITLE_KEYS_LINE equ 185
TITLE_CODE_LINE equ 193
; The level's card, by screen line: a text line is 7 lines high.
CARD_NAME_Y    equ 4
CARD_RULE1_Y   equ 14           ; thin lines across the card
CARD_STATS_Y   equ 18
CARD_LINE_STEP equ 9
CARD_ICON_Y    equ 38           ; the roles' icons, ICON_H lines
CARD_ICON_X    equ 7
CARD_ICON_STEP equ 10           ; bytes from one icon to the next
CARD_DIGIT_Y   equ 57           ; the role's key under its icon
CARD_COUNT_Y   equ 66           ; how many the level gives
CARD_RULE2_Y   equ 76
CARD_KEYS_Y    equ 80           ; the controls, a line each
CARD_KEY_X     equ 6
CARD_ACTION_X  equ 40
CARD_RULE3_Y   equ 147
CARD_CODE_Y    equ 152          ; the code on the left, "PRESS FIRE" on the right
CARD_CODE_X    equ 6
CARD_FIRE_X    equ 44
CARD_RULE_X    equ 4            ; the rules leave this many bytes on each side
CARD_SCENE_FROM equ 118         ; lines of the title picture's hill
CARD_SCENE_Y   equ 166          ; shown at the bottom of the card
CARD_SCENE_LINES equ 34
RESULT_TOP     equ 36
RESULT_LINES   equ 80

; ---- Memory above the code ----------------------------------------------------
MASTER         equ &4000        ; 80 bytes x PLAY_H lines
MROW_LO        equ &7200        ; the master's line addresses: low bytes
MROW_HI        equ &7300        ; and high bytes (page aligned)
CELLS          equ &8000        ; the map, unpacked while the level is built
MAP_COLS       equ 40           ; a cell is 4 pixels by 4 lines
MAP_ROWS       equ 40
MAP_CELLS      equ MAP_COLS*MAP_ROWS
MAX_RECTS      equ 100          ; sprites drawn on a screen
MAX_PENDING    equ 40           ; ground changes waiting for the other screen
PEND_ALL       equ 255          ; too many: it gets the whole master
REPLAY_ENTRIES equ 128

; ---- Blobs ------------------------------------------------------------------------
MAX_BLOBS      equ 40
BLOB_HEIGHT    equ 6
X_MIN          equ 3            ; the playfield's sides are walls
X_MAX          equ PLAY_W-4
STEP_UP        equ 3            ; lines a walker steps up; higher is a wall
STEP_DOWN      equ 3            ; lines it steps down; lower, it falls
SPLAT_FALL     equ 52           ; a fall of this many lines splats a blob
BUBBLE_OPEN    equ 10           ; lines a bubble blob falls before its bubble opens
BOUNCE_REACH   equ 5            ; a walker turns this close to a bouncer
BOUNCE_HEIGHT  equ 6
HOME_BELOW     equ 2            ; where the pot takes a blob in, round its door
HOME_ABOVE     equ 4
HOME_TIME      equ 8
SPLAT_TIME     equ 10
FIZZ_TIME      equ 12
MELT_EVERY     equ 4            ; updates a line (a power of two)
MELT_LEFT      equ 3
MELT_WIDTH     equ 6
SQUEEZE_EVERY  equ 4            ; updates a column (a power of two)
SQUEEZE_RIGHT  equ 2
SQUEEZE_LEFT   equ -2
SQUEEZE_HEIGHT equ 7
SQUEEZE_AIR    equ 4            ; columns of air before a squeezer walks on
BRIDGE_MIN     equ 3            ; a bridge is at least this long
BRIDGE_MAX     equ 36
SPLIT_STEP     equ 17           ; about a second for each number of the count
SPLIT_TIME     equ 3*SPLIT_STEP
MAX_BOUNCERS   equ 8
MAX_PARTICLES  equ 8
HALF_SPEED     equ 1
HALF_JUMP      equ 3
HALF_LIFE      equ 20
HALF_TOP       equ 4
RELEASE_FAST   equ 4            ; updates between drops at rate 99
FIRST_DROP     equ 20
END_WAIT       equ 17
FRAMES_A_UPDATE equ 3           ; 50 / 3: 16.7 updates a second, steady with 40 blobs
FRAMES_A_SECOND equ 50
FAST_STEPS     equ 3
NUKE_WINDOW    equ 17           ; press give up again within a second

; ---- Roles --------------------------------------------------------------------
ROLES          equ 7
ROLE_BOUNCER   equ 0
ROLE_STRETCHER equ 1
ROLE_STICKY    equ 2
ROLE_BUBBLE    equ 3
ROLE_MELTER    equ 4
ROLE_SQUEEZER  equ 5
ROLE_SPLITTER  equ 6

; ---- The pointer ----------------------------------------------------------------
PTR_HALF       equ 3
PTR_REACH      equ 3            ; columns from a blob's middle that pick it
PTR_BELOW      equ 2            ; lines under its feet
PTR_ABOVE      equ 9            ; lines over them
PTR_FASTER     equ 5            ; updates held before the pointer goes faster
PTR_FASTEST    equ 12
PTR_START_Y    equ 80
REPLAY_RATE    equ 12

; ---- Keys (line * 8 + bit, CPC keyboard matrix) ---------------------------------
KEY_P          equ 27
KEY_F          equ 53
KEY_ESC        equ 66
KEY_DEL        equ 79
KEY_MINUS      equ 25
KEY_PLUS       equ 28           ; the ; + key
CODE_LENGTH    equ 5

        org &0100
start:
        di
        ld sp,&0100
        call hw_init
        ; the title picture, on the screen at &4000 since the loader: to the
        ; screen at &C000, and a copy in bank 4
        ld hl,&4000
        ld de,&c000
        ld bc,&4000
        ldir
        ld a,&c0
        call show_screen
        ld a,RAM_TITLE
        call set_ram
        ld hl,&c000
        ld de,&4000
        ld bc,&4000
        ldir
        ld a,RAM_MAIN
        call set_ram
        ld hl,&ffff
        ld (replay_buf),hl      ; no moves to replay
        call master_rows
        jp title

        include "hw.asm"
        include "screen.asm"
        include "text.asm"
        include "terrain.asm"
        include "blobs.asm"
        include "game.asm"
        include "music.asm"
        include "sprites.asm"
        include "vars.asm"
code_end:
        include "data.asm"
data_end:
        assert data_end <= MASTER, "the game does not fit below the master"
        assert (drip_masks & 255) == 0, "drip_masks must start a page"

; ---- Bank 5, at &4000 when RAM_BANK is selected ---------------------------------
        org MASTER
bank_start:
        include "bank.asm"
bank_end:
        assert bank_end <= MROW_LO, "bank 5 is full"

; ---- Tables and lists above the master (not on the disc) -------------------------
        org MROW_HI+256
blobs:          ds MAX_BLOBS*B_SIZE
particles:      ds MAX_PARTICLES*P_SIZE
rects0:         ds 2+MAX_RECTS*R_SIZE
rects1:         ds 2+MAX_RECTS*R_SIZE
pend0:          ds 1+MAX_PENDING*P_ENTRY
pend1:          ds 1+MAX_PENDING*P_ENTRY
replay_buf:     ds REPLAY_ENTRIES*5+2
high_end:
        assert high_end <= &8000, "the lists do not fit under the screens"
