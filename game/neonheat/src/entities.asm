; ---- Entities: the player, cars, people, items --------------------------------
;
; Eight slots of 16 bytes; slot 0 is always the player, on foot or driving.
; Positions are the centre, in units relative to the screen (a byte is 4
; units wide, a line 1 unit tall), signed 16-bit.

E_TYPE   equ 0
E_X      equ 1
E_Y      equ 3
E_DIR    equ 5                  ; 0 up, 1 right, 2 down, 3 left
E_SPEED  equ 6
E_MODEL  equ 7
E_FLAGS  equ 8
E_STATE  equ 9
E_TIMER  equ 10
E_ANIM   equ 11
E_WANT   equ 12                 ; player car: turn waiting for room, 255 if none
E_WANTT  equ 13
E_DMG    equ 14
E_AUX    equ 15
E_SIZE   equ 16
SLOTS    equ 8

T_FREE   equ 0
T_CAR    equ 1
T_PED    equ 2
T_ITEM   equ 3

F_DRIVER  equ 1
F_POLICE  equ 2
F_SPECIAL equ 4
F_PLAYER  equ 8

S_DRIVE  equ 0                  ; cars
S_PARKED equ 1
S_WRECK  equ 2
S_WALK   equ 0                  ; people
S_FLEE   equ 1
S_DOWN   equ 2

DIR_UP    equ 0
DIR_RIGHT equ 1
DIR_DOWN  equ 2
DIR_LEFT  equ 3

; Half width (B) and half height (C) of entity IX, in units.
hitbox:
        ld a,(ix+E_TYPE)
        cp T_CAR
        jr nz,.small
        ld bc,6*256+10
        bit 0,(ix+E_DIR)
        ret z
        ld bc,10*256+6
        ret
.small: ld bc,4*256+6
        ret

; HL = |HL|.
abs_hl:
        bit 7,h
        ret z
        xor a
        sub l
        ld l,a
        sbc a,a
        sub h
        ld h,a
        ret

; HL = A, sign-extended.
sext:
        ld l,a
        add a,a
        sbc a,a
        ld h,a
        ret

; Carry set if entities IX and IY overlap, with an extra margin (A) on each side.
overlap:
        ld (ov_margin),a
        call hitbox
        push bc
        push ix
        push iy
        pop ix
        call hitbox
        pop ix
        pop de                  ; D, E: IX's half sizes; B, C: IY's
        ld a,(ov_margin)
        add a,b
        add a,d
        ld b,a                  ; sum of half widths
        ld a,(ov_margin)
        add a,c
        add a,e
        ld c,a                  ; sum of half heights
        ld l,(ix+E_X)
        ld h,(ix+E_X+1)
        ld e,(iy+E_X)
        ld d,(iy+E_X+1)
        or a
        sbc hl,de
        call abs_hl
        ld a,h
        or a
        ret nz                  ; no carry: far apart
        ld a,l
        cp b
        ret nc
        ld l,(ix+E_Y)
        ld h,(ix+E_Y+1)
        ld e,(iy+E_Y)
        ld d,(iy+E_Y+1)
        or a
        sbc hl,de
        call abs_hl
        ld a,h
        or a
        ret nz
        ld a,l
        cp c
        ret

; Position of entity IX moved A units forward: HL = x, DE = y.
ahead:
        ld l,(ix+E_X)
        ld h,(ix+E_X+1)
        ld e,(ix+E_Y)
        ld d,(ix+E_Y+1)
        ld c,a
        ld b,0
        ld a,(ix+E_DIR)
        or a
        jr z,.up
        dec a
        jr z,.right
        dec a
        jr z,.down
        or a                    ; left
        sbc hl,bc
        ret
.right: add hl,bc
        ret
.down:  ex de,hl
        add hl,bc
        ex de,hl
        ret
.up:    ex de,hl
        or a
        sbc hl,bc
        ex de,hl
        ret

