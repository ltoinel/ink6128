; ---- Screen: tiles, the two screen buffers, sprites -----------------------------
;
; Two screens, at &8000 and &C000: one is shown while the game draws the
; next picture in the other ("back"). The playfield is 20 x 11 tiles of
; 4 bytes x 16 lines; the 24 lines below hold the status panel.

PLAY_W      equ 20              ; tiles
PLAY_H      equ 11
PLAY_LINES  equ 176
PLAY_UNITS  equ 320             ; a byte is 4 units wide, a line 1 unit tall
MASK_PAGE   equ high(mask_table)

; Builds the tables: screen line offsets and sprite masks.
make_tables:
        ld ix,lines
        ld hl,0
        ld b,25
.row:   push bc
        push hl
        ld b,8
.line:  ld (ix+0),l
        ld (ix+1),h
        inc ix
        inc ix
        ld de,&800
        add hl,de
        djnz .line
        pop hl
        ld de,80
        add hl,de
        pop bc
        djnz .row
        ; mask_table[b]: which pixels of the screen byte stay (pen 0 is transparent)
        ld hl,mask_table
.mask:  ld a,l
        and &aa
        ld c,&aa
        jr z,.m1
        ld c,0
.m1:    ld a,l
        and &55
        ld a,&55
        jr z,.m2
        xor a
.m2:    or c
        ld (hl),a
        inc l
        jr nz,.mask
        ret

; HL = A * 80. Uses DE.
mul80:
        ld l,a
        ld h,0
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        ld d,h
        ld e,l
        add hl,hl
        add hl,hl
        add hl,de
        ret

; Address in the back screen of byte E on line A: HL. Uses DE.
screen_addr:
        ld l,a
        ld h,0
        add hl,hl
        ld d,0
        push de
        ld de,lines
        add hl,de
        ld a,(hl)
        inc hl
        ld h,(hl)
        ld l,a
        ld a,(back)
        or h
        ld h,a
        pop de
        add hl,de
        ret

; Address of the tile at column B, row C in the screen (tile_base): DE.
tile_addr:
        ld l,c
        ld h,0
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        ld d,h
        ld e,l
        add hl,hl
        add hl,hl
        add hl,de               ; row * 160: two character rows
        ld a,b
        add a,a
        add a,a
        ld e,a
        ld d,0
        add hl,de
        ld a,(tile_base)
        or h
        ld d,a
        ld e,l
        ret

; Draws tile A at screen address DE. The tiles' bank must be mapped.
draw_tile:
        ld l,a
        ld h,0
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        ld bc,&4000
        add hl,bc
        push de
        call .half
        pop de
        ex de,hl
        ld bc,80
        add hl,bc
        ex de,hl
.half:
        rept 8
        push de
        ldi
        ldi
        ldi
        ldi
        pop de
        ld a,d
        add a,8
        ld d,a
        endr
        ret

; Copies the part of the map shown on screen into scrmap.
copy_screen_map:
        ld a,(scr_y)
        ld b,a
        add a,a
        add a,a
        add a,a
        add a,b
        add a,b
        add a,b                 ; scr_y * 11
        call mul80
        ld a,(scr_x)
        ld b,a
        add a,a
        add a,a
        add a,b                 ; * 5
        add a,a
        add a,a                 ; * 20
        ld e,a
        ld d,0
        add hl,de
        ld de,&4000
        add hl,de
        ld a,RAM_WORLD
        call set_ram
        ld de,scrmap
        ld b,PLAY_H
.row:   push bc
        push hl
        ld bc,PLAY_W
        ldir
        pop hl
        ld bc,MAP_W
        add hl,bc
        pop bc
        djnz .row
        ld a,RAM_MAIN
        jp set_ram

; Draws the whole playfield in the screen whose high byte is A.
draw_playfield:
        ld (tile_base),a
        ld a,RAM_TILES
        call set_ram
        ld hl,scrmap
        ld c,0
