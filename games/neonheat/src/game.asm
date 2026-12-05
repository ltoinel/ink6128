; ---- The game: screens of the city, spawning, missions, status panel --------

FAIL_BUSTED  equ 1
FAIL_TIME    equ 2
FAIL_WRECKED equ 3

ST_END     equ 0
ST_BRIEF   equ 1
ST_STEAL   equ 2
ST_GOTO    equ 3
ST_SPECIAL equ 4
ST_PICKUP  equ 5
ST_WANTED  equ 6
ST_LOSE    equ 7
ST_TIMER   equ 8
ST_DELIVER equ 9
ST_REWARD  equ 10
STEP_SIZE  equ 6

NO_ZONE    equ 255
HUD_LINE   equ PLAY_LINES

new_game:
        ld hl,no_step
        ld (step_ptr),hl
        ld hl,0
        ld (money),hl
        xor a
        ld (mission),a
        ld (wanted),a
        ld (fail_reason),a
        ld (bust_timer),a
        ld a,&c0
        ld (back),a
        ; on the boardwalk, by the pier
        ld a,3
        ld (scr_x),a
        ld a,1
        ld (scr_y),a
        ld hl,START_X
        ld de,START_Y
        call reset_player
        call enter_screen
        call start_mission
        ; fall through

game_loop:
        call read_input
        call update_player
        call check_flip
        call update_entities
        call police_contact
        call pickups
        call paint_shop
        call cool_down
        call spawn
        call mission_update
        call hud_update
        call radio
        call restore_dirty
        call draw_marker
        call draw_entities
        call flip_screens
        jr game_loop

; The player on foot at (HL, DE) of the current screen.
reset_player:
        ld ix,ents
        call place
        ld (ix+E_TYPE),T_PED
        ld (ix+E_MODEL),0
        ld (ix+E_DIR),DIR_DOWN
        ld (ix+E_STATE),S_WALK
        ld (ix+E_FLAGS),F_PLAYER
        ld (ix+E_SPEED),0
        ld (ix+E_DMG),0
        ret

; Draws the screen (scr_x, scr_y) and fills it with traffic and people.
enter_screen:
        ld a,(scr_x)
        ld l,a
        ld h,0
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl               ; * 64
        ld d,h
        ld e,l
        add hl,hl
        add hl,hl
        add hl,de               ; * 320
        ld (org_x),hl
        ld a,(scr_y)
        ld l,a
        ld h,0
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl               ; * 16
        ld d,h
        ld e,l
        add hl,hl
        add hl,hl
        add hl,hl               ; * 128
        add hl,de
        add hl,de
        add hl,de               ; * 176
        ld (org_y),hl
        call clear_entities
        call build_screen
        call hud_full
        ld a,60
        ld (police_timer),a
        ld a,10
        ld (traffic_timer),a
        ld (ped_timer),a
        ; a few cars already on their way, and people
        ld b,3
.cars:  push bc
        call spawn_car
        jr c,.nocar
        call random
        and 7
        inc a
        add a,a
        add a,a
        add a,a
        add a,a                 ; 16 to 128 units further
        call forward
        call road_here
        jr nz,.ok
        call free_entity
        jr .nocar
.ok:    ld a,4
        call touching
        call c,free_entity
.nocar: pop bc
        djnz .cars
        call spawn_ped
        call spawn_ped
        jp spawn_ped

; NZ if entity IX stands on a road.
road_here:
        ld bc,0
        call attr_near
        cp &ff
        jr z,.no
        and ATTR_ROAD
        ret
.no:    xor a
        ret

; When the player leaves the screen, the next one is drawn.
check_flip:
        ld ix,ents
        ld l,(ix+E_X)
        ld h,(ix+E_X+1)
        bit 7,h
        jr z,.right
        ld de,PLAY_UNITS
        add hl,de
        ld a,(scr_x)
        dec a
        jr .newx
.right: ld de,PLAY_UNITS
        or a
        sbc hl,de
        jr c,.vert
        ld a,(scr_x)
        inc a
.newx:  ld (scr_x),a
        ld (ix+E_X),l
        ld (ix+E_X+1),h
        jr .flip
.vert:  ld l,(ix+E_Y)
        ld h,(ix+E_Y+1)
        bit 7,h
        jr z,.down
        ld de,PLAY_LINES
        add hl,de
        ld a,(scr_y)
        dec a
        jr .newy
.down:  ld de,PLAY_LINES
        or a
        sbc hl,de
        ret c
        ld a,(scr_y)
        inc a
.newy:  ld (scr_y),a
        ld (ix+E_Y),l
        ld (ix+E_Y+1),h
