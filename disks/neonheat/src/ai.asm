; ---- Traffic, people and police ---------------------------------------------

CAR_SPEED equ 4

; Moves everybody but the player.
update_entities:
        ld ix,ents+E_SIZE
        ld b,SLOTS-1
.next:  push bc
        ld a,(ix+E_TYPE)
        or a
        jr z,.skip
        cp T_ITEM
        jr z,.skip
        cp T_CAR
        jr nz,.ped
        call ai_car
        jr .far
.ped:   call ai_ped
.far:   ld a,(ix+E_TYPE)
        or a
        jr z,.skip
        ld a,(ix+E_FLAGS)
        and F_SPECIAL
        jr nz,.skip
        call offscreen
        call c,free_entity
.skip:  pop bc
        ld de,E_SIZE
        add ix,de
        djnz .next
        ret

; Carry set if something is A units in front of entity IX (IY on it).
probe:
        ld (probe_dist),a
        ld a,(ix+E_X)
        push af
        ld a,(ix+E_X+1)
        push af
        ld a,(ix+E_Y)
        push af
        ld a,(ix+E_Y+1)
        push af
        ld a,(probe_dist)
        call forward
        ld a,1
        call touching
        pop de                  ; flags kept: restore with pops into DE/HL
        pop hl
        ld (ix+E_Y+1),d
        ld (ix+E_Y),h
        pop de
        pop hl
        ld (ix+E_X+1),d
        ld (ix+E_X),h
        ret

; Whether the tile at (B, C) units from the centre of IX is road: NZ if so.
road_off:
        call attr_near
        cp &ff
        jr z,.no
        and ATTR_ROAD
        ret
.no:    xor a
        ret

; ---- Traffic ----
ai_car:
        ld a,(ix+E_FLAGS)
        and F_POLICE
        jp nz,ai_police
        ld a,(ix+E_STATE)
        cp S_DRIVE
        ret nz
        ld a,(ix+E_TIMER)
        cp 75
        jr nc,.ghost            ; stuck for 3 seconds: squeeze through
        ld a,10
        call probe
        jr nc,.go
        ld (ix+E_SPEED),0
        inc (ix+E_TIMER)
        ld a,(ix+E_TIMER)
        cp 30
        ret nz
        ld a,(iy+E_FLAGS)
        and F_PLAYER
        ret z
        ld a,SFX_HORN           ; honk at the player
        jp play_sfx
.ghost: inc (ix+E_TIMER)
        ld a,(ix+E_TIMER)
        cp 100
        jr c,.drive
.go:    ld (ix+E_TIMER),0
.drive: ld (ix+E_SPEED),CAR_SPEED
        ld a,CAR_SPEED
        call forward
        ; in the middle of a tile, along the way: choose where to go
        ld a,(ix+E_X)
        bit 0,(ix+E_DIR)
        jr nz,.axis
        ld a,(ix+E_Y)
.axis:  and 15
        cp 8
        ret nz
        call onscreen
        ret nc

; Picks a way at a junction: straight on, right, left, or a U-turn at a dead end.
decide:
        ld a,(ix+E_DIR)
        add a,a
        ld b,a
        add a,a
        add a,b
        add a,a                 ; * 12
        ld e,a
        ld d,0
        ld hl,lane_checks
        add hl,de
        ld (lane_ptr),hl
        ld a,0
        ld (lane_options),a
        call .pair              ; straight on
        call road_off
        jr z,.right
        ld hl,lane_options
        set 0,(hl)
.right: ld hl,(lane_ptr)
        inc hl
        inc hl
        call .pair
        call road_off
        jr z,.left
        ld hl,(lane_ptr)
        ld de,4
        add hl,de
        call .pair
        call road_off
        jr nz,.left
        ld hl,lane_options
        set 1,(hl)
.left:  ld hl,(lane_ptr)
        ld de,6
        add hl,de
        call .pair
        call road_off
        jr z,.pick
        ld hl,(lane_ptr)
        ld de,8
        add hl,de
        call .pair
        call road_off
        jr nz,.pick
        ld hl,lane_options
        set 2,(hl)
.pick:  ld a,(lane_options)
        or a
        jr z,.uturn
        ld b,8
.try:   call random
        and 3                   ; 0, 1: straight on, 2: right, 3: left
        ld c,1
        cp 2
        jr c,.has
        ld c,2
        jr z,.has
        ld c,4
.has:   ld a,(lane_options)
        and c
        jr nz,.apply
        djnz .try
        ld a,(lane_options)
        ld c,1
        bit 0,a
        jr nz,.apply
        ld c,2
        bit 1,a
        jr nz,.apply
        ld c,4
.apply: ld a,c
        cp 1
        ret z                   ; straight on
        cp 2
        ld a,1                  ; right: a quarter turn clockwise
        jr z,.turn
        ld a,3                  ; left