.row:   ld b,0
.col:   push bc
        push hl
        ld a,(hl)
        push af
        call tile_addr
        pop af
        call draw_tile
        pop hl
        pop bc
        inc hl
        inc b
        ld a,b
        cp PLAY_W
        jr nz,.col
        inc c
        ld a,c
        cp PLAY_H
        jr nz,.row
        ld a,RAM_MAIN
        jp set_ram

; Draws the screen the player is in, in both screen buffers.
build_screen:
        call copy_screen_map
        ld a,(back)             ; the hidden screen first, then show it
        call draw_playfield
        ld a,(back)
        call show_screen
        ld a,(back)
        xor &40
        ld (back),a
        call draw_playfield
        ld hl,dirty_c0
        ld de,dirty_c0+1
        ld bc,2*PLAY_W*PLAY_H-1
        ld (hl),0
        ldir
        ret

; The dirty map of the back screen: HL.
dirty_map:
        ld hl,dirty_c0
        ld a,(back)
        cp &c0
        ret z
        ld hl,dirty_80
        ret

; Redraws the tiles of the back screen that sprites covered.
restore_dirty:
        ld a,(back)
        ld (tile_base),a
        ld a,RAM_TILES
        call set_ram
        call dirty_map
        ld de,scrmap
        ld c,0
.row:   ld b,0
.col:   ld a,(hl)
        or a
        jr z,.next
        ld (hl),0
        push hl
        push de
        push bc
        ld a,(de)
        push af
        call tile_addr
        pop af
        call draw_tile
        pop bc
        pop de
        pop hl
.next:  inc hl
        inc de
        inc b
        ld a,b
        cp PLAY_W
        jr nz,.col
        inc c
        ld a,c
        cp PLAY_H
        jr nz,.row
        ld a,RAM_MAIN
        jp set_ram

; Shows the back screen from the next frame on, then waits until the old
; one is no longer displayed (and for 25 pictures a second at most).
flip_screens:
        ld a,(back)
        call show_screen
        ld a,(back)
        xor &40
        ld (back),a
        ld a,(frames)
        ld b,a
.vsync: ld a,(frames)
        cp b
        jr z,.vsync
.wait:  ld a,(frames)
        ld hl,last_flip
        sub (hl)
        cp 2
        jr c,.wait
        ld a,(frames)
        ld (last_flip),a
        ret

; ---- Sprites ------------------------------------------------------------------

; Draws sprite HL centred on (BC, DE) in playfield units, clipped to the
; playfield, and marks the tiles it covers as dirty.
draw_sprite:
        ld a,(hl)
        ld (spr_w),a
        ld (spr_stride),a
        inc hl
        ld a,(hl)
        ld (spr_h),a
        inc hl
        ld (spr_src),hl
        ; left byte: (x - 2 * width) / 4
        ld a,(spr_w)
        add a,a
        ld l,a
        ld h,0
        push de
        ld d,b
        ld e,c
        ex de,hl
        or a
        sbc hl,de
        sra h
        rr l
        sra h
        rr l
        ; visible if -width < left < 80
        ld a,h
        inc a
        jr z,.leftneg
        or a
        dec a
        jp nz,.gone             ; far right
        ld a,l
        cp 80
        jp nc,.gone
        ld (spr_x),a
        jr .xright
.leftneg:
        ld a,(spr_w)
        add a,l                 ; width + left
        jp nc,.gone             ; left <= -width
        jp z,.gone
        ld (spr_w),a
        ld a,l
        neg                     ; columns cut off on the left
        ld e,a
        ld d,0
        ld hl,(spr_src)
        add hl,de
        ld (spr_src),hl
        xor a
        ld (spr_x),a
.xright:
        ld a,(spr_x)
        ld b,a
        ld a,(spr_w)
        add a,b
        sub 80
        jr c,.top
        jr z,.top
        ld b,a
        ld a,(spr_w)
        sub b
        ld (spr_w),a
.top:   ; top line: y - height / 2
        pop hl
        ld a,(spr_h)
        srl a
        ld e,a
        ld d,0
        or a
        sbc hl,de
        bit 7,h
        jr z,.ypos
        ; above the playfield: cut lines off
        ld a,(spr_h)
        add a,l
        jp nc,.gone2
        jp z,.gone2
        ld (spr_h),a
        ld a,l
        neg
        ld b,a
        ld hl,(spr_src)
        ld a,(spr_stride)
        ld e,a
        ld d,0