.flip:  jp enter_screen

; ---- Spawning ---------------------------------------------------------------

spawn:
        ld hl,traffic_timer
        dec (hl)
        jr nz,.people
        call random
        and 31
        add a,30
        ld (hl),a
        call car_count
        cp 3
        call c,spawn_car
.people:
        ld hl,ped_timer
        dec (hl)
        jr nz,.police
        call random
        and 31
        add a,40
        ld (hl),a
        call ped_count
        cp 3
        call c,spawn_ped
.police:
        ld a,(wanted)
        or a
        jr z,.special
        ld a,(heat_timer)       ; lost them: no new police while it cools down
        or a
        jr nz,.special
        ld hl,police_timer
        dec (hl)
        jr nz,.special
        ld (hl),50
        call police_count
        ld hl,wanted
        cp (hl)
        call c,spawn_police
.special:
        call spawn_special
        jp spawn_item

; Cars of the traffic about: A.
car_count:
        ld ix,ents+E_SIZE
        ld bc,(SLOTS-1)*256
.next:  ld a,(ix+E_TYPE)
        cp T_CAR
        jr nz,.skip
        ld a,(ix+E_FLAGS)
        and F_POLICE+F_SPECIAL
        jr nz,.skip
        inc c
.skip:  ld de,E_SIZE
        add ix,de
        djnz .next
        ld a,c
        ret

; People about: A.
ped_count:
        ld ix,ents+E_SIZE
        ld bc,(SLOTS-1)*256
.next:  ld a,(ix+E_TYPE)
        cp T_PED
        jr nz,.skip
        inc c
.skip:  ld de,E_SIZE
        add ix,de
        djnz .next
        ld a,c
        ret

; A car arrives on a lane at the edge of the screen: IX, carry set if none.
spawn_car:
        call free_slot
        ret c
        push iy
        pop ix
        call random_entry
        ret c
        call random
        and 7
        cp 5
        jr c,.model
        sub 4
.model: inc a                   ; 1 to 5: not the pink convertible
        ld (ix+E_MODEL),a
        ld (ix+E_FLAGS),F_DRIVER
        ld a,4
        call touching
        jr c,.no
        or a
        ret
.no:    call free_entity
        scf
        ret

; Puts car IX at a random lane entry of the screen. Carry set if there is none.
random_entry:
        ld a,(scr_y)
        ld b,a
        add a,a
        add a,a
        ld c,a
        ld a,(scr_x)
        add a,c                 ; screen number: y * 4 + x
        add a,a
        ld e,a
        ld d,0
        ld hl,entries
        add hl,de
        ld a,(hl)
        inc hl
        ld h,(hl)
        ld l,a
        ld a,(hl)               ; number of entries
        or a
        scf
        ret z
        ld b,a
        inc hl
        call random
.mod:   sub b
        jr nc,.mod
        add a,b                 ; random % count
        ld c,a
        add a,a
        add a,a
        add a,c                 ; * 5
        ld e,a
        ld d,0
        add hl,de
        ld e,(hl)
        inc hl
        ld d,(hl)
        inc hl
        ld (ix+E_X),e
        ld (ix+E_X+1),d
        ld e,(hl)
        inc hl
        ld d,(hl)
        inc hl
        ld (ix+E_Y),e
        ld (ix+E_Y+1),d
        ld a,(hl)
        ld (ix+E_DIR),a
        ld (ix+E_TYPE),T_CAR
        ld (ix+E_STATE),S_DRIVE
        ld (ix+E_SPEED),CAR_SPEED
        ld (ix+E_TIMER),0
        ld (ix+E_DMG),0
        or a
        ret

; A police car comes, away from the player.
spawn_police:
        call free_slot
        ret c
        push iy
        pop ix
        ld b,4
.try:   push bc
        call random_entry
        pop bc
        ret c
        ld hl,(ents+E_X)
        ld e,(ix+E_X)
        ld d,(ix+E_X+1)
        or a
        sbc hl,de
        call abs_hl
        ld de,100
        or a
        sbc hl,de
        jr nc,.far
        ld hl,(ents+E_Y)
        ld e,(ix+E_Y)
        ld d,(ix+E_Y+1)
        or a
        sbc hl,de
        call abs_hl
        ld de,70
        or a
        sbc hl,de
        jr nc,.far
        djnz .try
.far:   ld (ix+E_MODEL),MODEL_POLICE
        ld (ix+E_FLAGS),F_POLICE+F_DRIVER
        ld (ix+E_TIMER),0
        ld a,4
        call touching
        jp c,free_entity
        ld a,SFX_SIREN
        jp play_sfx