; Moves entity IX to HL, DE.
place:
        ld (ix+E_X),l
        ld (ix+E_X+1),h
        ld (ix+E_Y),e
        ld (ix+E_Y+1),d
        ret

; Moves entity IX A units forward.
forward:
        call ahead
        jr place

; Attributes of the tile under the point (HL, DE) of the screen: A, &FF
; outside the city. Keeps BC.
attr_at:
        push bc
        ld bc,(org_x)
        add hl,bc
        bit 7,h
        jr nz,.outside
        ld a,h
        cp high(MAP_W * 16)
        jr nc,.outside
        ex de,hl
        ld bc,(org_y)
        add hl,bc
        bit 7,h
        jr nz,.outside
        ld bc,MAP_H * 16
        or a
        sbc hl,bc
        jr nc,.outside
        add hl,bc
        ld a,l                  ; row: y / 16
        srl h
        rra
        srl h
        rra
        srl h
        rra
        srl h
        rra
        ex de,hl                ; HL = x
        srl h
        rr l
        srl h
        rr l
        srl h
        rr l
        srl h
        rr l
        push hl
        call mul80
        pop de
        add hl,de
        ld de,&4000 + MAP_W * MAP_H
        add hl,de
        ld a,RAM_WORLD
        call set_ram
        ld c,(hl)
        ld a,RAM_MAIN
        call set_ram
        ld a,c
        pop bc
        ret
.outside:
        ld a,&ff
        pop bc
        ret

; Attributes at the centre of entity IX plus (B, C) units: A.
attr_near:
        ld a,b
        call sext
        ld e,(ix+E_X)
        ld d,(ix+E_X+1)
        add hl,de
        push hl
        ld a,c
        call sext
        ld e,(ix+E_Y)
        ld d,(ix+E_Y+1)
        add hl,de
        ex de,hl
        pop hl
        jr attr_at

; Whether entity IX could stand at (HL, DE): NZ if a wall or the water
; is in the way (A holds the blocking attributes).
blocked:
        ld (bx),hl
        ld (by),de
        ld a,(ix+E_TYPE)
        cp T_CAR
        jr z,.car
        ld hl,(by)              ; people: only their feet count
        ld de,3
        add hl,de
        ld (by),hl
        ld a,ATTR_BLOCKWALK
        ld (bmask),a
        ld bc,2*256+2
        jr .test
.car:   ld a,ATTR_BLOCKCAR
        ld (bmask),a
        call hitbox
        dec b
        dec c
.test:  ld a,b
        ld (bhw),a
        neg
        ld b,a
        ld a,c
        ld (bhh),a
        neg
        ld c,a
        call .point             ; top left
        ret nz
        ld a,(bhw)
        ld b,a
        call .point             ; top right
        ret nz
        ld a,(bhh)
        ld c,a
        call .point             ; bottom right
        ret nz
        ld a,(bhw)
        neg
        ld b,a
        call .point             ; bottom left
        ret nz
        ld b,0
        call .point             ; bottom middle
        ret nz
        ld a,(bhh)
        neg
        ld c,a
        call .point             ; top middle
        ret nz
        ld a,(bhw)
        ld b,a
        ld c,0
        call .point             ; right middle
        ret nz
        ld a,(bhw)
        neg
        ld b,a
.point: push bc
        ld a,b
        call sext
        ld de,(bx)
        add hl,de
        push hl
        ld a,c
        call sext
        ld de,(by)
        add hl,de
        ex de,hl
        pop hl
        call attr_at
        ld hl,bmask
        and (hl)
        pop bc
        ret

; A free slot: IY, carry clear; carry set if there is none.
free_slot:
        ld iy,ents+E_SIZE
        ld b,SLOTS-1
        ld de,E_SIZE
.next:  ld a,(iy+E_TYPE)
        or a
        ret z
        add iy,de
        djnz .next
        scf
        ret

; Clears slot IX.
free_entity:
        ld (ix+E_TYPE),T_FREE
        ld (ix+E_FLAGS),0
        ret

