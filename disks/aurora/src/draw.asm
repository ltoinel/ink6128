; ---- Drawing the world on the back screen ---------------------------------------
;
; Everything here is drawn with XOR and recorded (the engine's screen.asm), so
; the next erase_world on this screen takes it all away again.

; Erases the hills the back screen shows, then everything its lists hold.
erase_world:
        call terrain_camera
        ld l,(ix+0)
        ld h,(ix+1)
        ld (ix+1),NO_TERRAIN >> 8
        bit 7,h
        call z,terrain_xor      ; NO_TERRAIN: none drawn
        jp erase_back

draw_world:
        call draw_flash
        call draw_stars
        call draw_terrain
        call draw_scanner
        call draw_laser
        call draw_colonists
        call draw_enemies
        call draw_bullets
        call draw_particles
        jp draw_ship

; The smart bomb's flash: the sky lights up and fades through colours (the
; interrupt paints it, band by band).
draw_flash:
        ld a,(flash)
        or a
        jr z,.off
        dec a
        ld (flash),a
        ld c,a
        ld b,0
        ld hl,flash_colours
        add hl,bc
        ld a,(hl)
.off:   ld (sky_flash),a
        ret

; Stars far away: they move at a quarter of the camera's speed.
draw_stars:
        ld hl,(cam_x)
        srl h
        rr l
        srl h
        rr l
        srl h
        rr l
        srl h
        rr l
        srl h
        rr l                    ; a quarter of the camera, in bytes
        ld a,l
        ld (star_shift),a
        ld iy,stars
        ld b,STAR_COUNT
.star:  push bc
        ld a,(iy+0)
        ld hl,star_shift
        sub (hl)
        and 127
        cp 80
        jr nc,.next
        ld b,a
        ld c,(iy+1)
        ld a,(iy+2)
        call xor_dot
.next:  inc iy
        inc iy
        inc iy
        pop bc
        djnz .star
        ret

; The hills on the horizon, a dot on each column. Not recorded in the dot
; list: each screen keeps the camera it drew them with, and erase_back draws
; them again there (XOR) to take them away.
draw_terrain:
        ld hl,(cam_x)
        srl h
        rr l
        srl h
        rr l
        srl h
        rr l                    ; the camera in bytes, 0-511
        push hl
        call terrain_camera
        pop hl
        ld (ix+0),l
        ld (ix+1),h
        ; falls through

; XORs the hills seen from camera byte HL (0-511) on the back screen.
terrain_xor:
        ld a,(back_hi)
        ld c,a
        ld b,0                  ; the column
.column:
        push hl
        ld a,h
        and 1
        ld h,a
        ld de,terrain
        add hl,de
        ld l,(hl)               ; the hills' line at this column
        ld h,0
        add hl,hl
        ld de,line_table
        add hl,de
        ld e,(hl)
        inc hl
        ld a,(hl)
        or c
        ld d,a                  ; DE: the line on the back screen
        ld a,e
        add a,b
        ld e,a
        adc a,d
        sub e
        ld d,a                  ; + the column
        ld a,(de)
        xor TERRAIN_COLOUR
        ld (de),a
        pop hl
        inc hl
        inc b
        ld a,b
        cp 80
        jr nz,.column
        ret

; IX: where the back screen keeps the camera of its hills.
terrain_camera:
        ld ix,terrain_cam0
        ld a,(back_hi)
        cp &80
        ret z
        ld ix,terrain_cam1
        ret

; The scanner: the whole planet, centred on the ship, a dot for each thing.
draw_scanner:
        ld iy,enemies
        ld b,MAX_ENEMIES
.enemy: push bc
        ld a,(iy+E_TYPE)
        or a
        jr z,.enext
        ld c,SCAN_RAIDER
        cp T_RAIDER
        jr z,.e
        ld c,SCAN_HUNTER
        cp T_HUNTER
        jr z,.e
        ld c,SCAN_DRIFTER
.e:     call scanner_dot
.enext: ld de,E_SIZE
        add iy,de
        pop bc
        djnz .enemy
        ld iy,colonists
        ld b,MAX_COLONISTS
.colonist:
        push bc
        ld a,(iy+C_STATE)
        or a
        ld c,SCAN_COLONIST
        call nz,scanner_dot
        ld de,C_SIZE
        add iy,de
        pop bc
        djnz .colonist
        ld a,(ship_dead)
        or a
        ret nz
        ld iy,ship_x-ACT_X
        ld c,SCAN_SHIP
        ; falls through

; A scanner dot of byte C for actor IY.
scanner_dot:
        push bc
        ld hl,(ship_x)
        ld de,SCAN_HALF
        or a
        sbc hl,de
        ex de,hl                ; the left edge of the scanner, in the world
        ld l,(iy+ACT_X)
        ld h,(iy+ACT_X+1)
        or a
        sbc hl,de
        ld a,h
        and &0f
        ld h,a                  ; 0-4095 from the left edge
        add hl,hl
        add hl,hl
        ld a,h                  ; / 64: 0-63
        add a,SCANNER_LEFT
        ld b,a
        ld a,(iy+ACT_Y)
        sub PLAY_TOP
        jr nc,.y
        xor a