; Somebody walks on a sidewalk of the screen.
spawn_ped:
        call free_slot
        ret c
        push iy
        pop ix
        ld b,6
.try:   push bc
        call random
        and 31
        cp PLAY_W
        jr nc,.again
        add a,a
        add a,a
        add a,a
        add a,a
        add a,8
        ld l,a
        ld h,0
        call random
        and 15
        cp PLAY_H
        jr nc,.again
        add a,a
        add a,a
        add a,a
        add a,a
        add a,8
        ld e,a
        ld d,0
        push hl
        push de
        call attr_at
        pop de
        pop hl
        and ATTR_WALK+ATTR_BLOCKWALK
        cp ATTR_WALK
        jr z,.found
.again: pop bc
        djnz .try
        ret
.found: pop bc
        call place
        ld (ix+E_TYPE),T_PED
        ld (ix+E_STATE),S_WALK
        ld (ix+E_FLAGS),0
        ld (ix+E_TIMER),0
        call random
        and 3
        ld (ix+E_DIR),a
        call random
        and 3
        jr nz,.look
        inc a
.look:  ld (ix+E_MODEL),a
        ld a,2
        call touching
        jp c,free_entity
        ret

; Whether zone A is on this screen: carry set, (zone_x, zone_y) its
; centre in screen units.
zone_here:
        cp NO_ZONE
        jr z,.no
        call zone_centre
        ld hl,(zone_x)
        bit 7,h
        jr nz,.no
        ld de,PLAY_UNITS
        or a
        sbc hl,de
        jr nc,.no
        ld hl,(zone_y)
        bit 7,h
        jr nz,.no
        ld de,PLAY_LINES
        or a
        sbc hl,de
        ret
.no:    or a
        ret

; The centre of zone A, in units of the screen: zone_x, zone_y. HL: its record.
zone_centre:
        ld l,a
        ld h,0
        add hl,hl
        ld d,h
        ld e,l
        add hl,hl
        add hl,de               ; * 6
        ld de,zones
        add hl,de
        push hl
        ld a,(hl)               ; x
        inc hl
        ld c,(hl)               ; y
        inc hl
        ld b,(hl)               ; width
        inc hl
        push bc
        ld c,(hl)               ; height
        pop hl
        ld h,c                  ; L = y, H = height
        push hl
        ; x * 16 + width * 8
        ld l,a
        ld h,0
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        ld a,b
        add a,a
        add a,a
        add a,a
        ld e,a
        ld d,0
        add hl,de
        ld de,(org_x)
        or a
        sbc hl,de
        ld (zone_x),hl
        pop bc                  ; C = y, B = height
        ld l,c
        ld h,0
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,hl
        ld a,b
        add a,a
        add a,a
        add a,a
        ld e,a
        ld d,0
        add hl,de
        ld de,(org_y)
        or a
        sbc hl,de
        ld (zone_y),hl
        pop hl
        ret

; The car of the mission, parked where it waits.
spawn_special:
        ld a,(special_zone)
        call zone_here
        ret nc
        ld a,(ents+E_FLAGS)
        and F_SPECIAL
        ret nz                  ; the player drives it
        ld ix,ents+E_SIZE
        ld b,SLOTS-1
.find:  ld a,(ix+E_TYPE)
        cp T_CAR
        jr nz,.next
        ld a,(ix+E_FLAGS)
        and F_SPECIAL
        ret nz                  ; already there
.next:  ld de,E_SIZE
        add ix,de
        djnz .find
        call free_slot
        ret c
        push iy
        pop ix
        ld hl,(zone_x)
        ld de,(zone_y)
        call place
        ld (ix+E_TYPE),T_CAR
        ld a,(special_model)
        ld (ix+E_MODEL),a
        ld (ix+E_FLAGS),F_SPECIAL
        ld (ix+E_STATE),S_PARKED
        ld (ix+E_DIR),DIR_RIGHT
        ld (ix+E_SPEED),0
        ld (ix+E_DMG),0
        ld a,2                  ; someone stands there: next time
        call touching
        ret nc
        jp free_entity

; The package to pick up.
spawn_item:
        ld a,(item_zone)
        call zone_here
        ret nc
        ld ix,ents+E_SIZE
        ld b,SLOTS-1
.find:  ld a,(ix+E_TYPE)
        cp T_ITEM
        ret z
        ld de,E_SIZE
        add ix,de
        djnz .find
        call free_slot
        ret c
        push iy
        pop ix
        ld hl,(zone_x)
        ld de,(zone_y)
        call place
        ld (ix+E_TYPE),T_ITEM
        ld (ix+E_FLAGS),F_SPECIAL
        ret

