; ---- Screen: two buffers, a master picture of the level, and what was drawn --
;
; The game draws on one screen (&8000 or &C000) while the other is shown.
; The level's picture without the blobs, the master, lies at &4000, 80 bytes
; a line: the blobs read the ground from it and change it there. A blob is
; drawn with a mask and its rectangle recorded in the back screen's list:
; copying those rectangles back from the master erases them, in any order.
; A change to the ground is copied to the back screen at once and recorded
; for the other one, which gets it when it is the back screen again: the
; shown screen is never written to. The pointer, the last thing drawn, is
; drawn in XOR and erased first.
;
; A sprite's entry: its screen address, its master address, bytes wide,
; lines. A ground change's entry: column byte, line, bytes wide, lines.

R_SIZE  equ 6
P_ENTRY equ 4

; The address of line C on the back screen, in HL. Uses DE.
line_addr:
        ld h,line_lo / 256
        ld l,c
        ld a,(hl)
        inc h
        ld h,(hl)
        ld l,a
        ld a,(back_hi)
        or h
        ld h,a
        ret

; HL: the same column one line down, on either screen. Uses A.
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
        add a,80                ; and on to the next character row
        ld l,a
        ret nc
        inc h
        ret

; The master's byte B (column byte) of line C, in HL. Uses A.
master_addr:
        ld h,MROW_LO / 256
        ld l,c
        ld a,(hl)
        inc h
        ld h,(hl)
        add a,b
        ld l,a
        ret nc
        inc h
        ret

; Clears both screens.
clear_screens:
        ld hl,&8000
        ld de,&8001
        ld bc,&7fff
        ld (hl),0
        ldir
        ret

; Points the list pointers at the back screen's lists, and the pending
; pointer at the other screen's.
select_lists:
        ld a,(back_hi)
        cp &80
        ld hl,rects0
        ld de,pend0
        ld bc,pend1
        jr z,.set
        ld hl,rects1
        ld de,pend1
        ld bc,pend0
.set:   ld (rect_list),hl
        ld (pend_back),de
        ld (pend_other),bc
        ret

; Empties every list (after both screens were drawn whole).
reset_lists:
        ld hl,rects0+2
        ld (rects0),hl
        ld hl,rects1+2
        ld (rects1),hl
        xor a
        ld (pend0),a
        ld (pend1),a
        ld hl,0
        ld (ptr_drawn0),hl
        ld (ptr_drawn1),hl
        call select_lists
        ld hl,(rect_list)
        inc hl
        inc hl
        ld (rect_end),hl
        ld a,MAX_RECTS
        ld (rect_room),a
        ret

; Keeps the end of the back screen's sprite list in its header, for
; erase_back to find when this screen is the back one again.
save_rects:
        ld hl,(rect_list)
        ld de,(rect_end)
        ld (hl),e
        inc hl
        ld (hl),d
        ret

; Copies the rectangle of B column bytes, C lines, D bytes wide and E lines
; high from the master to the back screen. Uses everything but IX and IY.
restore_rect:
        push de
        call master_addr
        push hl
        push bc
        call line_addr
        pop bc
        ld a,l
        add a,b
        ld l,a
        adc a,h
        sub l
        ld h,a
        ex de,hl                ; DE: the screen
        pop hl                  ; HL: the master
        pop bc                  ; B: bytes wide, C: lines
.line:  push bc
        push hl
        push de
        ld c,b
        ld b,0
        ldir
        pop hl                  ; the screen line
        call next_line
        ex de,hl
        pop hl
        ld bc,80
        add hl,bc
        pop bc
        dec c
        jr nz,.line
        ret

; Erases what the back screen shows over the master: the pointer, then the
; sprites' rectangles; then brings the ground changes made while it was shown.
erase_back:
        call select_lists
        call pointer_erase
        ld hl,(rect_list)
        ld e,(hl)
        inc hl
        ld d,(hl)
        inc hl
        ld (rect_end),hl        ; empty from now on
        ld (erase_end),de
        ld a,MAX_RECTS
        ld (rect_room),a
.rect:  ld de,(erase_end)       ; HL: the next entry, up to (erase_end)
        ld a,l
        cp e
        jr nz,.one
        ld a,h
        cp d
        jr z,.pending
