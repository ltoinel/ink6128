; ---- The ground: building the level's picture, reading and changing pixels ----
;
; The master holds the level as the screen shows it, 80 bytes a line, 160
; lines. The pens say what a pixel is (assets/palette.ts): bit 3 set is
; solid, bits 3 and 2 set is hard; the others are air. In a mode 0 byte,
; bit 1 is the left pixel's bit 3 and bit 0 the right one's, so ANDing a
; byte with the pixel's mask (&AA or &55) and with 3 tells whether it is solid.

; ---- Building a level -------------------------------------------------------------

; Draws level (level_ptr) into the master: the cells of its map, each in the
; texture and the shape of its kind, the frosting on the ground's top and
; the bevel of the steel, stars in the sky, the jar and the pot.
build_level:
        call master_rows
        ; an empty sky
        ld hl,MASTER
        ld de,MASTER+1
        ld bc,PLAY_H*80-1
        ld (hl),0
        ldir
        ; the map's cells, unpacked to CELLS
        ld ix,(level_ptr)
        ld l,(ix+L_MAP)
        ld h,(ix+L_MAP+1)
        push hl
        call bank_in            ; the maps are in bank 5
        pop hl
        ld de,CELLS
        ld bc,MAP_CELLS
.unpack:
        ld a,(hl)
        inc hl
        push hl
        ld l,a
        and 15
        inc a                   ; the run
        ld h,a
        ld a,l
        rrca
        rrca
        rrca
        rrca
        and 15                  ; the kind
.put:   ld (de),a
        inc de
        dec bc
        dec h
        jr nz,.put
        pop hl
        ld a,b
        or c
        jr nz,.unpack
        call bank_out
        ; each cell into the master
        ld hl,CELLS
        ld c,0                  ; the row
.cells_row:
        ld b,0                  ; the column
.cell:  ld a,(hl)
        inc hl
        or a
        call nz,draw_cell
        inc b
        ld a,b
        cp MAP_COLS
        jr nz,.cell
        inc c
        ld a,c
        cp MAP_ROWS
        jr nz,.cells_row
        call frost
        call draw_stars
        ; the jar and the pot
        ld ix,(level_ptr)
        ld b,(ix+L_JAR_X)
        ld c,(ix+L_JAR_Y)
        ld de,spr_jar
        call master_sprite
        ld ix,(level_ptr)
        ld b,(ix+L_POT_X)
        ld c,(ix+L_POT_Y)
        ld de,spr_pot
        jp master_sprite

; The master's line addresses, for master_addr and pixel_at.
master_rows:
        ld hl,MASTER
        ld b,0
.row:   push hl
        ex de,hl
        ld h,MROW_LO / 256
        ld l,b
        ld (hl),e
        inc h
        ld (hl),d
        pop hl
        ld de,80
        add hl,de
        inc b
        ld a,b
        cp PLAY_H
        jr nz,.row
        ret

; Draws a cell of kind A at column B, row C of the map. Keeps BC, HL.
draw_cell:
        push hl
        push bc
        ; its texture and its shape
        add a,a
        ld e,a
        ld d,0
        ld hl,kind_table
        add hl,de
        add hl,de
        ld e,(hl)
        inc hl
        ld d,(hl)               ; DE: the texture, 8 lines of 4 bytes
        inc hl
        ld a,(hl)
        inc hl
        ld h,(hl)
        ld l,a                  ; HL: the shape, 4 lines of 2 masks
        ld (cell_shape),hl
        ; the texture's byte for this column: (column & 1) * 2
        ld a,b
        and 1
        add a,a
        add a,e
        ld e,a
        adc a,d
        sub e
        ld d,a
        ld (cell_texture),de
        ; the master's address of its first line: row * 4, column * 2
        ld a,c
        add a,a
        add a,a
        ld c,a
        sla b
        ld e,4                  ; lines
.line:  push bc
        push de
        call master_addr        ; HL: the master
        ; the texture's line: (line & 7) * 4
        ld a,c
        and 7
        add a,a
        add a,a
        ld de,(cell_texture)
        add a,e
        ld e,a
        adc a,d
        sub e
        ld d,a
        ex de,hl                ; HL: texture, DE: master
        ld bc,(cell_shape)
        ld a,(bc)
        and (hl)
        ld (de),a
        inc bc
        inc hl
        inc de
        ld a,(bc)
        and (hl)
        ld (de),a
        inc bc
        ld (cell_shape),bc
        pop de
        pop bc
        inc c
        dec e
        jr nz,.line
        pop bc
        pop hl
        ret