; The player walks or drives over the package.
pickups:
        ld ix,ents
        ld iy,ents+E_SIZE
        ld b,SLOTS-1
.next:  ld a,(iy+E_TYPE)
        cp T_ITEM
        jr nz,.skip
        push bc
        ld a,2
        call overlap
        pop bc
        jr c,.take
.skip:  ld de,E_SIZE
        add iy,de
        djnz .next
        ret
.take:  ld (iy+E_TYPE),T_FREE
        ld a,NO_ZONE
        ld (item_zone),a
        ld a,1
        ld (item_taken),a
        ld a,SFX_PICKUP
        jp play_sfx

; A car driven into the paint shop comes out in a new colour, unknown to
; the police.
paint_shop:
        ld ix,ents
        ld a,(ix+E_TYPE)
        cp T_CAR
        ret nz
        ld bc,0
        call attr_near
        cp &ff
        ret z
        and ATTR_SPRAY
        ret z
        ld a,(wanted)
        or a
        ret z
        xor a
        ld (wanted),a
        ld (ix+E_DMG),a
        ld a,(ix+E_FLAGS)
        and F_SPECIAL
        jr nz,.keep
        ld a,(ix+E_MODEL)
        inc a
        cp 6
        jr c,.model
        ld a,1
.model: ld (ix+E_MODEL),a
        ld (ix+E_FLAGS),F_PLAYER
.keep:  call police_away
        ld a,SFX_SPRAY
        call play_sfx
        ld hl,text_paint
        ld de,text_paint2
        jp banner

; The police leave.
police_away:
        ld ix,ents+E_SIZE
        ld b,SLOTS-1
.next:  ld a,(ix+E_FLAGS)
        and F_POLICE
        jr z,.skip
        ld a,(ix+E_TYPE)
        cp T_CAR
        call z,free_entity
.skip:  ld de,E_SIZE
        add ix,de
        djnz .next
        ret

; Without police in sight, the heat goes down one star every 5 seconds.
cool_down:
        ld a,(wanted)
        or a
        ret z
        call police_count
        or a
        ld hl,heat_timer
        jr z,.cool
        ld (hl),0
        ret
.cool:  inc (hl)
        ld a,(hl)
        cp 175
        ret c
        ld (hl),0
        ld hl,wanted
        dec (hl)
        ret

; Raises the wanted level by A stars (3 at most).
add_wanted:
        ld hl,wanted
        ld b,(hl)
        add a,(hl)
        cp 4
        jr c,.set
        ld a,3
.set:   ld (hl),a
        xor a
        ld (heat_timer),a
        ld a,b                  ; newly wanted: a few seconds to get away
        or a
        ld a,100
        jr z,.timer
        ld a,(police_timer)
        cp 25
        ret c
        ld a,25
.timer: ld (police_timer),a
        ret

; The pulsing marker on the objective.
draw_marker:
        call objective_zone
        call zone_here
        ret nc
        ld a,(frames)
        and 8
        ld hl,spr_marker0
        jr z,.frame
        ld hl,spr_marker1
.frame: ld bc,(zone_x)
        ld de,(zone_y)
        jp draw_sprite

; ---- Missions -------------------------------------------------------------

start_mission:
        ld a,(mission)
        add a,a
        ld e,a
        ld d,0
        ld hl,missions
        add hl,de
        ld a,(hl)
        inc hl
        ld h,(hl)
        ld l,a
        ld (mission_start),hl
restart_mission:
        ld hl,(mission_start)
        ld (step_ptr),hl
        xor a
        ld (timer_on),a
        ld (item_taken),a
        ld (fail_reason),a
        ld a,NO_ZONE
        ld (special_zone),a
        ld (item_zone),a
        ld a,1
        ld (hud_objective),a
        ret

; An empty step, before the first mission starts.
no_step:
        db ST_END,0,0,0
        dw 0

; The zone the current step leads to: A (NO_ZONE if none).
objective_zone:
        ld hl,(step_ptr)
        ld a,(hl)
        inc hl
        cp ST_GOTO
        jr z,.zone
        cp ST_PICKUP
        jr z,.zone
        cp ST_DELIVER
        jr z,.zone
        cp ST_LOSE
        jr z,.zone
        cp ST_STEAL
        jr nz,.none
        ld a,(hl)
        or a
        jr z,.none
        ld a,(ents+E_FLAGS)     ; the special car: where it waits
        and F_SPECIAL
        jr nz,.none
        ld a,(special_zone)
        ret
.zone:  ld a,(hl)
        ret
