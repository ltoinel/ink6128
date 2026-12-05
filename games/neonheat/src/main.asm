; NEON HEAT - a top-down crime game for the Amstrad CPC 6128.
;
; Memory: code and variables from &0100, data from &4000 (bank 1); the
; tiles in bank 4, the map in bank 5, a copy of the title picture in bank
; 6; the two screens at &8000 and &C000. The firmware is not used.

        include "constants.asm"

        org &0100
start:
        di
        ld sp,&0100
        call hw_init
        call make_tables
        jp title_screen

        include "hw.asm"
        include "screen.asm"
        include "text.asm"
        include "entities.asm"
        include "player.asm"
        include "ai.asm"
        include "game.asm"
        include "music.asm"
        include "vars.asm"
code_end:
        assert code_end <= &4000, "the code does not fit below &4000"

        org &4000
        include "data.asm"
data_end:
        assert data_end <= &8000, "the data does not fit below &8000"