; Hangs the frosting just put on the byte at HL (its pixels E) down into the
; earth under it: line by line, the earth under the last line turns light
; where the next of drip_masks lets it (a byte a column, repeated every
; DRIP_COLUMNS bytes; the master is 16-byte aligned, so L gives the column):
; a second line all along, then drips. Earth and frosting are both soft
; ground, so the blobs read the ground as before. Keeps BC, DE, HL.
drip_down:
        push bc
        push de
        push hl
        ld a,l
        and DRIP_COLUMNS-1
        ld c,a                  ; C: the mask's place in drip_masks' page
        ld b,DRIP_PASSES
.line:  push bc
        ld bc,80
        add hl,bc               ; a line down
        pop bc
        ld a,h
        cp MROW_LO / 256        ; under the master's last line
        jr nc,.end
        push hl
        ld l,(hl)
        ld h,T_EARTH / 256
        ld a,(hl)               ; the byte's earth pixels
        and e                   ; under the frosting
        ld e,a
        ld l,c
        ld h,drip_masks / 256
        ld a,(hl)               ; the line's mask for the column
        and e
        pop hl
        jr z,.end
        ld e,a                  ; the pixels turning light
        cpl
        and (hl)
        ld d,a
        ld a,FROST_BYTE
        and e
        or d
        ld (hl),a
        ld a,c
        add a,DRIP_COLUMNS
        ld c,a
        djnz .line
.end:   pop hl
        pop de
        pop bc
        ret

; The frosting and the bevel: earth with air above it turns light, steel
; with air above it light and with air below it dark. Each byte is looked
; at with the bytes above and below it, through the pixel tables.
frost:
        ld hl,MASTER+80         ; from the second line
        ld bc,(PLAY_H-2)*80
.byte:  push bc
        ld a,(hl)
        or a
        jr z,.next              ; air
        ld c,a                  ; C: the byte
        ld de,-80
        ex de,hl
        add hl,de
        ld a,(hl)               ; the byte above
        ex de,hl
        ld d,T_SOLID / 256
        ld e,a
        ld a,(de)
        cpl
        ld b,a                  ; B: the pixels with air above
        ld d,T_EARTH / 256
        ld e,c
        ld a,(de)
        and b                   ; earth under air
        jr z,.steel
        ld e,a
        cpl
        and c
        ld c,a
        ld a,FROST_BYTE
        and e
        or c
        ld c,a
        call drip_down
.steel: ld d,T_HARD / 256
        ld e,c
        ld a,(de)
        and b                   ; steel under air
        jr z,.under
        ld e,a
        cpl
        and c
        ld c,a
        ld a,STEEL_TOP_BYTE
        and e
        or c
        ld c,a
.under: push hl
        ld de,80
        add hl,de
        ld a,(hl)               ; the byte below
        pop hl
        ld d,T_SOLID / 256
        ld e,a
        ld a,(de)
        cpl
        ld b,a                  ; B: the pixels with air below
        ld d,T_HARD / 256
        ld e,c
        ld a,(de)
        and b
        jr z,.store
        ld e,a
        cpl
        and c
        ld c,a
        ld a,STEEL_BOTTOM_BYTE
        and e
        or c
        ld c,a
.store: ld (hl),c
.next:  inc hl
        pop bc
        dec bc
        ld a,b
        or c
        jr nz,.byte
        ret

; Sprinkles the stars of star_table over the sky: only on bytes of air.
draw_stars:
        ld ix,star_table
        ld b,STAR_COUNT
.star:  push bc
        ld b,(ix+0)
        ld c,(ix+1)
        call master_addr
        ld a,(hl)
        or a
        jr nz,.skip
        ld a,(ix+2)
        ld (hl),a
.skip:  inc ix
        inc ix
        inc ix
        pop bc
        djnz .star
        ret

; Draws sprite DE (offsets and shapes as draw_sprite reads them) into the
; master at column B, line C. Uses everything but IY.
master_sprite:
        ld a,(de)
        add a,b
        ld b,a
        inc de
        ld a,(de)
        add a,c
        ld c,a
        inc de
        ld a,b
        rra
        jr nc,.even
        inc de
        inc de
.even:  ex de,hl
        ld e,(hl)
        inc hl
        ld d,(hl)
        srl b
        ld a,(de)
        ld (spr_w),a
        inc de
        ld a,(de)
        inc de
        ld (spr_h),a
