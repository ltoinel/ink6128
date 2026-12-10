; ---- Text: the font, written straight on the screen (not masked) ---------------
;
; A character is 3 bytes by 7 lines; the font's lit pixels are pen 15, so
; ANDing a byte with a colour (both pixels of one pen) writes it in that pen.

; Writes the text at HL (ASCII, ending with 0) at column B, line C, in colour
; E, on the screen whose high byte is (text_hi). The font is in bank 5.
; Uses everything but IX, IY.
draw_text:
        push bc
        call bank_in
        pop bc
.char:  ld a,(hl)
        or a
        jp z,bank_out
        inc hl
        push hl
        push bc
        push de
        call draw_char
        pop de
        pop bc
        pop hl
        inc b
        inc b
        inc b
        jr .char

; Writes character A at column B, line C, in colour E. Uses everything but IX, IY.
draw_char:
        sub FONT_FIRST
        jr nc,.code
        xor a
.code:  cp FONT_COUNT
        jr c,.ok
        xor a
.ok:    ld l,a
        ld h,0
        ld d,h
        push de
        ld e,l
        ld d,h
        add hl,hl
        add hl,hl
        add hl,de               ; * 5
        add hl,hl
        add hl,hl               ; * 20
        add hl,de               ; * 21
        ld de,font
        add hl,de
        pop de                  ; E: the colour
        ex de,hl                ; DE: the glyph, L: the colour
        ld a,l
        ld (text_colour),a
        ld a,7
.line:  push af
        push bc
        push de
        ; the screen address of line C, column B, on (text_hi)
        ld h,line_lo / 256
        ld l,c
        ld a,(hl)
        inc h
        ld h,(hl)
        ld e,a
        ld a,(text_hi)
        or h
        ld h,a
        ld a,e
        add a,b
        ld l,a
        adc a,h
        sub l
        ld h,a
        pop de
        ld a,(text_colour)
        ld c,a
        ld b,3
.byte:  ld a,(de)
        and c
        ld (hl),a
        inc de
        inc hl
        djnz .byte
        pop bc
        inc c
        pop af
        dec a
        jr nz,.line
        ret

; Writes text HL at B, C, colour E, on both screens.
text_both:
        ld a,&80
        ld (text_hi),a
        push hl
        push bc
        push de
        call draw_text
        pop de
        pop bc
        pop hl
        ld a,&c0
        ld (text_hi),a
        jp draw_text

; Writes text HL at B, C, colour E, on the back screen.
text_back:
        ld a,(back_hi)
        ld (text_hi),a
        jp draw_text

; Writes text HL centred on line C, colour E, on the screen (text_hi).
text_centred:
        push hl
        ld b,0
.len:   ld a,(hl)
        or a
        jr z,.done
        inc hl
        inc b
        jr .len
.done:  pop hl
        ld a,b
        add a,a
        add a,b                 ; 3 bytes a character
        ld b,a
        ld a,80
        sub b
        srl a
        ld b,a
        jp draw_text

; ---- Numbers --------------------------------------------------------------------

; Writes number A (0-99) as two digits at DE, then a 0. Returns DE past
; the digits (on the 0). Uses A, B.
two_digits:
        ld b,'0'-1
.tens:  inc b
        sub 10
        jr nc,.tens
        add a,10+'0'
        ex de,hl
        ld (hl),b
        inc hl
        ld (hl),a
        inc hl
        ld (hl),0
        ex de,hl
        ret

; Copies the text at HL to DE, without its 0; DE ends past it. Uses A.
copy_text:
        ld a,(hl)
        or a
        ret z
        ld (de),a
        inc hl
        inc de
        jr copy_text