.turn:  add a,(ix+E_DIR)
        and 3
        ld (ix+E_DIR),a
        ret
.uturn: ld hl,(lane_ptr)
        ld de,10
        add hl,de
        call .pair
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
        call place
        ld a,(ix+E_DIR)
        add a,2
        and 3
        ld (ix+E_DIR),a
        ret
.pair:  ld b,(hl)
        inc hl
        ld c,(hl)
        ret

; For each direction, the tiles to look at (units from the car's centre):
; ahead; to the right and behind it; two to the left and beyond them; and
; where the other lane is, for a U-turn. Cars keep to the right.
lane_checks:
        db 0,-16,  16,0,   16,16,   -32,0,  -32,-16, -16,0    ; up
        db 16,0,   0,16,   -16,16,  0,-32,  16,-32,  0,-16    ; right
        db 0,16,   -16,0,  -16,-16, 32,0,   32,16,   16,0     ; down
        db -16,0,  0,-16,  16,-16,  0,32,   -16,32,  0,16     ; left

; ---- Police ----
ai_police:
        ld a,(ix+E_STATE)
        cp S_DRIVE
        ret nz
        ld a,(wanted)
        or a
        jr nz,.chase
        ld (ix+E_SPEED),CAR_SPEED ; nobody to chase: drive away
        jr .move
.chase: add a,3
        cp CAR_MAX
        jr c,.speed
        ld a,CAR_MAX
.speed: ld (ix+E_SPEED),a
        ld a,(ix+E_TIMER)
        or a
        jr z,.aim
        dec (ix+E_TIMER)
        jr .move
.aim:   ld (ix+E_TIMER),8
        call toward_player
        ld a,(chase_first)
        call .turn_to
        jr z,.move
        ld a,(chase_second)
        call .turn_to
.move:  ld a,(ix+E_SPEED)
        call ahead
        push hl
        push de
        call blocked
        pop de
        pop hl
        jr nz,.wall
        ; do not drive over the other cars
        ld a,(ix+E_X)
        push af
        ld a,(ix+E_X+1)
        push af
        ld a,(ix+E_Y)
        push af
        ld a,(ix+E_Y+1)
        push af
        call place
        xor a
        call touching
        jr nc,.ok
        ld a,(iy+E_TYPE)
        cp T_CAR
        jr nz,.ok
        pop af                  ; even the player's car: police_contact sees them touch
        ld (ix+E_Y+1),a
        pop af
        ld (ix+E_Y),a
        pop af
        ld (ix+E_X+1),a
        pop af
        ld (ix+E_X),a
        ld (ix+E_TIMER),0
        ret
.ok:    pop af
        pop af
        pop af
        pop af
        ret
.wall:  ; find another way: the second choice, the sides, then back
        ld (ix+E_TIMER),10
        ld a,(chase_second)
        call .turn_to
        ret z
        ld a,(ix+E_DIR)
        inc a
        and 3
        call .turn_to
        ret z
        ld a,(ix+E_DIR)
        add a,3
        and 3
        call .turn_to
        ret z
        ld a,(ix+E_DIR)
        add a,2
        and 3
        ld (ix+E_DIR),a
        ret
; Turns to direction A if the car fits there and can move on: Z if done.
.turn_to:
        ld b,(ix+E_DIR)
        cp b
        jr z,.same
        ld (ix+E_DIR),a
        push bc
        ld a,(ix+E_SPEED)
        call ahead
        call blocked
        pop bc
        ret z
        ld (ix+E_DIR),b
        ret
.same:  push bc
        ld a,(ix+E_SPEED)
        call ahead
        call blocked
        pop bc
        ret

; Directions from entity IX to the player: chase_first along the longest
; distance, chase_second along the other.
toward_player:
        ld hl,(ents+E_X)
        ld e,(ix+E_X)
        ld d,(ix+E_X+1)
        or a
        sbc hl,de
        ld b,DIR_RIGHT
        bit 7,h
        jr z,.xp
        ld b,DIR_LEFT
.xp:    call abs_hl
        push hl
        ld hl,(ents+E_Y)
        ld e,(ix+E_Y)
        ld d,(ix+E_Y+1)
        or a
        sbc hl,de
        ld c,DIR_DOWN
        bit 7,h
        jr z,.yp
        ld c,DIR_UP
.yp:    call abs_hl
        pop de                  ; |dx|
        or a
        sbc hl,de               ; |dy| - |dx|
        jr nc,.vertical
        ld a,b
        ld (chase_first),a
        ld a,c
        ld (chase_second),a
        ret
.vertical:
        ld a,c
        ld (chase_first),a
        ld a,b
        ld (chase_second),a
        ret

; Police touching the player: on foot, or in a car that does not move, it
; is the end; at speed, the car is damaged.
police_contact:
        xor a
        ld (contact),a
        call .check
        ld a,(contact)
        or a
        ret nz
        ld (bust_timer),a
        ret
.check: ld ix,ents
        ld iy,ents+E_SIZE
        ld b,SLOTS-1
.next:  push bc
        ld a,(iy+E_TYPE)
        cp T_CAR
        jr nz,.skip
        ld a,(iy+E_FLAGS)
        and F_POLICE
        jr z,.skip
        ld a,(wanted)
        or a
        jr z,.skip
        ld a,2
        call overlap
        jr nc,.skip
        ld a,(ix+E_TYPE)        ; on foot or stopped: the cops get you
        cp T_PED                ; if they stay in touch for a second
        jr z,.held
        ld a,(ix+E_SPEED)
        cp 2
        jr nc,.ram
.held:  ld a,1
        ld (contact),a
        ld hl,bust_timer
        inc (hl)
        ld a,(hl)
        cp 25
        jr nc,.busted
        jr .skip
.ram:   ld a,(frames)
        and 3
        jr nz,.skip
        inc (ix+E_DMG)
        ld a,(ix+E_DMG)
        cp 100
        jr c,.skip
        ld (ix+E_STATE),S_WRECK
        ld a,(ix+E_FLAGS)
        and F_SPECIAL
        jr z,.skip
        ld a,FAIL_WRECKED
        ld (fail_reason),a
.skip:  pop bc
        ld de,E_SIZE
        add iy,de
        djnz .next
        ret
.busted:
        pop bc
        ld a,FAIL_BUSTED
        ld (fail_reason),a
        ret

; Number of police cars about: A.
police_count:
        push bc
        push ix
        ld ix,ents+E_SIZE
        ld bc,(SLOTS-1)*256
.next:  ld a,(ix+E_TYPE)
        cp T_CAR
        jr nz,.skip
        ld a,(ix+E_FLAGS)
        and F_POLICE+F_PLAYER
        cp F_POLICE
        jr nz,.skip
        inc c
.skip:  ld de,E_SIZE
        add ix,de
        djnz .next
        ld a,c
        pop ix
        pop bc
        ret

; ---- People ----
ai_ped:
        ld a,(ix+E_STATE)
        cp S_DOWN
        jr nz,.up
        dec (ix+E_TIMER)
        ret nz
        jp free_entity
.up:    cp S_FLEE
        jp z,.flee
        ; a car coming fast: run
        ld iy,ents
        ld a,(iy+E_TYPE)
        cp T_CAR
        jr nz,.stroll
        ld a,(iy+E_SPEED)
        cp 4
        jr c,.stroll
        ld a,20
        call overlap
        jr nc,.stroll
        ld (ix+E_STATE),S_FLEE
        ld (ix+E_TIMER),0
        ret
.stroll:
        inc (ix+E_TIMER)        ; a slow walk: every other turn
        bit 0,(ix+E_TIMER)
        ret z
        inc (ix+E_ANIM)
        ld a,2
        call ahead
        call place
        ld a,(ix+E_X)
        bit 0,(ix+E_DIR)
        jr nz,.axis
        ld a,(ix+E_Y)
.axis:  and 15
        cp 8
        ret nz
        ; in the middle of a tile: carry on, or turn
        call random
        and 3
        jr z,.turn
        ld a,(ix+E_DIR)
        call walkable
        ret nz
.turn:  call random
        and 2
        dec a                   ; -1 or 1
        add a,(ix+E_DIR)
        and 3
        push af
        call walkable
        pop bc
        jr z,.other
        ld (ix+E_DIR),b
        ret
.other: ld a,b
        add a,2
        and 3
        push af
        call walkable
        pop bc
        jr z,.back
        ld (ix+E_DIR),b
        ret
.back:  ld a,(ix+E_DIR)
        call walkable
        ret nz
        ld a,(ix+E_DIR)
        add a,2
        and 3
        ld (ix+E_DIR),a
        ret
.flee:  inc (ix+E_ANIM)
        inc (ix+E_TIMER)
        ld a,(ix+E_TIMER)
        and 7
        cp 1
        jr nz,.run
        call toward_player
        ld a,(chase_first)
        add a,2
        and 3
        ld (ix+E_DIR),a
.run:   ld a,3
        call ahead
        push hl
        push de
        call blocked
        pop de
        pop hl
        jp z,place
        ld a,(chase_second)
        add a,2
        and 3
        ld (ix+E_DIR),a
        ret

; Whether a person can walk to the next tile in direction A: NZ if so.
walkable:
        add a,a
        ld e,a
        ld d,0
        ld hl,dir_vectors
        add hl,de
        ld b,(hl)
        inc hl
        ld c,(hl)
        call attr_near
        cp &ff
        jr z,.no
        and ATTR_WALK+ATTR_BLOCKWALK
        cp ATTR_WALK
        jr nz,.no
        or a
        ret
.no:    xor a
        ret

dir_vectors:
        db 0,-16, 16,0, 0,16, -16,0