.none:  ld a,NO_ZONE
        ret

mission_update:
        ld a,(fail_reason)
        or a
        jp nz,mission_failed
        ld a,(timer_on)
        or a
        jr z,.step
        ld a,(frames)           ; real time: 50 frames a second
        ld hl,timer_last
        ld b,(hl)
        ld (hl),a
        sub b
        ld b,a
        ld a,(timer_sub)
        sub b
        jr nc,.tsub
.tsec:  ld hl,timer_secs        ; dec keeps the carry
        dec (hl)
        jr z,.tout
        add a,50
        jr nc,.tsec
.tsub:  ld (timer_sub),a
        jr .step
.tout:
        ld a,FAIL_TIME
        ld (fail_reason),a
        ret
.step:  ld ix,(step_ptr)
        ld a,(ix+0)
        cp ST_END
        jp z,mission_complete
        cp ST_BRIEF
        jr nz,.steal
        ld l,(ix+4)
        ld h,(ix+5)
        call briefing
        jp .next
.steal: cp ST_STEAL
        jr nz,.goto
        ld a,(ents+E_TYPE)
        cp T_CAR
        ret nz
        ld a,(ix+1)
        or a
        jp z,.done
        ld a,(ents+E_FLAGS)
        and F_SPECIAL
        ret z
        jp .done
.goto:  cp ST_GOTO
        jr nz,.special
        ld a,(ix+2)
        or a
        jr z,.where
        ld b,T_CAR
        cp 1
        jr z,.mode
        ld b,T_PED
.mode:  ld a,(ents+E_TYPE)
        cp b
        ret nz
.where: ld a,(ix+1)
        call in_zone
        ret nc
        jp .done
.special:
        cp ST_SPECIAL
        jr nz,.pickup
        ld a,(ix+1)
        ld (special_zone),a
        ld a,(ix+2)
        ld (special_model),a
        jp .next
.pickup:
        cp ST_PICKUP
        jr nz,.wanted
        ld a,(item_taken)
        or a
        jr nz,.taken
        ld a,(ix+1)
        ld (item_zone),a
        ret
.taken: xor a
        ld (item_taken),a
        jr .done
.wanted:
        cp ST_WANTED
        jr nz,.lose
        ld a,(ix+1)
        call add_wanted
        jr .next
.lose:  cp ST_LOSE
        jr nz,.timer
        ld a,(wanted)
        or a
        ret nz
        jr .done
.timer: cp ST_TIMER
        jr nz,.deliver
        ld a,(ix+1)
        ld (timer_secs),a
        or a
        jr z,.off
        ld a,1
.off:   ld (timer_on),a
        ld a,50
        ld (timer_sub),a
        ld a,(frames)
        ld (timer_last),a
        jr .next
.deliver:
        cp ST_DELIVER
        jr nz,.reward
        ld a,(ents+E_FLAGS)
        and F_SPECIAL
        ret z
        ld a,(ix+1)
        call in_zone
        ret nc
        call drop_car
        jr .done
.reward:
        cp ST_REWARD
        jr nz,.next
        ld l,(ix+1)
        ld h,(ix+2)
        ld de,(money)
        add hl,de
        jr nc,.rich
        ld hl,65535
.rich:  ld (money),hl
        xor a
        ld (timer_on),a
        ld a,SFX_PASSED
        call play_sfx
        ld e,(ix+4)
        ld d,(ix+5)
        ld hl,text_passed
        call banner
        jr .next
.done:  ld a,SFX_OBJECTIVE
        call play_sfx
.next:  ld hl,(step_ptr)
        ld de,STEP_SIZE
        add hl,de
        ld (step_ptr),hl
        ld a,1
        ld (hud_objective),a
        jp .step

; The player hands the car over: it is taken away, the player is on foot.
drop_car:
        ld ix,ents
        ld (ix+E_TYPE),T_PED
        ld (ix+E_MODEL),0
        ld (ix+E_STATE),S_WALK
        ld (ix+E_FLAGS),F_PLAYER
        ld (ix+E_SPEED),0
        ld a,NO_ZONE
        ld (special_zone),a
        ret

; Carry set if the player is in zone A.
in_zone:
        call zone_centre        ; HL: the zone's record
        push hl
        ld hl,(org_x)
        ld de,(ents+E_X)
        add hl,de
        call .tile
        ld b,a                  ; column
        ld hl,(org_y)
        ld de,(ents+E_Y)
        add hl,de
        call .tile
        ld c,a                  ; row
        pop hl
        ld a,b
        sub (hl)
        inc hl
        jr c,.no
        inc hl
        cp (hl)                 ; width
        jr nc,.no
        dec hl
        ld a,c
        sub (hl)
        jr c,.no
        inc hl
        inc hl
        cp (hl)                 ; height
        ret