; Removes everybody but the player.
clear_entities:
        ld hl,ents+E_SIZE
        ld de,ents+E_SIZE+1
        ld bc,(SLOTS-1)*E_SIZE-1
        ld (hl),0
        ldir
        ret

; Whether entity IX overlaps another entity (A = margin): carry set, IY on it.
touching:
        ld (touch_margin),a
        ld iy,ents
        ld b,SLOTS
.next:  push bc
        ld a,(iy+E_TYPE)
        or a
        jr z,.skip
        cp T_ITEM
        jr z,.skip
        push ix
        pop hl
        push iy
        pop de
        or a
        sbc hl,de
        jr z,.skip              ; itself
        ld a,(touch_margin)
        call overlap
        jr c,.found
.skip:  pop bc
        ld de,E_SIZE
        add iy,de
        djnz .next
        or a
        ret
.found: pop bc
        scf
        ret

; Whether entity IX is out of sight: carry set when far off the screen.
offscreen:
        ld l,(ix+E_X)
        ld h,(ix+E_X+1)
        ld de,40
        add hl,de
        bit 7,h
        scf
        ret nz
        ld de,PLAY_UNITS+80
        or a
        sbc hl,de
        ccf
        ret c
        ld l,(ix+E_Y)
        ld h,(ix+E_Y+1)
        ld de,40
        add hl,de
        bit 7,h
        scf
        ret nz
        ld de,PLAY_LINES+80
        or a
        sbc hl,de
        ccf
        ret

; Whether entity IX is in the playfield: carry set if so.
onscreen:
        ld a,(ix+E_X+1)
        or a
        jr z,.x
        cp 1
        ret nz                  ; negative, or 512 and more
        ld a,(ix+E_X)
        cp low(PLAY_UNITS)
        ret nc
        jr .y
.x:     ; 0-255: inside
.y:     ld a,(ix+E_Y+1)
        or a
        ret nz
        ld a,(ix+E_Y)
        cp PLAY_LINES
        ret

; ---- Drawing ------------------------------------------------------------------

; The sprite of entity IX: HL.
entity_sprite:
        ld a,(ix+E_TYPE)
        cp T_CAR
        jr z,.car
        cp T_ITEM
        jr z,.item
        ; people: look * 9 + step * 4 + direction, or the lying one
        ld a,(ix+E_MODEL)
        ld b,a
        add a,a
        add a,a
        add a,a
        add a,b
        ld b,a
        ld a,(ix+E_STATE)
        cp S_DOWN
        jr nz,.walk
        ld a,8
        jr .look
.walk:  ld a,(ix+E_ANIM)
        and 4
        add a,(ix+E_DIR)
.look:  add a,b
        ld hl,person_sprites
        jr .table
.item:  ld hl,spr_package
        ret
.car:   ld a,(ix+E_MODEL)
        cp MODEL_POLICE
        jr nz,.model
        ld a,(frames)
        and 4
        rrca
        rrca
        add a,MODEL_POLICE
.model: add a,a
        add a,a
        add a,(ix+E_DIR)
        ld hl,car_sprites
.table: add a,a
        ld e,a
        ld d,0
        add hl,de
        ld a,(hl)
        inc hl
        ld h,(hl)
        ld l,a
        ret

; Draws entity IX in the back screen.
draw_entity:
        call entity_sprite
        ld c,(ix+E_X)
        ld b,(ix+E_X+1)
        ld e,(ix+E_Y)
        ld d,(ix+E_Y+1)
        push ix
        call draw_sprite
        pop ix
        ret

; Draws everybody: items and people first, then cars, the player last.
draw_entities:
        ld c,T_ITEM
        call .type
        ld c,T_PED
        call .type
        ld c,T_CAR
        call .type
        ld ix,ents
        jr draw_entity
.type:  ld ix,ents+E_SIZE
        ld b,SLOTS-1
.next:  push bc
        ld a,(ix+E_TYPE)
        cp c
        call z,draw_entity
        pop bc
        ld de,E_SIZE
        add ix,de
        djnz .next
        ret
