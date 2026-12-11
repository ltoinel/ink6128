; ---- Hardware: memory banks, interrupts, CRTC, keyboard, sound chip ----------

RAM_MAIN  equ &C0               ; the base 64K
RAM_TITLE equ &C4               ; bank 4 at &4000: a copy of the title picture
RAM_BANK  equ &C5               ; bank 5 at &4000: font, icons, maps, music
BANDS_A_FRAME equ 6             ; Gate Array interrupts a frame

; Bank 5 in at &4000, or the master back. Use A, B.
bank_in:
        ld a,RAM_BANK
        jr set_ram
bank_out:
        ld a,RAM_MAIN
        ; falls through

; Selects a RAM configuration (A), remembered for the interrupt handler.
; Uses B.
set_ram:
        ld (ram_config),a
        ld b,&7f
        out (c),a
        ret

hw_init:
        im 1
        ld a,&c3                ; JP interrupt at &0038
        ld (&0038),a
        ld hl,interrupt
        ld (&0039),hl
        ld bc,&7f8c             ; mode 0, both ROMs off
        out (c),c
        ld a,RAM_MAIN
        call set_ram
        call set_palette
        call sound_off
        ei
        ret

; Sets the 16 pens and a black border.
set_palette:
        ld hl,palette
        ld e,0
.pen:   ld bc,&7f00
        out (c),e
        ld a,(hl)
        out (c),a
        inc hl
        inc e
        ld a,e
        cp 16
        jr nz,.pen
        ld a,&10
        out (c),a
        ld a,&54
        out (c),a
        ret

; Turns every pen black (to draw a screen unseen).
black_palette:
        ld e,17
        ld bc,&7f00
.pen:   dec e
        out (c),e
        ld a,&54
        out (c),a
        jr nz,.pen
        ret

; Shows the screen whose high address byte is A (&80 or &C0).
show_screen:
        rrca
        rrca
        and &30
        ld bc,&bc0c
        out (c),c
        inc b
        out (c),a
        ld bc,&bc0d
        out (c),c
        inc b
        xor a
        out (c),a
        ret

; Interrupt: 300 times a second, every 52 lines. The one during the vertical
; sync counts a frame and plays the music. The Gate Array raises six a
; frame, so a sixth one since the last frame also counts one: a frame is not
; lost when a long stretch with interrupts off made the handler miss the
; VSYNC (CPC 6128 Gate Array: the request waits until it is taken).
interrupt:
        push af
        push bc
        push hl
        ld hl,band
        ld b,&f5
        in a,(c)
        rra
        jr c,.frame             ; PPI port B bit 0: the VSYNC
        inc (hl)
        ld a,(hl)
        cp BANDS_A_FRAME
        jr c,.done
.frame: ld (hl),0
        push de
        push ix
        push iy
        ld hl,frames
        inc (hl)
        ld a,(ram_config)
        push af
        ld bc,&7f00 + RAM_BANK  ; the music's data
        out (c),c
        call music_tick
        pop af
        ld b,&7f
        out (c),a
        pop iy
        pop ix
        pop de
.done:  pop hl
        pop bc
        pop af
        ei
        ret

; Waits for the next frame.
wait_frame:
        ld a,(frames)
        ld b,a
.wait:  ld a,(frames)
        cp b
        jr z,.wait
        ret

; Waits A frames.
wait_frames:
        push af
        call wait_frame
        pop af
        dec a
        jr nz,wait_frames
        ret

; ---- Keyboard and joystick --------------------------------------------------

; Reads keyboard line A (0-9): its 8 keys, a bit set for each key down.
; Interrupts must be off: the sound chip carries the keyboard.
read_line:
        ld bc,&f40e             ; PSG register 14: the keyboard port
        out (c),c
        ld bc,&f6c0
        out (c),c
        ld bc,&f600
        out (c),c
        ld bc,&f792             ; PPI port A as input
        out (c),c
        ld b,&f6
        or &40
        out (c),a
        ld b,&f4
        in a,(c)
        ld bc,&f782             ; PPI port A as output again
        out (c),c
        ld bc,&f600
        out (c),c
        cpl
        ret