.line:  push bc
        call master_addr
        ld a,(spr_w)
        ld b,a
.byte:  ld a,(de)
        and (hl)
        inc de
        ex de,hl
        or (hl)
        ex de,hl
        inc de
        ld (hl),a
        inc hl
        djnz .byte
        pop bc
        inc c
        ld a,(spr_h)
        dec a
        ld (spr_h),a
        jr nz,.line
        ret

; Copies the master to the playfield of both screens.
master_to_screens:
        ld a,(back_hi)
        push af
        ld a,&80
        ld (back_hi),a
        call master_to_back
        ld a,&c0
        ld (back_hi),a
        call master_to_back
        pop af
        ld (back_hi),a
        ret

; ---- Reading pixels -----------------------------------------------------------------

; The master byte of pixel B (column 0-159), line C (0-159): A the byte, HL
; its address, D the pixel's mask (&AA left, &55 right). Keeps BC, E.
pixel_at:
        ld h,MROW_LO / 256
        ld l,c
        ld a,(hl)
        inc h
        ld h,(hl)
        ld l,a
        ld a,b
        srl a
        ld d,&aa
        jr nc,.left
        ld d,&55
.left:  add a,l
        ld l,a
        jr nc,.same
        inc h
.same:  ld a,(hl)
        ret

; NZ if pixel B, C is solid; below the playfield is air. Uses A, D, HL.
solid_at:
        ld a,c
        cp PLAY_H
        jr nc,.air
        call pixel_at
        and d
        and 3                   ; bit 3 of the pen: solid
        ret
.air:   xor a
        ret

; Z if pixel B, C is hot syrup (pen 7). Uses A, D, HL.
syrup_at:
        ld a,c
        cp PLAY_H
        jr nc,.no
        call pixel_at
        and d
        ld l,a
        ld a,SYRUP_BYTE
        and d
        cp l
        ret
.no:    or 1
        ret

; ---- Changing pixels ----------------------------------------------------------------

; Melts pixel B, C if it is soft ground: A is 0 for air, 1 for soft ground
; (now air), 2 for hard ground. Widens the dirty box. Keeps BC.
dig:
        ld a,c
        cp PLAY_H
        jr nc,.air
        ld a,b
        cp PLAY_W
        jr nc,.hard             ; outside the sides: as steel
        call pixel_at
        ld e,a
        push hl
        ld h,T_SOFT / 256
        ld l,e
        ld a,(hl)
        and d
        jr nz,.soft
        ld h,T_HARD / 256
        ld a,(hl)
        pop hl
        and d
        jr nz,.hard
.air:   xor a
        ret
.hard:  ld a,2
        ret
.soft:  pop hl
        ld a,d
        cpl
        and e
        ld (hl),a               ; pen 0
        call mark_dirt
        ld a,1
        ret

; Sets pixel B, C to pen byte A's pen (a byte of two pixels of it), whatever
; it was. Widens the dirty box. Keeps BC.
put_pixel:
        ld e,a
        ld a,c
        cp PLAY_H
        ret nc
        call pixel_at           ; keeps E
        ld a,d
        cpl
        and (hl)
        ld (hl),a
        ld a,e
        and d
        or (hl)
        ld (hl),a
        jp mark_dirt

; Lays jelly (the bridge's pen) on pixel B, C if it is not solid. Keeps BC.
put_jelly:
        ld a,c
        cp PLAY_H
        ret nc
        call solid_at
        ret nz
        ld a,BRIDGE_BYTE
        jr put_pixel

; Blasts a hole round pixel B, C: the soft ground in an ellipse (blast_rows:
; line offset and half width for each line) melts. Uses everything but IX, IY.
blast:
        ld hl,blast_rows
        ld e,BLAST_LINES
.row:   push de
        push bc
        ld a,(hl)               ; the line offset
        inc hl
        add a,c
        ld c,a
        ld a,(hl)               ; the half width
        inc hl
        push hl
        ld d,a
        ld a,b
        sub d
        jr nc,.from
        xor a
.from:  ld b,a                  ; the first pixel
        ld a,d
        add a,a
        ld e,a                  ; pixels
.px:    push de
        call dig
        pop de
        inc b
        ld a,b
        cp PLAY_W
        jr nc,.done
        dec e
        jr nz,.px
.done:  pop hl
        pop bc
        pop de
        dec e
        jr nz,.row
        jp flush_dirt