.no:    or a
        ret
.tile:  srl h
        rr l
        srl h
        rr l
        srl h
        rr l
        srl h
        rr l
        ld a,l
        ret

mission_complete:
        ld hl,mission
        inc (hl)
        ld a,(hl)
        cp MISSION_COUNT
        jp nc,the_end
        call start_mission
        jp mission_update

mission_failed:
        xor a
        ld (wanted),a
        ld a,(fail_reason)
        cp FAIL_BUSTED
        jr nz,.failed
        ld hl,text_busted
        ld de,text_busted2
        call banner
        ld hl,(money)
        ld de,500
        or a
        sbc hl,de
        jr nc,.fine
        ld hl,0
.fine:  ld (money),hl
        ; back to the motel, on foot
        xor a
        ld (scr_x),a
        ld (scr_y),a
        ld hl,MOTEL_X
        ld de,MOTEL_Y
        call reset_player
        call enter_screen
        jr .again
.failed:
        ld hl,text_failed
        ld de,text_time
        cp FAIL_TIME
        jr z,.why
        ld de,text_wrecked
.why:   call banner
        ld a,(ents+E_FLAGS)     ; the mission's car is not special any more
        and ~F_SPECIAL
        ld (ents+E_FLAGS),a
        call clear_entities
.again: call restart_mission
        jp hud_full

; ---- Message boxes ----------------------------------------------------------

; A box on the playfield: lines A to A+B-1, bytes E to E+D-1.
box:
        push de
        push bc
        push af
        ld c,PAPER
        call fill_box
        pop af                  ; a neon frame
        pop bc
        pop de
        push de
        push bc
        push af
        ld b,2
        ld c,FRAME
        call fill_box
        pop af
        pop bc
        pop de
        add a,b
        sub 2
        ld b,2
        ld c,FRAME
        jp fill_box

; Banner: two lines of text in the middle of the playfield for 2 seconds.
banner:
        push de
        push hl
        ld a,64
        ld b,44
        ld e,6
        ld d,68
        call box
        ld a,PEN_NEON
        ld c,PEN_PAPER
        call text_colour
        pop hl
        ld c,74
        call print_centred
        ld a,PEN_WHITE
        ld c,PEN_PAPER
        call text_colour
        pop hl
        ld c,90
        call print_centred
        ld a,100
        call wait_frames
        jp redraw

; The briefing of a mission (HL), until fire is pressed.
briefing:
        push hl
        ld a,SFX_BRIEF
        call play_sfx
        ld a,14
        ld b,150
        ld e,2
        ld d,76
        call box
        ld a,PEN_NEON
        ld c,PEN_PAPER
        call text_colour
        pop hl
        ld c,24
.line:  push bc
        ld de,line_text
.copy:  ld a,(hl)
        inc hl
        cp 254
        jr z,.end
        cp 255
        jr z,.end
        ld (de),a
        inc de
        jr .copy
.end:   ex af,af'
        ld a,255
        ld (de),a
        pop bc
        push hl
        push bc
        ld hl,line_text
        call print_centred
        ld a,PEN_WHITE
        ld c,PEN_PAPER
        call text_colour
        pop bc
        pop hl
        ld a,c
        add a,11
        ld c,a
        ex af,af'
        cp 255
        jr nz,.line
        ld a,PEN_CYAN
        ld c,PEN_PAPER
        call text_colour
        ld hl,text_fire
        ld c,146
        call print_centred
        call wait_fire
        ; fall through

; Draws the playfield again after a message.
redraw:
        call build_screen
        jp hud_full

; ---- Status panel -------------------------------------------------------------

; Clears the panel and draws all of it.
hud_full:
        ld a,HUD_LINE
        ld b,24
        ld c,PAPER
        ld e,0
        ld d,80
        call fill_box
        ld hl,&ffff
        ld (hud_money),hl
        ld a,255
        ld (hud_wanted),a
        ld (hud_secs),a
        ld (hud_arrow),a
        ld a,1
        ld (hud_objective),a
        ; fall through

hud_update:
        ld a,(hud_objective)
        or a
        call nz,hud_objective_text
        call hud_arrow_text
        ld hl,(money)
        ld de,(hud_money)
        or a
        sbc hl,de
        add hl,de
        call nz,hud_money_text
        ld a,(wanted)
        ld hl,hud_wanted
        cp (hl)
        call nz,hud_stars
        ld a,(timer_on)
        or a
        ld a,(timer_secs)
        jr nz,.secs
        ld a,254
