; ---- Text: 6 x 8 characters drawn in two colours ---------------------------------
;
; Text is a list of font indexes ending with 255. A character is 3 bytes
; (6 pixels) wide and 8 lines tall.

; Sets the text colours: pen A on paper C.
text_colour:
        ld b,a
        ld hl,text_pairs
        ld d,c
        ld e,c
        call .pair              ; paper paper
        ld d,c
        ld e,b
        call .pair              ; paper pen
        ld d,b
        ld e,c
        call .pair              ; pen paper
        ld d,b
        ld e,b
.pair:  push hl
        ld hl,pen_left
        ld a,e
        add a,l
        ld l,a
        ld a,h
        adc a,0
        ld h,a
        ld a,(hl)
        srl a                   ; the right pixel's bits are the left one's, shifted
        push af
        ld hl,pen_left
        ld a,d
        add a,l
        ld l,a
        ld a,h
        adc a,0
        ld h,a
        pop af
        or (hl)
        pop hl
        ld (hl),a
        inc hl
        ret

; Next screen line after DE. Keeps B and C.
next_line_de:
        ld a,d
        add a,8
        ld d,a
        and &38
        ret nz
        ld a,e
        add a,80
        ld e,a
        ld a,d
        adc a,&c0
        ld d,a
        ret

; Draws character A at screen address DE.
draw_char:
        ld l,a
        ld h,0
        ld b,h
        ld c,l
        add hl,hl
        add hl,hl
        add hl,hl
        or a
        sbc hl,bc               ; * 7
        ld bc,font
        add hl,bc
        ld b,7
.row:   ld a,(hl)
        inc hl
        push hl
        push de
        ld c,a
        call .pair
        ld (de),a
        inc de
        call .pair
        ld (de),a
        inc de
        call .pair
        ld (de),a
        pop de
        call next_line_de
        pop hl
        djnz .row
        ld a,(text_pairs)
        ld (de),a
        inc de
        ld (de),a
        inc de
        ld (de),a
        ret
.pair:  xor a                   ; the two top bits of C pick the byte
        rl c
        rla
        rl c
        rla
        ld hl,text_pairs
        add a,l
        ld l,a
        ld a,(hl)
        ret

; Draws text HL at screen address DE.
draw_text:
        ld a,(hl)
        cp 255
        ret z
        push hl
        push de
        call draw_char
        pop de
        pop hl
        inc hl
        inc de
        inc de
        inc de
        jr draw_text

; Draws text HL in the back screen at byte B of line C.
print_at:
        push hl
        ld e,b
        ld a,c
        call screen_addr
        ex de,hl
        pop hl
        jr draw_text

; Draws text HL at byte B of line C in both screens.
print_both:
        push hl
        push bc
        call print_at
        ld a,(back)
        xor &40
        ld (back),a
        pop bc
        pop hl
        call print_at
        ld a,(back)
        xor &40
        ld (back),a
        ret

; Width of text HL in bytes: A.
text_width:
        ld b,0
.count: ld a,(hl)
        cp 255
        jr z,.done
        inc hl
        inc b
        jr .count
.done:  ld a,b
        add a,a
        add a,b
        ret

; Draws text HL centred on line C, in both screens.
print_centred:
        push hl
        push bc
        call text_width
        ld b,a
        ld a,80
        sub b
        srl a
        pop bc
        ld b,a
        pop hl
        jr print_both

; Writes the number HL (0-65535) as 5 digits into num_text, without
; leading zeros (spaces instead) unless A is non-zero.
format_number:
        ld (num_zeros),a
        ld ix,num_text
        ld de,10000
        call .digit
        ld de,1000
        call .digit
        ld de,100
        call .digit
        ld de,10
        call .digit
        ld a,l
        add a,CHAR_0
        ld (ix+0),a
        ld (ix+1),255
        ret
.digit: xor a
.sub:   or a
        sbc hl,de
        jr c,.back
        inc a
        jr .sub
.back:  add hl,de
        ld b,a
        ld a,(num_zeros)
        or b
        ld (num_zeros),a
        ld a,b
        jr z,.blank
        add a,CHAR_0
        jr .put
.blank: ld a,CHAR_SPACE
.put:   ld (ix+0),a
        inc ix
        ret
