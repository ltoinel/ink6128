; ---- The player: walking, taking a car, driving --------------------------------

WALK_SPEED  equ 3
CAR_MAX     equ 6
NO_TURN     equ 255

update_player:
        ld ix,ents
        ld a,(ix+E_TYPE)
        cp T_CAR
        jp z,drive

; ---- On foot ----
walk:
        ld a,(input_pressed)
        and INPUT_FIRE
        jr z,.move
        call enter_car
        ret c                   ; now driving
.move:  ld a,(input)
        and INPUT_DIRS
        ret z
        inc (ix+E_ANIM)
        ld a,(input)
        and INPUT_LEFT
        ld c,-WALK_SPEED
        ld b,DIR_LEFT
        jr nz,.x
        ld a,(input)
        and INPUT_RIGHT
        jr z,.y
        ld c,WALK_SPEED
        ld b,DIR_RIGHT
.x:     ld (ix+E_DIR),b
        ld a,c
        call sext
        ld e,(ix+E_X)
        ld d,(ix+E_X+1)
        add hl,de
        ld e,(ix+E_Y)
        ld d,(ix+E_Y+1)
        push hl
        push de
        call blocked
        pop de
        pop hl
        call z,place
.y:     ld a,(input)
        and INPUT_UP
        ld c,-WALK_SPEED
        ld b,DIR_UP
        jr nz,.go
        ld a,(input)
        and INPUT_DOWN
        ret z
        ld c,WALK_SPEED
        ld b,DIR_DOWN
.go:    ld (ix+E_DIR),b
        ld a,c
        call sext
        ld e,(ix+E_Y)
        ld d,(ix+E_Y+1)
        add hl,de
        ex de,hl
        ld l,(ix+E_X)
        ld h,(ix+E_X+1)
        push hl
        push de
        call blocked
        pop de
        pop hl
        ret nz
        jp place

; Takes the car next to the player, if any: carry set when done.
enter_car:
        ld iy,ents+E_SIZE
        ld b,SLOTS-1
.next:  push bc
        ld a,(iy+E_TYPE)
        cp T_CAR
        jr nz,.skip
        ld a,(iy+E_STATE)
        cp S_WRECK
        jr z,.skip
        ld a,6                  ; close enough to open the door
        call overlap
        jr c,.take
.skip:  pop bc
        ld de,E_SIZE
        add iy,de
        djnz .next
        or a
        ret
.take:  pop bc
        ; Taking a police car, or a car in front of the police, is a crime.
        ld a,(iy+E_FLAGS)
        and F_POLICE
        ld a,2
        call nz,add_wanted
        ld a,(iy+E_FLAGS)
        and F_DRIVER
        jr z,.empty
        call police_count
        or a
        ld a,1
        call nz,add_wanted
.empty: ; the car becomes the player's (slot 0), its driver runs away
        push iy
        pop hl
        ld de,ents
        ld bc,E_SIZE
        ldir
        ld a,(ix+E_FLAGS)
        ld (iy+E_FLAGS),a       ; remember whether there was a driver
        and F_POLICE+F_SPECIAL
        or F_PLAYER
        ld (ix+E_FLAGS),a
        ld (ix+E_SPEED),0
        ld (ix+E_STATE),S_DRIVE
        ld (ix+E_WANT),NO_TURN
        ld a,SFX_DOOR
        call play_sfx
        bit 0,(iy+E_FLAGS)      ; F_DRIVER
        jr z,.gone
        ; the driver jumps out on the left and flees
        ld (iy+E_TYPE),T_PED
        ld (iy+E_STATE),S_FLEE
        call random
        and 3
        jr nz,.look
        inc a
.look:  ld (iy+E_MODEL),a
        ld (iy+E_FLAGS),0
        ld (iy+E_ANIM),0
        ld (iy+E_TIMER),0
        ld a,(iy+E_X)
        sub 10
        ld (iy+E_X),a
        jr nc,.scream
        dec (iy+E_X+1)
.scream:
        ld a,SFX_SCREAM
        call play_sfx
        scf
        ret
.gone:  ld (iy+E_TYPE),T_FREE
        scf
        ret

; Gets out of the car, which stays parked: carry set when done.
exit_car:
        ld a,(ix+E_SPEED)
        cp 2
        ret nc                  ; still moving
        call free_slot
        jr nc,.room
        or a
        ret
.room:
        ; try both sides, then the front and the back
        ld hl,exit_spots
        bit 0,(ix+E_DIR)
        jr z,.try
        ld hl,exit_spots+8
.try:   ld b,4
.spot:  push bc
        push hl
        ld a,(hl)
        inc hl
        ld c,(hl)
        ld b,a
        call .person_at
        call blocked_person
        pop hl
        pop bc
        jr z,.out
        inc hl
        inc hl
        djnz .spot
        or a
        ret
.out:   ; the car stays where it is
        push iy
        pop de
        push ix
        pop hl
        ld bc,E_SIZE
        ldir
        ld a,(iy+E_FLAGS)       ; a stolen police car left parked is just a car
        and F_SPECIAL
        ld (iy+E_FLAGS),a
        ld (iy+E_STATE),S_PARKED
        ld a,(iy+E_DMG)
        cp 100
        jr c,.player
        ld (iy+E_STATE),S_WRECK
.player:
        ld hl,(exit_x)
        ld de,(exit_y)
        call place
        ld (ix+E_TYPE),T_PED
        ld (ix+E_MODEL),0
        ld (ix+E_STATE),S_WALK
        ld (ix+E_FLAGS),F_PLAYER
        ld (ix+E_SPEED),0
        ld a,SFX_DOOR
        call play_sfx
        scf
        ret
