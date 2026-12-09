; ---- Hardware: memory banks, interrupts, CRTC, keyboard, sound chip ----------

RAM_MAIN  equ &C0               ; the base 64K
RAM_TITLE equ &C4               ; bank 4 at &4000: a copy of the title picture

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

; Interrupt: 300 times a second; the one during the vertical sync counts a
; frame and plays the music.
interrupt:
        push af
        push bc
        ld b,&f5
        in a,(c)
        rra
        jr nc,.done
        push de
        push hl
        push ix
        push iy
        ld hl,frames
        inc (hl)
        ld a,(ram_config)
        push af
        ld bc,&7f00 + RAM_MAIN
        out (c),c
        call music_tick
        pop af
        ld b,&7f
        out (c),a
        pop iy
        pop ix
        pop hl
        pop de
.done:  pop bc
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

INPUT_UP    equ 1
INPUT_DOWN  equ 2
INPUT_LEFT  equ 4
INPUT_RIGHT equ 8
INPUT_FIRE  equ 16
INPUT_BOMB  equ 32
INPUT_HYPER equ 64

; Reads the cursor keys, Space, Copy, B, H and the joystick into (input),
; and the keys just pressed into (input_pressed). Joystick fire 1 fires,
; fire 2 drops a bomb (CPC keyboard matrix, line 9: bit 5 fire 1, bit 4 fire 2).
read_input:
        di
        xor a
        call read_line
        ld e,a                  ; line 0: up (0), right (1), down (2)
        ld a,1
        call read_line
        ld d,a                  ; line 1: left (0), copy (1)
        ld a,5
        call read_line
        ld h,a                  ; line 5: space (7), H (4)
        ld a,6
        call read_line
        ld l,a                  ; line 6: B (6)
        ld a,9
        call read_line          ; line 9: the joystick
        ei
        ld c,a
        and &0f                 ; directions already in our order
        bit 5,c
        jr z,.j1
        or INPUT_FIRE
.j1:    bit 4,c
        jr z,.j2
        or INPUT_BOMB
.j2:    ld c,a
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
.k4:    bit 1,d
        jr z,.k5
        set 4,c
.k5:    bit 7,h
        jr z,.k6
        set 4,c
.k6:    bit 6,l
        jr z,.k7
        set 5,c
.k7:    bit 4,h
        jr z,.k8
        set 6,c
.k8:    ld a,(input)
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

; ---- Random numbers -----------------------------------------------------------

; A pseudo-random byte in A (xorshift). Keeps the other registers.
random:
        push hl
        ld hl,(seed)
        ld a,h
        rra
        ld a,l
        rra
        xor h
        ld h,a
        ld a,l
        rra
        ld a,h
        rra
        xor l
        ld l,a
        xor h
        ld h,a
        ld (seed),hl
        pop hl
        ret