.one:   ld e,(hl)
        inc hl
        ld d,(hl)               ; DE: the screen
        inc hl
        ld c,(hl)
        inc hl
        ld b,(hl)               ; BC: the master
        inc hl
        ld a,(hl)               ; the width
        inc hl
        push af
        ld a,(hl)               ; the lines
        inc hl
        ld (erase_next),hl
        ld h,b
        ld l,c
        ld b,a
        ld c,255                ; LDI counts BC down: C keeps it off B
        pop af
        call restore_width
        ld hl,(erase_next)
        jr .rect
.pending:
        ld hl,(pend_back)
        ld a,(hl)
        ld (hl),0
        cp PEND_ALL
        jr z,master_to_back
        or a
        ret z
        inc hl
.pend:  push af
        ld b,(hl)
        inc hl
        ld c,(hl)
        inc hl
        ld d,(hl)
        inc hl
        ld e,(hl)
        inc hl
        push hl
        call restore_rect
        pop hl
        pop af
        dec a
        jr nz,.pend
        ret

; Copies the whole master to the playfield of the back screen.
master_to_back:
        ld bc,0
        ld de,80*256+PLAY_H
        jp restore_rect

; Writes B, C, D, E at entry A of the list at HL (a count, then 4 bytes an
; entry). Uses A, HL.
list_entry:
        push de
        ld e,a
        ld d,0
        ex de,hl
        add hl,hl
        add hl,hl
        inc hl
        add hl,de
        pop de
        ld (hl),b
        inc hl
        ld (hl),c
        inc hl
        ld (hl),d
        inc hl
        ld (hl),e
        ret

; ---- Sprites ----------------------------------------------------------------------
;
; A sprite: its offset from the blob (column, line: signed), then the
; addresses of its two shapes, for an even and an odd first column. A shape:
; bytes wide, lines, then a mask and a byte for each byte of it.

; Draws sprite DE for a blob at column B, line C (its feet), on the back
; screen, and records it. Uses everything but IX and IY.
draw_sprite:
        ld a,(de)
        add a,b
        ld b,a                  ; the first column
        inc de
        ld a,(de)
        add a,c
        ld c,a                  ; the top line
        inc de
        cp PLAY_H
        ret nc                  ; above the top or below the playfield
        ld a,b
        cp PLAY_W
        ret nc
        rra
        jr nc,.even
        inc de
        inc de
.even:  ex de,hl
        ld e,(hl)
        inc hl
        ld d,(hl)               ; DE: the shape
        srl b                   ; the column byte
        ld a,(de)
        ld (spr_w),a
        inc de
        ld a,PLAY_H             ; no lower than the playfield
        sub c
        ex de,hl
        cp (hl)
        jr c,.clip
        ld a,(hl)
.clip:  ld (spr_h),a
        inc hl
        ld (spr_data),hl
        ld hl,rect_room
        ld a,(hl)
        or a
        ret z                   ; the list is full: not drawn
        dec (hl)
        ; DE: the master, at MROW[C] + B
        ld h,MROW_LO / 256
        ld l,c
        ld a,(hl)
        inc h
        ld d,(hl)
        add a,b
        ld e,a
        jr nc,.master
        inc d
.master:
        ; BC: the screen, at line C + B on the back screen
        ld h,line_lo / 256
        ld a,(hl)
        inc h
        ld h,(hl)
        add a,b
        ld c,a
        jr nc,.screen
        inc h
.screen:
        ld a,(back_hi)
        or h
        ld b,a
        ; the entry: screen, master, width, lines
        ld hl,(rect_end)
        ld (hl),c
        inc hl
        ld (hl),b
        inc hl
        ld (hl),e
        inc hl
        ld (hl),d
        inc hl
        ld a,(spr_w)
        ld (hl),a
        inc hl
        ld a,(spr_h)
        ld (hl),a
        inc hl
        ld (rect_end),hl
        ; draw it: the stack walks through the masks and bytes
        ld h,b
        ld l,c
        ld b,a
        ld a,(spr_w)
        di
        ld (saved_sp),sp
        ld sp,(spr_data)
        jp draw_width

; ---- The pointer: drawn last, in XOR, anywhere on the screen ------------------

; XORs pointer shape DE (bytes wide, lines, bytes) at screen address HL.
; Uses A, BC, DE, HL.
xor_shape:
        ld a,(de)
        ld (spr_w),a
        inc de
        ld a,(de)
        inc de
        ld c,a
.line:  push hl
        ld a,(spr_w)
        ld b,a
.byte:  ld a,(de)
        xor (hl)
        ld (hl),a
        inc de
        inc hl
        djnz .byte
        pop hl
        call next_line
        dec c
        jr nz,.line
        ret

