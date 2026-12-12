; ---- Engine: two screens, XOR sprites and dots, and what was drawn on each ----
;
; Part of the game engine of disks/lib/asm (disks/README.md, "The engine").
; Its variables are in screen_vars.asm; flip needs hw.asm.
;
; The game draws on one 16K mode 0 screen (&8000 or &C000, its high byte in
; (back_hi)) while the other is shown. Moving things are drawn with XOR over
; a background of pen 0, and each drawing is recorded in that screen's lists:
; erase_back plays them again, which erases them all in any order and leaves
; the screen as it was under them (a score line, a message). An update:
;
;         call erase_back         ; what this screen showed two updates ago
;         ...                     ; move, then xor_sprite and xor_dot
;         call flip               ; show it, draw on the other one next
;
; The game defines, before including this file:
;   MAX_SPRITES   sprites a screen's list holds (1-255)
;   MAX_DOTS      dots a screen's list holds
;   FLIP_FRAMES   frames an update lasts at least: 2 for 25 updates a second
;   line_table:   200 words, the offset of each line in a screen (lineTableAsm()
;                 of disks/lib/tables.ts writes it)
;
; A sprite: its width in bytes, its height in lines, then its bytes line by
; line (spritesAsm() of disks/lib/sprites.ts writes them).
;
; Sprite entry of a list: screen address (2), data address (2), bytes drawn
; on a line, bytes in a sprite line, lines. Dot entry: screen address (2),
; byte. Each list starts with its count, a word.

S_ADDR   equ 0
S_DATA   equ 2
S_DRAWN  equ 4
S_WIDTH  equ 5
S_LINES  equ 6
S_SIZE   equ 7
DOT_SIZE equ 3

SCREEN_BYTES equ 80             ; bytes in a line of the screen (CRTC R1 = 40 words)

; The address of line C on the back screen, in HL. Uses A, DE.
line_addr:
        ld l,c
        ld h,0
        add hl,hl
        ld de,line_table
        add hl,de
        ld e,(hl)
        inc hl
        ld a,(hl)
        ld hl,back_hi
        or (hl)
        ld h,a
        ld l,e
        ret

; HL: the same column one line down, on either screen. The CRTC lays a
; character row's 8 lines &800 apart and the rows 80 bytes apart. Uses A.
next_line:
        ld a,h
        add a,8
        ld h,a
        and &38
        ret nz                  ; still in the same character row
        ld a,h
        sub &40                 ; back to the first line of the screen's block
        ld h,a
        ld a,l
        add a,SCREEN_BYTES      ; and on to the next character row
        ld l,a
        ret nc
        inc h
        ret

; Clears both screens (&8000-&FFFF). Uses BC, DE, HL.
clear_screens:
        ld hl,&8000
        ld de,&8001
        ld bc,&7fff
        ld (hl),0
        ldir
        ret

; Empties the lists of both screens (after clear_screens). Uses A, DE, HL.
reset_lists:
        ld hl,0
        ld (sprites0),hl
        ld (sprites1),hl
        ld (dots0),hl
        ld (dots1),hl
        jp select_lists

; Points (sprite_list) and (dot_list) at the back screen's lists. Uses A, DE, HL.
select_lists:
        ld a,(back_hi)
        cp &80
        ld hl,sprites0
        ld de,dots0
        jr z,.set
        ld hl,sprites1
        ld de,dots1
.set:   ld (sprite_list),hl
        ld (dot_list),de
        ret

; XORs sprite DE at screen column B (signed: it may be partly off the left
; or right edge, then only the bytes on the screen are drawn) and line C (it
; must be on the screen), and records it. Does nothing when the list is full
; or the sprite is off the screen. Uses everything but IY.
xor_sprite:
        ld a,(de)
        ld (spr_w),a            ; bytes in a line
        inc de
        ld a,(de)
        ld (spr_h),a
        inc de
        ld a,b
        bit 7,a
        jr nz,.left
        cp SCREEN_BYTES
        ret nc                  ; off the right edge
        ; draw min(width, 80 - x) bytes
        ld h,a
        ld a,SCREEN_BYTES
        sub h
        ld l,a
        ld a,(spr_w)
        cp l
        jr c,.fits
        ld a,l
.fits:  ld (spr_n),a
        jr .place
.left:  ; x < 0: skip -x bytes of each line
        neg
        ld l,a                  ; bytes skipped
        ld a,(spr_w)
        sub l
        ret z
        ret c                   ; all of it off the left edge
        ld (spr_n),a
        ld a,e
        add a,l
        ld e,a
        adc a,d
        sub e
        ld d,a
        ld b,0
