; ---- Text: the font, written straight on the screen (not XOR) -----------------
;
; A character is 3 bytes by 7 lines; the font's lit pixels are pen 15, so
; ANDing a byte with a colour (both pixels of one pen) writes it in that pen.

; Writes the text at HL (ASCII, ending with 0) at column B, line C, in colour
; E, on the screen whose high byte is (text_hi). Uses everything but IX, IY.
draw_text:
        ld a,(hl)
        or a
        ret z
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
        jr draw_text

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
        ld l,c
        ld h,0
        add hl,hl
        ld de,line_table
        add hl,de
        ld e,(hl)
        inc hl
        ld a,(hl)
        ld hl,text_hi
        or (hl)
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

; Writes text HL centred on line C, colour E, on the back screen.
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
        ld a,(back_hi)
        ld (text_hi),a
        jp draw_text

; ---- Numbers --------------------------------------------------------------------

; Adds the BCD number DE (4 digits) to the score (6 digits, 3 bytes, most
; significant first), and gives a ship every 10 000 points.
add_score:
        ld hl,score+2
        ld a,(hl)
        add a,e
        daa
        ld (hl),a
        dec hl
        ld a,(hl)
        adc a,d
        daa
        ld (hl),a
        dec hl
        ld a,(hl)
        ld b,a                  ; the ten thousands before
        adc a,0
        daa
        ld (hl),a
        cp b
        jr z,.same
        ld a,(lives)
        cp 9
        jr nc,.same
        inc a
        ld (lives),a
.same:  ld a,1
        ld (hud_dirty),a
        ret

; Writes the BCD bytes at HL (B of them) as digits at DE, then a 0.
bcd_text:
        ld a,(hl)
        rrca
        rrca
        rrca
        rrca
        and &0f
        add a,'0'
        ld (de),a
        inc de
        ld a,(hl)
        and &0f
        add a,'0'
        ld (de),a
        inc de
        inc hl
        djnz bcd_text
        xor a
        ld (de),a
        ret

; Writes number A (0-99) as two digits at DE, then a 0.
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