; The back screen's record of its pointer: shape, address.
pointer_slot:
        ld a,(back_hi)
        cp &80
        ld hl,ptr_drawn0
        ret z
        ld hl,ptr_drawn1
        ret

; Erases the pointer from the back screen if it shows one.
pointer_erase:
        call pointer_slot
        ld e,(hl)
        inc hl
        ld d,(hl)
        ld a,d
        or e
        ret z
        xor a
        ld (hl),a
        dec hl
        ld (hl),a
        inc hl
        inc hl
        ld a,(hl)
        inc hl
        ld h,(hl)
        ld l,a
        jr xor_shape

; Draws the pointer on the back screen: brackets over a blob, a cross
; elsewhere. Its centre is (ptr_x, ptr_y).
pointer_draw:
        ld de,ptr_cross
        ld a,(hover)
        or a
        jr z,.shape
        ld de,ptr_box
.shape: ld a,(ptr_x)
        sub PTR_HALF
        ld b,a
        rra
        jr nc,.even
        inc de
        inc de
.even:  ex de,hl
        ld e,(hl)
        inc hl
        ld d,(hl)               ; DE: the shape
        ld a,(ptr_y)
        sub PTR_HALF
        ld c,a
        push de
        push bc
        call line_addr
        pop bc
        srl b
        ld a,l
        add a,b
        ld l,a
        adc a,h
        sub l
        ld h,a
        pop de
        push hl
        push de
        call pointer_slot
        pop de
        ld (hl),e
        inc hl
        ld (hl),d
        inc hl
        pop bc
        ld (hl),c
        inc hl
        ld (hl),b
        ld h,b
        ld l,c
        jr xor_shape

; ---- Changes to the ground ------------------------------------------------------
;
; A routine that changes master pixels widens the dirty box round them, then
; calls flush_dirt: the box is copied to the back screen and recorded for
; the other one.

; Empties the dirty box.
clear_dirt:
        ld a,255
        ld (dirt_x0),a
        ld (dirt_y0),a
        xor a
        ld (dirt_x1),a
        ld (dirt_y1),a
        ret

; Widens the dirty box to pixel B (column), line C. Keeps every register but A.
mark_dirt:
        push bc
        srl b
        ld a,(dirt_x0)
        cp b
        jr c,.x1
        ld a,b
        ld (dirt_x0),a
.x1:    ld a,(dirt_x1)
        cp b
        jr nc,.y0
        ld a,b
        ld (dirt_x1),a
.y0:    ld a,(dirt_y0)
        cp c
        jr c,.y1
        ld a,c
        ld (dirt_y0),a
.y1:    ld a,(dirt_y1)
        cp c
        jr nc,.done
        ld a,c
        ld (dirt_y1),a
.done:  pop bc
        ret

; Copies the dirty box to the back screen, records it for the other screen
; and empties it. Uses everything but IX and IY.
flush_dirt:
        ld a,(dirt_y0)
        cp 255
        ret z
        ld c,a
        ld a,(dirt_y1)
        sub c
        inc a
        ld e,a                  ; lines
        ld a,(dirt_x0)
        ld b,a
        ld a,(dirt_x1)
        sub b
        inc a
        ld d,a                  ; bytes
        push bc
        push de
        call restore_rect
        pop de
        pop bc
        call clear_dirt
        ; for the other screen
        ld hl,(pend_other)
        ld a,(hl)
        cp PEND_ALL
        ret z
        cp MAX_PENDING
        jr c,.add
        ld (hl),PEND_ALL        ; too many: it gets the whole master
        ret
.add:   inc (hl)
        jp list_entry

; ---- Flipping ------------------------------------------------------------------

; Shows the back screen once FRAMES_A_UPDATE frames have passed since the last
; flip (16.7 updates a second), and draws on the other one next.
; Counts the frames spent waiting, to measure the free time.
flip:
        ld a,(last_flip)
        ld b,a
.wait:  ld a,(frames)
        sub b
        cp FRAMES_A_UPDATE
        jr nc,.go
        ld hl,(idle)
        inc hl
        ld (idle),hl
        jr .wait
.go:    ld a,(frames)
        ld (last_flip),a
        ld a,(back_hi)
        call show_screen
        ld a,(back_hi)
        xor &40                 ; &80 <-> &C0
        ld (back_hi),a
        ret

; Fills lines C to C+B-1 of the back screen with zero.
clear_lines:
.line:  push bc
        call line_addr
        ld d,h
        ld e,l
        inc de
        ld (hl),0
        ld bc,79
        ldir
        pop bc
        inc c
        djnz .line
        ret