.place: push de
        push bc
        call line_addr
        pop bc
        ld a,l
        add a,b
        ld l,a
        adc a,h
        sub l
        ld h,a
        pop de
        ; record: address, data, drawn, width, lines
        ld ix,(sprite_list)
        ld a,(ix+0)
        cp MAX_SPRITES
        ret nc                  ; the list is full: not drawn
        inc (ix+0)
        push hl
        ld l,a
        ld h,0
        ld b,h
        ld c,l
        add hl,hl
        add hl,hl
        add hl,hl
        or a
        sbc hl,bc               ; entry * 7 (S_SIZE)
        inc hl
        inc hl                  ; past the count (a word)
        ld b,ixh
        ld c,ixl
        add hl,bc
        push hl
        pop ix
        pop hl
        ld (ix+S_ADDR),l
        ld (ix+S_ADDR+1),h
        ld (ix+S_DATA),e
        ld (ix+S_DATA+1),d
        ld a,(spr_n)
        ld (ix+S_DRAWN),a
        ld a,(spr_w)
        ld (ix+S_WIDTH),a
        ld a,(spr_h)
        ld (ix+S_LINES),a
        ; falls through: draws it

; XORs the sprite entry IX on the screen. Uses A, BC, DE, HL.
xor_entry:
        ld l,(ix+S_ADDR)
        ld h,(ix+S_ADDR+1)
        ld e,(ix+S_DATA)
        ld d,(ix+S_DATA+1)
        ld b,(ix+S_LINES)
.line:  push bc
        push hl
        push de
        ld b,(ix+S_DRAWN)
.byte:  ld a,(de)
        xor (hl)
        ld (hl),a
        inc de
        inc hl
        djnz .byte
        pop de
        ld a,(ix+S_WIDTH)
        add a,e
        ld e,a
        adc a,d
        sub e
        ld d,a
        pop hl
        call next_line
        pop bc
        djnz .line
        ret

; XORs byte A at screen column B (0-79, nothing drawn beyond) and line C,
; and records it; does nothing when the list is full (a dot not recorded
; could not be erased). Uses everything but IX and IY.
xor_dot:
        ld (dot_byte),a
        ld a,b
        cp SCREEN_BYTES
        ret nc
        ld hl,(dot_list)
        ld e,(hl)
        inc hl
        ld d,(hl)               ; DE: dots in the list
        ld hl,MAX_DOTS-1
        or a
        sbc hl,de
        ret c                   ; full
        push de
        push bc
        call line_addr
        pop bc
        ld a,l
        add a,b
        ld l,a
        adc a,h
        sub l
        ld h,a                  ; HL: the screen byte
        ld a,(dot_byte)
        xor (hl)
        ld (hl),a
        ex de,hl                ; DE: the screen byte
        pop bc                  ; BC: dots in the list
        ld hl,(dot_list)
        inc bc
        ld (hl),c
        inc hl
        ld (hl),b
        dec hl
        dec bc
        push hl                 ; the list
        ld h,b
        ld l,c
        add hl,hl
        add hl,bc               ; dot * 3 (DOT_SIZE)
        pop bc
        add hl,bc
        inc hl
        inc hl                  ; past the count
        ld (hl),e
        inc hl
        ld (hl),d
        inc hl
        ld a,(dot_byte)
        ld (hl),a
        ret

; Erases everything the lists of the back screen hold, and empties them.
; Uses everything but IY.
erase_back:
        call select_lists
        ld ix,(sprite_list)
        ld a,(ix+0)
        ld (ix+0),0
        or a
        jr z,.dots
        ld b,a
        inc ix
        inc ix
.sprite:
        push bc
        call xor_entry
        ld de,S_SIZE
        add ix,de
        pop bc
        djnz .sprite
.dots:  ld hl,(dot_list)
        ld c,(hl)
        inc hl
        ld b,(hl)
        xor a
        ld (hl),a
        dec hl
        ld (hl),a
        inc hl
        inc hl
        ld a,b
        or c
        ret z
.dot:   ld e,(hl)
        inc hl
        ld d,(hl)
        inc hl
        ld a,(de)
        xor (hl)
        ld (de),a
        inc hl
        dec bc
        ld a,b
        or c
        jr nz,.dot
        ret

; Shows the back screen once FLIP_FRAMES frames have passed since the last
; flip, and draws on the other one next. Uses A, BC.
flip:
        ld a,(last_flip)
        ld b,a
.wait:  ld a,(frames)
        sub b
        cp FLIP_FRAMES
        jr c,.wait
        ld a,(frames)
        ld (last_flip),a
        ld a,(back_hi)
        call show_screen
        ld a,(back_hi)
        xor &40                 ; &80 <-> &C0
        ld (back_hi),a
        ret

; Fills lines C to C+B-1 of the back screen with pen 0. Uses everything but IX, IY.
clear_lines:
.line:  push bc
        call line_addr
        ld d,h
        ld e,l
        inc de
        ld (hl),0
        ld bc,SCREEN_BYTES-1
        ldir
        pop bc
        inc c
        djnz .line
        ret