.secs:  ld hl,hud_secs
        cp (hl)
        call nz,hud_timer
        ret

; Clears panel line A (8 lines) between bytes E and E+D-1.
hud_clear:
        ld b,8
        ld c,PAPER
        jp fill_box

hud_objective_text:
        xor a
        ld (hud_objective),a
        ld a,255
        ld (hud_arrow),a
        ld a,HUD_LINE
        ld e,0
        ld d,80
        call hud_clear
        ld a,HUD_LINE+8
        ld e,0
        ld d,80
        call hud_clear
        ld hl,(step_ptr)
        ld a,(hl)
        cp ST_END
        ret z
        cp ST_BRIEF
        ret z
        ld de,4
        add hl,de
        ld a,(hl)
        inc hl
        ld h,(hl)
        ld l,a
        or h
        ret z
        push hl
        ld a,PEN_YELLOW
        ld c,PEN_PAPER
        call text_colour
        pop hl
        ld bc,1*256+HUD_LINE
        jp print_both

; The arrow to the objective and its name.
hud_arrow_text:
        call objective_zone
        cp NO_ZONE
        jr nz,.zone
        ld a,(hud_arrow)
        cp NO_ZONE
        ret z
        ld (hud_arrow),a
        ld a,HUD_LINE+8
        ld e,0
        ld d,80
        jp hud_clear
.zone:  ld (arrow_zone),a
        call zone_centre
        push hl
        ; from the player to the zone's centre
        ld hl,(zone_x)
        ld de,(ents+E_X)
        or a
        sbc hl,de
        ld (arrow_dx),hl
        ld hl,(zone_y)
        ld de,(ents+E_Y)
        or a
        sbc hl,de
        ld (arrow_dy),hl
        call arrow_char
        pop hl
        ld b,a
        ld a,(arrow_zone)
        add a,a
        add a,a
        add a,a
        add a,b                 ; the zone and the arrow: redraw when they change
        ld c,a
        ld a,(hud_arrow)
        cp c
        ret z
        ld a,c
        ld (hud_arrow),a
        push hl
        push bc
        ld a,HUD_LINE+8
        ld e,0
        ld d,80
        call hud_clear
        ld a,PEN_NEON
        ld c,PEN_PAPER
        call text_colour
        pop bc
        ld a,b
        ld (arrow_text),a
        ld a,255
        ld (arrow_text+1),a
        ld hl,arrow_text
        ld bc,1*256+HUD_LINE+8
        call print_both
        ld a,PEN_CYAN
        ld c,PEN_PAPER
        call text_colour
        pop hl
        ld de,4
        add hl,de
        ld a,(hl)
        inc hl
        ld h,(hl)
        ld l,a
        ld bc,7*256+HUD_LINE+8
        jp print_both

; The arrow pointing along (arrow_dx, arrow_dy): A, a character.
arrow_char:
        ld hl,(arrow_dx)
        call abs_hl
        ld (arrow_adx),hl
        ld hl,(arrow_dy)
        call abs_hl
        ld (arrow_ady),hl
        ; close enough: a star
        ld de,24
        or a
        sbc hl,de
        jr nc,.far
        ld hl,(arrow_adx)
        or a
        sbc hl,de
        ld a,CHAR_STAR
        ret c
.far:   ld hl,(arrow_ady)       ; |dx| > 2|dy|: left or right
        add hl,hl
        ld de,(arrow_adx)
        or a
        sbc hl,de
        jr nc,.notx
        ld a,(arrow_dx+1)
        bit 7,a
        ld a,CHAR_RIGHT
        ret z
        ld a,CHAR_LEFT
        ret
.notx:  ld hl,(arrow_adx)       ; |dy| > 2|dx|: up or down
        add hl,hl
        ld de,(arrow_ady)
        or a
        sbc hl,de
        jr nc,.diag
        ld a,(arrow_dy+1)
        bit 7,a
        ld a,CHAR_DOWN
        ret z
        ld a,CHAR_UP
        ret
.diag:  ld a,(arrow_dy+1)
        bit 7,a
        jr nz,.up
        ld a,(arrow_dx+1)
        bit 7,a
        ld a,CHAR_DOWNRIGHT
        ret z
        ld a,CHAR_DOWNLEFT
        ret
.up:    ld a,(arrow_dx+1)
        bit 7,a
        ld a,CHAR_UPRIGHT
        ret z
        ld a,CHAR_UPLEFT
        ret

