; ---- Engine: keyboard and joystick ----------------------------------------------
;
; Part of the game engine of disks/lib/asm (disks/README.md, "The engine").
; Its variables are in input_vars.asm; wait_input needs hw.asm.
;
; The game names its controls in its build.ts, with the keys of each one
; (disks/lib/input.ts): inputConstants() gives INPUT_<NAME>, a bit of (input)
; for each control, and keyTableAsm() writes key_table, to include with the
; game's variables (read_input writes in it). A key table entry for each
; keyboard line the game uses (KEY_ENTRY bytes):
;
;   db &40 + line               ; PPI port C: the line, the PSG in read mode
;   db &FF                      ; the keys read_input read, a bit clear for a key down
;   db mask                     ; a bit set for each key of the game on that line
;   db c0,c1,c2,c3,c4,c5,c6,c7  ; the controls of each key of the line
;
; and a 0 at the end. Line 9 also carries the first joystick, so a joystick
; is keys like the others.

KEY_KEYS    equ 1               ; offsets in an entry
KEY_MASK    equ 2
KEY_FIRST   equ 3               ; the controls of the line's first key
KEYS_A_LINE equ 8
KEY_ENTRY   equ KEY_FIRST+KEYS_A_LINE

; Reads keyboard line A (0-9): its 8 keys, a bit set for each key down.
; The keyboard is the PSG's port A (register 14), the line is chosen on PPI
; port C bits 0-3 with the PSG in read mode (bit 6). Interrupts must be off:
; the music writes to the PSG too. Uses A, BC.
read_line:
        ld bc,&f40e             ; PSG register 14: the keyboard port
        out (c),c
        ld bc,&f6c0             ; select it,
        out (c),c
        ld bc,&f600             ; then the PSG inactive
        out (c),c
        ld bc,&f792             ; PPI port A as input
        out (c),c
        ld b,&f6
        or &40                  ; the line, PSG in read mode
        out (c),a
        ld b,&f4
        in a,(c)
        ld bc,&f782             ; PPI port A as output again
        out (c),c
        ld bc,&f600
        out (c),c
        cpl
        ret

; Reads the keys of key_table into (input), a bit set for each control held,
; and the controls just pressed since the last call into (input_pressed).
; Interrupts are off only while it reads the lines (under 30 µs a line), so
; a raster interrupt is not late by much. Uses A, BC, DE, HL.
read_input:
        di
        ld bc,&f40e             ; PSG register 14: the keyboard port
        out (c),c
        ld bc,&f6c0             ; select it,
        out (c),c
        ld bc,&f600             ; then the PSG inactive
        out (c),c
        ld bc,&f792             ; PPI port A as input
        out (c),c
        ld hl,key_table
        ld de,KEY_ENTRY-KEY_KEYS
.read:  ld a,(hl)               ; the line, PSG in read mode; 0 at the end
        or a
        jr z,.lines
        inc hl
        ld b,&f6
        out (c),a
        ld b,&f4
        in a,(c)
        ld (hl),a               ; its keys
        add hl,de               ; the next entry
        jr .read
.lines: ld bc,&f782             ; PPI port A as output again
        out (c),c
        ld bc,&f600
        out (c),c
        ei
        ; the controls of the game's keys that are down
        ld hl,key_table
        ld de,KEYS_A_LINE
        ld c,0
.line:  ld a,(hl)
        or a
        jr z,.done
        inc hl
        ld a,(hl)               ; the keys, a bit clear for each key down
        cpl
        inc hl
        and (hl)                ; the game's keys down
        inc hl                  ; HL: the controls of the line's first key
        jr nz,.keys
        add hl,de               ; none: the next line
        jr .line
.keys:  push hl
        ld b,a
.key:   srl b
        jr nc,.up
        ld a,c
        or (hl)
        ld c,a
.up:    inc hl
        inc b
        dec b
        jr nz,.key
        pop hl
        add hl,de
        jr .line
.done:  ld a,(input)
        cpl
        and c
        ld (input_pressed),a
        ld a,c
        ld (input),a
        ret

; Waits until the controls of mask A are all released, then until one of
; them is pressed, reading the input once a frame. Uses everything but IX, IY.
wait_input:
        ld (wait_mask),a
.release:
        call wait_frame
        call read_input
        ld a,(wait_mask)
        ld hl,input
        and (hl)
        jr nz,.release
.press: call wait_frame
        call read_input
        ld a,(wait_mask)
        ld hl,input_pressed
        and (hl)
        jr z,.press
        ret