.cut:   add hl,de
        djnz .cut
        ld (spr_src),hl
        xor a
        jr .ybottom
.ypos:  ld a,h
        or a
        jr nz,.gone2
        ld a,l
        cp PLAY_LINES
        jr nc,.gone2
.ybottom:
        ld (spr_y),a
        ld b,a
        ld a,(spr_h)
        add a,b
        sub PLAY_LINES
        jr c,.mark
        jr z,.mark
        ld b,a
        ld a,(spr_h)
        sub b
        ld (spr_h),a
.mark:  call mark_dirty
        ; draw, line by line
        ld a,(spr_x)
        ld e,a
        ld a,(spr_y)
        call screen_addr
        ex de,hl
        ld hl,(spr_src)
        ld a,(spr_h)
        ld ixh,a
.line:  push hl
        push de
        ld a,(spr_w)
        ld ixl,a
.byte:  ld a,(hl)
        or a
        jr z,.skip
        ld c,a
        ld b,MASK_PAGE
        ld a,(bc)
        ex de,hl
        and (hl)
        or c
        ld (hl),a
        ex de,hl
.skip:  inc hl
        inc de
        dec ixl
        jr nz,.byte
        pop de
        pop hl
        ld a,(spr_stride)
        ld c,a
        ld b,0
        add hl,bc
        ld a,d                  ; next screen line
        add a,8
        ld d,a
        and &38
        jr nz,.next
        ld a,e
        add a,80
        ld e,a
        ld a,d
        adc a,&c0
        ld d,a
.next:  dec ixh
        jr nz,.line
        ret
.gone:  pop de
.gone2: ret

; Marks the tiles under the clipped sprite (spr_x, spr_y, spr_w, spr_h).
mark_dirty:
        ld a,(spr_x)
        rrca
        rrca
        and &3f
        ld (mark_x0),a
        ld a,(spr_x)
        ld b,a
        ld a,(spr_w)
        add a,b
        dec a
        rrca
        rrca
        and &3f
        ld (mark_x1),a
        ld a,(spr_y)
        rrca
        rrca
        rrca
        rrca
        and &0f
        ld c,a                  ; first row
        ld a,(spr_y)
        ld b,a
        ld a,(spr_h)
        add a,b
        dec a
        rrca
        rrca
        rrca
        rrca
        and &0f
        sub c
        inc a
        ld b,a                  ; rows
        ld a,c
        add a,a
        add a,a
        add a,c
        add a,a
        add a,a                 ; row * 20
        ld e,a
        ld a,(mark_x0)
        add a,e
        ld e,a
        ld d,0
        call dirty_map
        add hl,de
        ld a,(mark_x0)
        ld c,a
        ld a,(mark_x1)
        sub c
        inc a
        ld c,a                  ; columns
.row:   push hl
        push bc
        ld b,c
.col:   ld (hl),1
        inc hl
        djnz .col
        pop bc
        pop hl
        ld de,PLAY_W
        add hl,de
        djnz .row
        ret

; Fills lines A to A+B-1 of both screens with byte C, between bytes E and
; E+D-1 (a box for messages).
fill_box:
        ld (box_line),a
        ld a,b
        ld (box_lines),a
        ld a,c
        ld (box_fill),a
        ld a,e
        ld (box_x),a
        ld a,d
        ld (box_w),a
        ld a,(back)
        push af
        call .one
        ld a,(back)
        xor &40
        ld (back),a
        call .one
        pop af
        ld (back),a
        ret
.one:   ld a,(box_lines)
        ld b,a
        ld a,(box_line)
.line:  push bc
        push af
        ld a,(box_x)
        ld e,a
        pop af
        push af
        call screen_addr
        ld a,(box_w)
        ld b,a
        ld a,(box_fill)
.byte:  ld (hl),a
        inc hl
        djnz .byte
        pop af
        inc a
        pop bc
        djnz .line
        ret