.person_at:                     ; exit_x, exit_y = car centre + (B, C)
        ld a,b
        call sext
        ld e,(ix+E_X)
        ld d,(ix+E_X+1)
        add hl,de
        ld (exit_x),hl
        ld a,c
        call sext
        ld e,(ix+E_Y)
        ld d,(ix+E_Y+1)
        add hl,de
        ld (exit_y),hl
        ret

; Whether a person could stand at (exit_x, exit_y): Z if so.
blocked_person:
        ld a,(ix+E_TYPE)
        push af
        ld (ix+E_TYPE),T_PED
        ld hl,(exit_x)
        ld de,(exit_y)
        call blocked
        pop bc
        ld (ix+E_TYPE),b
        ret

; Where to get out, around a vertical car then a horizontal one.
exit_spots:
        db -12,0, 12,0, 0,-18, 0,16
        db 0,-12, 0,10, -18,0, 18,0

; ---- Driving ----
drive:
        ld a,(input_pressed)
        and INPUT_FIRE
        jr z,.steer
        call exit_car
        ret c
.steer: ld a,(ix+E_STATE)
        cp S_WRECK
        jr nz,.keys
        ld (ix+E_SPEED),0
        ret
.keys:  ; the arrows: the same direction speeds up, the opposite one brakes,
        ; a side one turns as soon as there is room
        ld a,(input)
        and INPUT_DIRS
        ld c,a
        ld b,0                  ; 1: accelerate, 2: brake
        ld e,DIR_UP
        ld a,INPUT_UP
        call .key
        ld e,DIR_RIGHT
        ld a,INPUT_RIGHT
        call .key
        ld e,DIR_DOWN
        ld a,INPUT_DOWN
        call .key
        ld e,DIR_LEFT
        ld a,INPUT_LEFT
        call .key
        ld a,b
        ld (drive_mode),a
        call .turn
        call .speed
        jp .move
.key:   and c
        ret z
        ld a,e
        sub (ix+E_DIR)
        and 3
        jr nz,.other
        set 0,b                 ; same way
        ret
.other: cp 2
        jr nz,.side
        set 1,b                 ; backwards
        ret
.side:  ld (ix+E_WANT),e
        ld (ix+E_WANTT),12
        ret

.turn:  ld a,(ix+E_WANT)
        cp NO_TURN
        ret z
        dec (ix+E_WANTT)
        jr nz,.try
        ld (ix+E_WANT),NO_TURN
        ret
.try:   ld b,(ix+E_DIR)
        ld (ix+E_DIR),a
        push bc
        ld l,(ix+E_X)
        ld h,(ix+E_X+1)
        ld e,(ix+E_Y)
        ld d,(ix+E_Y+1)
        call blocked
        pop bc
        jr z,.turned
        ld (ix+E_DIR),b         ; no room yet
        ret
.turned:
        ld (ix+E_WANT),NO_TURN
        ld a,(ix+E_SPEED)
        cp 4
        ret c
        ld (ix+E_SPEED),3       ; slow down in the corner
        ret

.speed: inc (ix+E_TIMER)
        ld a,(drive_mode)
        bit 1,a
        jr nz,.brake
        bit 0,a
        jr nz,.accel
        ld a,(ix+E_TIMER)       ; let go: slow down gently
        and 7
        ret nz
.slower:
        ld a,(ix+E_SPEED)
        or a
        ret z
        dec (ix+E_SPEED)
        ret
.accel: ld a,(ix+E_TIMER)
        and 1
        ret nz
        ld a,(ix+E_SPEED)
        cp CAR_MAX
        ret nc
        inc (ix+E_SPEED)
        ret
.brake: ld a,(ix+E_SPEED)
        or a
        jr nz,.slower
        ; stopped: turn round
        ld a,(ix+E_DIR)
        add a,2
        and 3
        ld (ix+E_WANT),a
        ld (ix+E_WANTT),2
        ret

.move:  ld a,(ix+E_SPEED)
        or a
        ret z
.step:  push af
        call ahead
        push hl
        push de
        call blocked
        pop de
        pop hl
        jr nz,.wall
        ; other cars and people in the way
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
        jr nc,.free
        ld a,(iy+E_TYPE)
        cp T_PED
        jr z,.runover
        ; a car: back to where we were, and both stop
        pop af
        ld (ix+E_Y+1),a
        pop af
        ld (ix+E_Y),a
        pop af
        ld (ix+E_X+1),a
        pop af
        ld (ix+E_X),a
        pop af
        call crash
        ld a,(iy+E_FLAGS)
        and F_POLICE
        ret z
        ld a,1                  ; ramming the police
        jp add_wanted
.runover:
        call knock_down
.free:  pop af
        pop af
        pop af
        pop af
        pop af
        ret
.wall:  pop af
        dec a                   ; get as close as possible
        jr nz,.step
        ld a,(ix+E_SPEED)
        ; fall through

; The player's car hits something at speed A.
crash:
        cp 3
        jr c,.soft
        ld b,a
        ld a,(ix+E_DMG)
        add a,b
        add a,b
        add a,b
        ld (ix+E_DMG),a
        cp 100
        jr c,.sound
        ld (ix+E_STATE),S_WRECK
        ld a,(ix+E_FLAGS)
        and F_SPECIAL
        jr z,.sound
        ld a,FAIL_WRECKED
        ld (fail_reason),a
.sound: ld a,SFX_CRASH
        call play_sfx
.soft:  ld (ix+E_SPEED),0
        ret

; Person IY is hit by the player's car.
knock_down:
        ld a,(iy+E_STATE)
        cp S_DOWN
        ret z
        ld a,(ix+E_SPEED)
        cp 2
        ret c
        ld (iy+E_STATE),S_DOWN
        ld (iy+E_TIMER),100
        ld a,SFX_HIT
        call play_sfx
        ld a,1
        jp add_wanted
