; ---- Engine: hardware set-up, interrupts, frames, sound chip, random --------
;
; Part of the game engine of disks/lib/asm (disks/README.md, "The engine").
; Its variables are in hw_vars.asm.
;
; The game defines, before including this file:
;   ENGINE_RASTER  1: each interrupt calls raster_band (the game's), 0: none
;   ENGINE_MUSIC   1: the VSYNC interrupt calls music_tick (music.asm), 0: none
;   palette:       16 Gate Array colours (&40 + hardware colour), pens 0-15
;
; The machine after hw_init: interrupt mode 1 with the engine's handler at
; &0038, mode 0, both ROMs off, the base 64K of RAM, the 16 pens set, a black
; border, the sound chip silent. Nothing of the firmware may be called then.

RAM_MAIN  equ &C0               ; Gate Array RAM configuration 0: the base 64K

; Selects a RAM configuration (A), remembered for the interrupt handler.
; Uses B.
set_ram:
        ld (ram_config),a
        ld b,&7f
        out (c),a
        ret

; Takes the machine over (see above). Call it with interrupts off.
hw_init:
        im 1
        ld a,&c3                ; JP interrupt at &0038
        ld (&0038),a
        ld hl,interrupt
        ld (&0039),hl
        ld bc,&7f8c             ; Gate Array: mode 0, both ROMs off
        out (c),c
        ld a,RAM_MAIN
        call set_ram
        call set_palette
        call sound_off
        ei
        ret

; Sets the 16 pens from palette and a black border. Uses A, BC, E, HL.
set_palette:
        ld hl,palette
        ld e,0
.pen:   ld bc,&7f00             ; Gate Array: select the pen, then its colour
        out (c),e
        ld a,(hl)
        out (c),a
        inc hl
        inc e
        ld a,e
        cp 16
        jr nz,.pen
        ld a,&10                ; the border
        out (c),a
        ld a,&54                ; hardware colour 20: black
        out (c),a
        ret

; Turns every pen and the border black (to draw a screen unseen). Uses A, BC, E.
black_palette:
        ld e,17
        ld bc,&7f00
.pen:   dec e
        out (c),e
        ld a,&54
        out (c),a
        jr nz,.pen
        ret

; Shows the 16K screen whose high address byte is A (&00, &40, &80 or &C0):
; CRTC R12 bits 4-5 select the bank, R13 = 0 starts it at its first byte.
; Uses A, BC.
show_screen:
        rrca
        rrca
        and &30
        ld bc,&bc0c             ; CRTC: select R12,
        out (c),c
        inc b
        out (c),a               ; then write it
        ld bc,&bc0d
        out (c),c
        inc b
        xor a
        out (c),a
        ret

; Interrupt: 300 times a second, every 52 lines. The Gate Array raises one
; every 52 HSYNCs and the first one two lines after the VSYNC starts (CPC 6128
; Gate Array), so the six bands of a frame always start on the same lines.
; (band) counts them: 0 for the one during the VSYNC (bit 0 of PPI port B),
; then 1 to 5. The VSYNC one counts a frame in (frames) and, with
; ENGINE_MUSIC, plays the music with the base RAM paged in.
;
; With ENGINE_RASTER, each one first calls raster_band, the game's routine
; for the band of lines below it (a colour change applies from that line):
; HL points at (band); it may use A, BC and HL and must keep the others.
interrupt:
        push af
        push bc
        push hl
        ld hl,band
        ld b,&f5                ; PPI port B: bit 0 is the VSYNC
        in a,(c)
        rra
        jr nc,.band
        ld (hl),0               ; the VSYNC one starts the count again
        if ENGINE_RASTER
        call raster_band
        endif
        if ENGINE_MUSIC
        push de
        push ix
        push iy
        endif
        ld hl,frames
        inc (hl)
        if ENGINE_MUSIC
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
        pop de
        endif
        jr .done
.band:  inc (hl)
        if ENGINE_RASTER
        call raster_band
        endif
.done:  pop hl
        pop bc
        pop af
        ei
        ret

; Waits for the next frame. Uses A, B.
wait_frame:
        ld a,(frames)
        ld b,a
.wait:  ld a,(frames)
        cp b
        jr z,.wait
        ret

; Waits A frames (1-255). Uses A, B.
wait_frames:
        push af
        call wait_frame
        pop af
        dec a
        jr nz,wait_frames
        ret

; ---- Sound chip ---------------------------------------------------------------

; Writes C to sound chip register A, through PPI port A (&F4) and the PSG's
; BDIR and BC1 on PPI port C (&F6): &C0 selects the register, &80 writes it,
; 0 leaves the PSG inactive (AY-3-8912 datasheet). Uses A, B.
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

; Silences the three voices: mixer (R7) all off, volumes (R8-R10) 0. Uses A, BC.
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

; A pseudo-random byte in A (xorshift on the 16 bits of (seed)). Keeps the
; other registers.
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