hud_money_text:
        ld (hud_money),hl
        ld a,0
        call format_number
        ld hl,num_text          ; no spaces between the $ and the number
.skip:  ld a,(hl)
        cp CHAR_SPACE
        jr nz,.left
        inc hl
        jr .skip
.left:  ld de,num_text
        ld bc,6
        ldir
        ld a,CHAR_DOLLAR
        ld (money_text),a
        ld a,HUD_LINE+16
        ld e,0
        ld d,20
        call hud_clear
        ld a,PEN_WHITE
        ld c,PEN_PAPER
        call text_colour
        ld hl,money_text
        ld bc,1*256+HUD_LINE+16
        jp print_both

hud_stars:
        ld (hud_wanted),a
        ld a,PEN_VIOLET
        ld c,PEN_PAPER
        call text_colour
        ld hl,text_stars
        ld bc,22*256+HUD_LINE+16
        call print_both
        ld a,(wanted)
        or a
        ret z
        ld b,a
        ld hl,text_stars+3
        ld a,l
        sub b
        ld l,a
        ld a,h
        sbc a,0
        ld h,a
        push hl
        ld a,PEN_RED
        ld c,PEN_PAPER
        call text_colour
        pop hl
        ld a,(wanted)
        ld b,a
        add a,a
        add a,b
        neg
        add a,22+9
        ld b,a
        ld c,HUD_LINE+16
        jp print_both

hud_timer:
        ld (hud_secs),a
        cp 254
        jr nz,.show
        ld a,HUD_LINE+16
        ld e,40
        ld d,20
        jp hud_clear
.show:  ; minutes and seconds
        ld c,0
.min:   sub 60
        jr c,.sec
        inc c
        jr .min
.sec:   add a,60
        ld b,0
.ten:   sub 10
        jr c,.unit
        inc b
        jr .ten
.unit:  add a,10+CHAR_0
        ld (time_text+4),a
        ld a,CHAR_SPACE
        ld (time_text),a
        ld a,CHAR_COLON
        ld (time_text+2),a
        ld a,255
        ld (time_text+5),a
        ld a,b
        add a,CHAR_0
        ld (time_text+3),a
        ld a,c
        add a,CHAR_0
        ld (time_text+1),a
        ld a,PEN_YELLOW
        ld c,PEN_PAPER
        ld a,(timer_secs)
        cp 11
        ld a,PEN_YELLOW
        jr nc,.colour
        ld a,PEN_RED
.colour:
        call text_colour
        ld hl,time_text
        ld bc,43*256+HUD_LINE+16
        jp print_both

; ---- Title and ending -------------------------------------------------------

show_title:
        call black_palette
        ld a,RAM_TITLE
        call set_ram
        ld hl,&4000
        ld de,&c000
        ld bc,&4000
        ldir
        ld a,RAM_MAIN
        call set_ram
        ld a,&c0
        ld (back),a
        call show_screen
        jp set_palette

title_screen:
        ld sp,&0100             ; also when coming back from the end of the game
        call stop_music
        call show_title
        ld a,MUSIC_TITLE
        call play_music
        ld a,PEN_YELLOW
        ld c,PEN_PAPER
        call text_colour
        ld hl,text_title1
        ld c,177
        call print_centred
        ld a,PEN_CYAN
        ld c,PEN_PAPER
        call text_colour
        ld hl,text_title2
        ld c,190
        call print_centred
        call wait_fire
        call stop_music
        jp new_game

the_end:
        call stop_music
        ld a,MUSIC_TITLE
        call play_music
        call show_title
        ld a,18
        ld b,146
        ld e,4
        ld d,72
        call box
        ld a,PEN_NEON
        ld c,PEN_PAPER
        call text_colour
        ld hl,text_end
        ld c,30
.line:  push bc
        ld de,line_text
.copy:  ld a,(hl)
        inc hl
        cp 254
        jr z,.end
        cp 255
        jr z,.end
        ld (de),a
        inc de
        jr .copy
.end:   ex af,af'
        ld a,255
        ld (de),a
        pop bc
        push hl
        push bc
        ld hl,line_text
        call print_centred
        ld a,PEN_WHITE
        ld c,PEN_PAPER
        call text_colour
        pop bc
        pop hl
        ld a,c
        add a,12
        ld c,a
        ex af,af'
        cp 255
        jr nz,.line
        ; the money made
        ld hl,(money)
        xor a
        call format_number
        ld a,CHAR_DOLLAR
        ld (money_text),a
        ld a,PEN_YELLOW
        ld c,PEN_PAPER
        call text_colour
        ld hl,money_text
        ld c,150
        call print_centred
        call wait_fire
        jp title_screen
