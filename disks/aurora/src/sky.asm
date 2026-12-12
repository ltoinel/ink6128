; ---- The raster sky and the shaking screen -------------------------------------
;
; raster_band is the engine's raster hook (ENGINE_RASTER, disks/lib/asm/hw.asm):
; the interrupt calls it for each band of 52 lines, HL pointing at (band).

; Pen 0 for band (band): the flash colour while a smart bomb goes off, else
; the sky's colour for that band, its first lines alternating with the band
; above so that the colours blend; nothing outside a game. Uses A, BC, HL.
raster_band:
        ld a,(raster_on)
        or a
        ret z
        ld a,(hl)
        cp SKY_LATE_BAND
        jr nz,.now
        ; this band starts on line 28, inside the HUD: wait until the line
        ; under it (4 µs a turn of DJNZ, 64 µs a line)
        ld b,SKY_LATE_WAIT
.wait:  djnz .wait
.now:   ld c,a
        ld b,0
        ld hl,sky_colours
        add hl,bc
        ld a,(sky_flash)
        or a
        jr z,.blend
        ld a,c
        cp SKY_LATE_BAND
        ld a,(hl)
        jr c,.pen               ; the HUD bands stay as they are
        ld a,(sky_flash)
        jr .pen
.blend: ld a,c
        cp SKY_BLEND_FIRST
        ld a,(hl)
        jr c,.pen
        dec hl
        ld h,(hl)               ; H: the band above's colour
        ld l,a                  ; L: this band's colour
        ld bc,&7f00             ; Gate Array: select pen 0
        out (c),c
        ld a,SKY_BLEND_PAIRS
.pair:  out (c),l               ; a line of this band's colour,
        call .line
        out (c),h               ; a line of the one above
        call .line
        dec a
        jr nz,.pair
        out (c),l
        ret
.pen:   ld bc,&7f00             ; Gate Array: select pen 0, then its colour
        out (c),c
        out (c),a
        ret
; About one line (64 µs) with the call: B is kept.
.line:  push bc
        ld b,SKY_LINE_TURNS
.turn:  djnz .turn
        pop bc
        ret

; While (shake) counts down, moves the picture a character left and right on
; each flip by moving the horizontal sync (CRTC R2): the vertical timing,
; and with it the raster sky, stays as it is.
shake_screen:
        ld a,(shake)
        or a
        ret z
        dec a
        ld (shake),a
        ld e,HSYNC_POS
        jr z,.set               ; the last one puts it back
        and 1
        add a,a
        dec a                   ; -1 or +1
        add a,e
        ld e,a
.set:   ld bc,&bc02             ; CRTC: select R2,
        out (c),c
        inc b
        out (c),e               ; then write it
        ret