.y:     rrca
        rrca
        rrca
        and 31                  ; / 8: 0-20
        add a,SCANNER_TOP
        ld c,a
        pop de
        ld a,e
        jp xor_dot

; The laser beam, a line of bytes on the ship's nose line.
draw_laser:
        ld a,(laser_time)
        or a
        ret z
        ld a,(laser_from)
        ld b,a
        ld a,(laser_to)
        sub b
        ret z
        ret c
        ld (laser_sprite),a
        ld a,(laser_y)
        ld c,a
        ld de,laser_sprite
        jp xor_sprite

draw_colonists:
        ld iy,colonists
        ld b,MAX_COLONISTS
.one:   push bc
        ld a,(iy+C_STATE)
        or a
        jr z,.next
        ld l,(iy+C_X)
        ld h,(iy+C_X+1)
        call world_to_screen
        jr c,.next
        ld b,a
        ld c,(iy+C_Y)
        ld de,spr_colonist
        ld hl,SPR_COLONIST_NEXT
        ld a,(iy+C_X)           ; the legs move as the colonist walks
        call pick_frame
        call xor_sprite
.next:  ld de,C_SIZE
        add iy,de
        pop bc
        djnz .one
        ret

draw_enemies:
        ld iy,enemies
        ld b,MAX_ENEMIES
.one:   push bc
        ld a,(iy+E_TYPE)
        or a
        jr z,.next
        ld de,spr_raider
        ld hl,SPR_RAIDER_NEXT
        cp T_RAIDER
        jr z,.draw
        ld de,spr_hunter
        ld hl,SPR_HUNTER_NEXT
        cp T_HUNTER
        jr z,.draw
        ld de,spr_drifter
        ld hl,SPR_DRIFTER_NEXT
.draw:  ld a,(ticks)
        add a,(iy+E_X)          ; each enemy on its own beat
        call pick_frame
        push de
        ld l,(iy+E_X)
        ld h,(iy+E_X+1)
        call world_to_screen
        pop de
        jr c,.next
        ld b,a
        ld c,(iy+E_Y)
        call xor_sprite
.next:  ld de,E_SIZE
        add iy,de
        pop bc
        djnz .one
        ret

; Shots are white dots, mines blink magenta.
draw_bullets:
        ld iy,bullets
        ld b,MAX_BULLETS
.one:   push bc
        ld a,(iy+B_LIFE)
        or a
        jr z,.next
        ld l,(iy+ACT_X)
        ld h,(iy+ACT_X+1)
        call world_to_screen
        jr c,.next
        bit 7,a
        jr nz,.next
        ld b,a
        ld c,(iy+ACT_Y)
        ld a,(iy+B_KIND)
        or a
        ld a,SHOT_COLOUR
        jr z,.dot
        ld a,(ticks)
        and 4
        ld a,MINE_COLOUR
        jr z,.dot
        ld a,MINE_BLINK
.dot:   push bc
        push af
        call xor_dot
        pop af
        pop bc
        inc c
        call xor_dot
.next:  ld de,B_SIZE
        add iy,de
        pop bc
        djnz .one
        ret

draw_particles:
        ld iy,particles
        ld b,MAX_PARTICLES
.one:   push bc
        ld a,(iy+P_LIFE)
        or a
        jr z,.next
        ld l,(iy+ACT_X)
        ld h,(iy+ACT_X+1)
        call world_to_screen
        jr c,.next
        bit 7,a
        jr nz,.next
        ld b,a
        ld c,(iy+ACT_Y)
        ; a spark cools as it dies: white hot, then its colour, then red
        ld a,(iy+P_LIFE)
        cp SPARK_HOT
        ld a,COLOUR_WHITE
        jr nc,.dot
        ld a,(iy+P_LIFE)
        cp SPARK_COOL
        ld a,(iy+P_COL)
        jr nc,.dot
        ld a,COLOUR_RED
.dot:   call xor_dot
.next:  ld de,P_SIZE
        add iy,de
        pop bc
        djnz .one
        ret

; DE: a sprite's first frame, HL: the bytes to its second. Moves DE to the
; second frame when bit 2 of A is set: four updates on each frame.
pick_frame:
        and 4
        ret z
        ex de,hl
        add hl,de
        ex de,hl
        ret

; The ship blinks while it is safe; it is not drawn while it explodes.
draw_ship:
        ld a,(ship_dead)
        or a
        ret nz
        ld a,(ship_safe)
        and 2
        ret nz
        ld a,(ship_dir)
        or a
        ld de,spr_ship_right
        jr z,.draw
        ld de,spr_ship_left
.draw:  ld hl,SPR_SHIP_RIGHT_NEXT
        ld a,(ticks)
        add a,a                 ; the flame flickers twice as fast
        call pick_frame
        ld a,(cam_lead)
        ld b,a
        ld a,(ship_y)
        ld c,a
        jp xor_sprite