; Reads the ten lines of the keyboard into (keys), and the keys just pressed
; into (keys_new). Uses everything but IX and IY.
read_keys:
        di
        ld hl,keys
        ld de,keys_new
        xor a
.line:  push af
        push hl
        push de
        call read_line
        pop de
        pop hl
        ld c,a
        ld a,(hl)
        cpl
        and c
        ld (de),a
        ld (hl),c
        inc hl
        inc de
        pop af
        inc a
        cp 10
        jr nz,.line
        ei
        ret

; Z clear if key A (line * 8 + bit, as the firmware numbers them) is down.
; Uses A, BC, HL.
key_down:
        ld hl,keys
        jr key_test
; Z clear if key A was pressed since the last read.
key_hit:
        ld hl,keys_new
key_test:
        ld c,a
        rrca
        rrca
        rrca
        and 15
        add a,l
        ld l,a
        adc a,h
        sub l
        ld h,a                  ; HL: the key's line
        ld a,c
        and 7
        ld b,a
        ld a,1
        jr z,.bit
.shift: add a,a
        djnz .shift
.bit:   and (hl)
        ret

INPUT_UP    equ 1
INPUT_DOWN  equ 2
INPUT_LEFT  equ 4
INPUT_RIGHT equ 8
INPUT_FIRE  equ 16
INPUT_NEXT  equ 32              ; the next role

; Reads the keys, then the cursor keys, Space, Copy, Tab and the joystick
; into (input), and what was just pressed into (input_pressed). Joystick
; fire 1 is fire, fire 2 picks the next role (CPC keyboard matrix, line 9:
; bit 5 fire 1, bit 4 fire 2; line 0: up, right, down; line 1: left, Copy).
read_input:
        call read_keys
        ld a,(keys+9)           ; the joystick: directions already in our order
        ld c,a
        and &0f
        bit 5,c
        jr z,.j1
        or INPUT_FIRE
.j1:    bit 4,c
        jr z,.j2
        or INPUT_NEXT
.j2:    ld c,a
        ld a,(keys+0)
        ld e,a
        ld a,(keys+1)
        ld d,a
        bit 0,e
        jr z,.k1
        set 0,c
.k1:    bit 2,e
        jr z,.k2
        set 1,c
.k2:    bit 0,d
        jr z,.k3
        set 2,c
.k3:    bit 1,e
        jr z,.k4
        set 3,c
.k4:    bit 1,d                 ; Copy
        jr z,.k5
        set 4,c
.k5:    ld a,(keys+5)           ; Space
        bit 7,a
        jr z,.k6
        set 4,c
.k6:    ld a,(keys+8)           ; Tab
        bit 4,a
        jr z,.k7
        set 5,c
.k7:    ld a,(input)
        cpl
        and c
        ld (input_pressed),a
        ld a,c
        ld (input),a
        ret

; Waits until fire is released, then pressed.
wait_fire:
        call wait_frame
        call read_input
        ld a,(input)
        and INPUT_FIRE
        jr nz,wait_fire
.press: call wait_frame
        call read_input
        ld a,(input_pressed)
        and INPUT_FIRE
        jr z,.press
        ret

; ---- Sound chip ---------------------------------------------------------------

; Writes C to sound chip register A. Uses B.
psg_write:
        ld b,&f4
        out (c),a
        ld b,&f6
        ld a,&c0
        out (c),a
        xor a
        out (c),a
        ld b,&f4
        out (c),c
        ld b,&f6
        ld a,&80
        out (c),a
        xor a
        out (c),a
        ret

sound_off:
        ld a,7
        ld c,&3f
        call psg_write
        ld a,8
        ld c,0
        call psg_write
        ld a,9
        ld c,0
        call psg_write
        ld a,10
        ld c,0
        jp psg_write
