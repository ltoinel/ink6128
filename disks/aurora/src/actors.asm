; ---- Actors: raiders, hunters, drifters, colonists, shots, mines, sparks -------
;
; Every actor has its world x at offset 1 (a word, units), its line at 3,
; and its speeds at 4 (x, signed units) and 5 (y, signed lines).

ACT_X    equ 1
ACT_Y    equ 3
ACT_VX   equ 4
ACT_VY   equ 5

; Enemy
E_TYPE   equ 0
E_X      equ 1
E_Y      equ 3
E_VX     equ 4
E_VY     equ 5
E_STATE  equ 6
E_TARGET equ 7                  ; the colonist it is after, 255 for none
E_TIMER  equ 8
E_FIRE   equ 9
E_INDEX  equ 10
E_SIZE   equ 11

T_RAIDER  equ 1
T_HUNTER  equ 2
T_DRIFTER equ 3

R_SEEK   equ 0                  ; raider states
R_LIFT   equ 1

; Colonist
C_STATE  equ 0
C_X      equ 1
C_Y      equ 3
C_VY     equ 5
C_DIR    equ 6
C_FROM   equ 7                  ; the line its fall started from
C_HOLDER equ 8                  ; the raider that took it
C_SIZE   equ 9

C_NONE    equ 0
C_WALK    equ 1
C_TAKEN   equ 2
C_FALLING equ 3
C_CARRIED equ 4                 ; by the ship

; Shot or mine
B_LIFE   equ 0
B_KIND   equ 6
B_SIZE   equ 7
K_SHOT   equ 0
K_MINE   equ 1

; Spark
P_LIFE   equ 0
P_COL    equ 6
P_SIZE   equ 7

; ---- Moving ----------------------------------------------------------------------

; Moves actor IX by its speeds, round the planet. Uses A, DE, HL.
move_actor:
        ld l,(ix+ACT_X)
        ld h,(ix+ACT_X+1)
        ld a,(ix+ACT_VX)
        ld e,a
        rla
        sbc a,a
        ld d,a
        add hl,de
        ld a,h
        and &0f
        ld (ix+ACT_X+1),a
        ld (ix+ACT_X),l
        ld a,(ix+ACT_Y)
        add a,(ix+ACT_VY)
        ld (ix+ACT_Y),a
        ret

; A random speed of magnitude A, either way, in A. Uses B.
either_way:
        ld b,a
        call random
        rra
        ld a,b
        ret nc
        neg
        ret

; ---- Enemies ---------------------------------------------------------------------

update_enemies:
        ld ix,enemies
        ld b,MAX_ENEMIES
.enemy: push bc
        ld a,(ix+E_TYPE)
        or a
        jr z,.next
        cp T_RAIDER
        call z,raider
        ld a,(ix+E_TYPE)
        cp T_HUNTER
        call z,hunter
        ld a,(ix+E_TYPE)
        cp T_DRIFTER
        call z,drifter
        ld a,(ix+E_TYPE)
        or a
        jr z,.next
        call move_actor
        ; within the playfield
        ld a,(ix+E_Y)
        cp ENEMY_TOP
        jr nc,.low
        ld (ix+E_Y),ENEMY_TOP
        jr .hit
.low:   cp ENEMY_BOTTOM+1
        jr c,.hit
        ld (ix+E_Y),ENEMY_BOTTOM
.hit:   call enemy_hits_ship
.next:  ld de,E_SIZE
        add ix,de
        pop bc
        djnz .enemy
        ret

; A raider looks for a colonist on the ground, comes down on it, takes it
; up to the sky and turns into a hunter there.
raider:
        ld a,(ix+E_STATE)
        cp R_LIFT
        jp z,.lift
        ; cruise at its height, and shoot now and then
        ld (ix+E_VY),0
        ld a,(ix+E_Y)
        cp RAIDER_CRUISE
        jr nc,.target
        ld (ix+E_VY),1
.target:
        ld a,RAIDER_FIRE
        call maybe_shoot
        ld a,(ix+E_TARGET)
        cp 255
        jr nz,.chase
        call random
        and 15
        ret nz
        call pick_colonist
        ld (ix+E_TARGET),a
        ret
.chase: call colonist_iy
        ld a,(iy+C_STATE)
        cp C_WALK
        jr z,.go
        ld (ix+E_TARGET),255    ; someone else took it
        ld a,RAIDER_SPEED
        call either_way
        ld (ix+E_VX),a
        ret
.go:    ; from the raider's middle to the colonist
        ld l,(ix+E_X)
        ld h,(ix+E_X+1)
        ld de,RAIDER_MIDDLE
        add hl,de
        ld e,(iy+C_X)
        ld d,(iy+C_X+1)
        call world_delta        ; HL: colonist - raider
        ld a,h
        or a
        jr z,.right
        inc a
        jr nz,.far
        ld a,l
        cp &100-GRAB_RANGE
        jr c,.far
        jr .above
.right: ld a,l
        cp GRAB_RANGE
        jr nc,.far
.above: ; over it: come down, take it at the bottom
        ld (ix+E_VX),0
        ld (ix+E_VY),RAIDER_DIVE
        ld a,(ix+E_Y)
        cp GRAB_Y
        ret c
        ld (ix+E_STATE),R_LIFT
        ld (iy+C_STATE),C_TAKEN
        ld a,(ix+E_INDEX)
        ld (iy+C_HOLDER),a
        ld a,SFX_GRAB
        jp play_sfx
.far:   ld a,RAIDER_SPEED
        bit 7,h
        jr z,.vx
        neg
.vx:    ld (ix+E_VX),a
        ret
.lift:  ld (ix+E_VX),0
        ld (ix+E_VY),RAIDER_CLIMB
        ld a,(ix+E_Y)
        cp ENEMY_TOP+2
        ret nc
        ; at the top of the sky: the colonist is lost, the raider turns
        ld a,(ix+E_TARGET)
        call colonist_iy
        ld (iy+C_STATE),C_NONE
        ld (ix+E_TYPE),T_HUNTER
        ld (ix+E_STATE),0
        ld (ix+E_TARGET),255
        ld a,SFX_MUTATE
        call play_sfx
        jp colonist_lost

; A hunter flies at the ship, wavering, and shoots often.
hunter:
        ld a,HUNTER_FIRE
        call maybe_shoot
        call random
        and 3
        ret nz                  ; changes course a quarter of the time
        ld hl,(ship_x)
        ex de,hl
        ld l,(ix+E_X)
        ld h,(ix+E_X+1)
        call world_delta        ; HL: ship - hunter
        call random
        and 7
        add a,HUNTER_SPEED-4
        bit 7,h
        jr z,.vx
        neg
.vx:    ld (ix+E_VX),a
        ld a,(ship_y)
        sub (ix+E_Y)
        ld a,HUNTER_CLIMB
        jr nc,.vy
        ld a,&100-HUNTER_CLIMB
.vy:    ld (ix+E_VY),a
        call random
        and 7
        ret nz
        ld (ix+E_VY),0
        ret

; A drifter floats along, up and down, and leaves mines behind.
drifter:
        dec (ix+E_TIMER)
        jr nz,.mine
        ld (ix+E_TIMER),DRIFTER_TURN
        ld a,(ix+E_VY)
        neg
        ld (ix+E_VY),a
.mine:  dec (ix+E_FIRE)
        ret nz
        ld (ix+E_FIRE),MINE_EVERY
        call free_bullet
        ret c
        ld (iy+B_LIFE),MINE_LIFE
        ld (iy+B_KIND),K_MINE
        ld l,(ix+E_X)
        ld h,(ix+E_X+1)
        ld de,DRIFTER_MIDDLE
        add hl,de
        ld a,h
        and &0f
        ld h,a
        ld (iy+ACT_X),l
        ld (iy+ACT_X+1),h
        ld a,(ix+E_Y)
        add a,3
        ld (iy+ACT_Y),a
        ld (iy+ACT_VX),0
        ld (iy+ACT_VY),0
        ret

; With chance A in 256, enemy IX shoots at the ship, if both are on screen.
maybe_shoot:
        ld b,a
        call random
        cp b
        ret nc
        ld a,(ship_dead)
        or a
        ret nz
        ld l,(ix+E_X)
        ld h,(ix+E_X+1)
        call world_to_screen
        ret c
        bit 7,a
        ret nz
        cp 80
        ret nc
        call free_bullet
        ret c
        ld (iy+B_LIFE),SHOT_LIFE
        ld (iy+B_KIND),K_SHOT
        ld l,(ix+E_X)
        ld h,(ix+E_X+1)
        ld de,RAIDER_MIDDLE
        add hl,de
        ld a,h
        and &0f
        ld h,a
        ld (iy+ACT_X),l
        ld (iy+ACT_X+1),h
        ld a,(ix+E_Y)
        add a,4
        ld (iy+ACT_Y),a
        ; towards the ship
        ld hl,(ship_x)
        ex de,hl
        ld l,(iy+ACT_X)
        ld h,(iy+ACT_X+1)
        call world_delta        ; HL: ship - shot
        ld a,SHOT_SPEED
        bit 7,h
        jr z,.vx
        neg
.vx:    ld (iy+ACT_VX),a
        ld a,(ship_y)
        add a,3
        sub (iy+ACT_Y)          ; lines to the ship
        sra a
        sra a
        sra a
        sra a                   ; a sixteenth
        cp 3
        jr c,.vy                ; 0, 1 or 2
        cp &fe
        jr nc,.vy               ; -2 or -1
        bit 7,a
        ld a,2
        jr z,.vy
        ld a,&fe
.vy:    ld (iy+ACT_VY),a
        ld a,SFX_SHOT
        jp play_sfx

; Ends the ship (and enemy IX) when they meet.
enemy_hits_ship:
        ld a,(ship_dead)
        or a
        ret nz
        ld a,(ship_safe)
        or a
        ret nz
        ld a,(ship_y)
        add a,SHIP_HEIGHT
        sub (ix+E_Y)
        ret c
        ret z                   ; above it
        cp SHIP_HEIGHT+ENEMY_HEIGHT
        ret nc                  ; below it
        ld l,(ix+E_X)
        ld h,(ix+E_X+1)
        call world_to_screen
        ret c
        add a,32
        ld c,a
        ld a,(cam_lead)
        add a,32+SHIP_WIDTH
        sub c
        ret c
        ret z                   ; left of the ship
        cp SHIP_WIDTH+ENEMY_WIDTH
        ret nc                  ; right of it
        call kill_ship
        jp kill_enemy

; Destroys enemy IX: points, sparks, and the colonist it held falls.
kill_enemy:
        ld a,(ix+E_TYPE)
        cp T_DRIFTER
        ld de,DRIFTER_POINTS
        ld b,COLOUR_ORANGE
        jr z,.score
        ld de,RAIDER_POINTS
        ld b,COLOUR_GREEN
        cp T_RAIDER
        jr z,.score
        ld b,COLOUR_MAGENTA
.score: push bc
        call add_score
        pop bc
        ld a,(ix+E_TYPE)
        cp T_RAIDER
        jr nz,.boom
        ld a,(ix+E_STATE)
        cp R_LIFT
        jr nz,.boom
        ld a,(ix+E_TARGET)
        call colonist_iy
        ld a,(iy+C_STATE)
        cp C_TAKEN
        jr nz,.boom
        ld (iy+C_STATE),C_FALLING
        ld a,(iy+C_Y)
        ld (iy+C_FROM),a
        ld (iy+C_VY),0
.boom:  ld (ix+E_TYPE),0
        ld e,b
        ld l,(ix+E_X)
        ld h,(ix+E_X+1)
        ld a,(ix+E_Y)
        add a,4
        ld c,a
        ld b,ENEMY_SPARKS
        push ix
        call explode
        pop ix
        ld a,SFX_BOOM
        jp play_sfx

; A free shot slot in IY; carry set when there is none.
free_bullet:
        ld iy,bullets
        ld b,MAX_BULLETS
        ld de,B_SIZE
.slot:  ld a,(iy+B_LIFE)
        or a
        ret z                   ; carry clear
        add iy,de
        djnz .slot
        scf
        ret

; ---- Raiders arriving -------------------------------------------------------------

spawn_tick:
        ld a,(ship_dead)
        or a
        ret nz
        ld hl,spawn_timer
        dec (hl)
        ret nz
        ld (hl),SPAWN_EVERY
        ; how many are in the sky?
        ld ix,enemies
        ld b,MAX_ENEMIES
        ld c,0
        ld de,E_SIZE
.count: ld a,(ix+E_TYPE)
        or a
        jr z,.c1
        inc c
.c1:    add ix,de
        djnz .count
        ld a,c
        cp SPAWN_QUICK
        jr nc,.many
        ld (hl),SPAWN_SOON      ; few of them: the next one comes soon
.many:  cp MAX_ACTIVE
        ret nc
        ; a drifter now and then, else a raider
        ld a,(reserve_drifters)
        or a
        jr z,.raider
        call random
        and 3
        jr z,.drifter
.raider:
        ld a,(reserve_raiders)
        or a
        jr nz,.r
        ld a,(reserve_drifters)
        or a
        ret z
        jr .drifter
.r:     dec a
        ld (reserve_raiders),a
        ld c,T_RAIDER
        jr .slot
.drifter:
        ld hl,reserve_drifters
        dec (hl)
        ld c,T_DRIFTER
.slot:  ; a free slot
        ld ix,enemies
        ld b,MAX_ENEMIES
        ld de,E_SIZE
        xor a
.free:  ld (spawn_index),a
        ld a,(ix+E_TYPE)
        or a
        jr z,.found
        add ix,de
        ld a,(spawn_index)
        inc a
        djnz .free
        ret
.found: ld (ix+E_TYPE),c
        ld a,(spawn_index)
        ld (ix+E_INDEX),a
        ld (ix+E_STATE),0
        ld (ix+E_TARGET),255
        ld (ix+E_TIMER),DRIFTER_TURN
        ld (ix+E_FIRE),MINE_EVERY
        ; far from the ship: on the other half of the planet, give or take
        call random
        ld l,a
        call random
        and 7
        add a,4
        ld h,a                  ; 1024 to 3071 units away
        ld de,(ship_x)
        add hl,de
        ld a,h
        and &0f
        ld (ix+E_X+1),a
        ld (ix+E_X),l
        call random
        and 63
        add a,ENEMY_TOP+4
        ld (ix+E_Y),a
        ld (ix+E_VY),0
        ld a,(ix+E_TYPE)
        cp T_DRIFTER
        ld a,DRIFTER_SPEED
        jr z,.speed
        ld a,RAIDER_SPEED
.speed: call either_way
        ld (ix+E_VX),a
        ld a,(ix+E_TYPE)
        cp T_DRIFTER
        ret nz
        ld (ix+E_VY),1
        ret

; ---- Colonists -----------------------------------------------------------------------

; Eight colonists, spread round the planet.
new_colonists:
        ld ix,colonists
        ld b,MAX_COLONISTS
        ld c,0
.one:   push bc
        ld (ix+C_STATE),C_WALK
        call random
        ld l,a
        ld a,c
        add a,a                 ; 512 units apart
        ld h,a
        ld (ix+C_X),l
        ld (ix+C_X+1),h
        ld (ix+C_Y),GROUND_Y
        ld (ix+C_VY),0
        ld a,COLONIST_SPEED
        call either_way
        ld (ix+C_DIR),a
        ld de,C_SIZE
        add ix,de
        pop bc
        inc c
        djnz .one
        ret

; Colonist A in IY. Uses DE.
colonist_iy:
        push hl
        ld l,a
        ld h,0
        ld d,h
        ld e,l
        add hl,hl
        add hl,hl
        add hl,hl
        add hl,de               ; * 9
        ld de,colonists
        add hl,de
        push hl
        pop iy
        pop hl
        ret

; Colonist A in IX.
colonist_address:
        call colonist_iy
        push iy
        pop ix
        ret

; A colonist walking on the ground, picked at random, in A (255: none).
pick_colonist:
        call random
        and MAX_COLONISTS-1
        ld c,a
        ld b,MAX_COLONISTS
.try:   ld a,c
        call colonist_iy
        ld a,(iy+C_STATE)
        cp C_WALK
        ld a,c
        ret z
        inc c
        ld a,c
        and MAX_COLONISTS-1
        ld c,a
        djnz .try
        ld a,255
        ret

; Colonists alive, in A.
count_colonists:
        ld hl,colonists
        ld b,MAX_COLONISTS
        ld c,0
        ld de,C_SIZE
.one:   ld a,(hl)
        or a
        jr z,.next
        inc c
.next:  add hl,de
        djnz .one
        ld a,c
        ret

; A colonist died: when none is left, the planet is lost and every raider
; turns hunter.
colonist_lost:
        call count_colonists
        or a
        ret nz
        ld a,(planet_lost)
        or a
        ret nz
        inc a
        ld (planet_lost),a
        push ix
        ld ix,enemies
        ld b,MAX_ENEMIES
        ld de,E_SIZE
.enemy: ld a,(ix+E_TYPE)
        cp T_RAIDER
        jr nz,.next
        ld (ix+E_TYPE),T_HUNTER
.next:  add ix,de
        djnz .enemy
        pop ix
        ld hl,txt_lost
        ld a,COLOUR_RED
        jp show_message

update_colonists:
        ld ix,colonists
        ld b,MAX_COLONISTS
        ld c,0
.one:   push bc
        ld a,c
        ld (colonist_index),a
        ld a,(ix+C_STATE)
        cp C_WALK
        call z,colonist_walk
        ld a,(ix+C_STATE)
        cp C_TAKEN
        call z,colonist_taken
        ld a,(ix+C_STATE)
        cp C_FALLING
        call z,colonist_fall
        ld de,C_SIZE
        add ix,de
        pop bc
        inc c
        djnz .one
        ret

colonist_walk:
        ld a,(ticks)
        and 3
        ret nz
        call random
        and 63
        jr nz,.step
        ld a,(ix+C_DIR)
        neg
        ld (ix+C_DIR),a
.step:  ld a,(ix+C_DIR)
        ld (ix+ACT_VX),a
        ld (ix+ACT_VY),0
        jp move_actor

; Hangs under the raider that took it.
colonist_taken:
        ld a,(ix+C_HOLDER)
        ld l,a
        ld h,0
        ld d,h
        ld e,l
        add hl,hl
        add hl,de               ; * 3
        add hl,hl
        add hl,hl               ; * 12
        or a
        sbc hl,de               ; * 11
        ld de,enemies
        add hl,de
        push hl
        pop iy
        ld a,(iy+E_TYPE)
        cp T_RAIDER
        jr nz,.drop
        ld l,(iy+E_X)
        ld h,(iy+E_X+1)
        ld de,RAIDER_MIDDLE
        add hl,de
        ld a,h
        and &0f
        ld (ix+C_X+1),a
        ld (ix+C_X),l
        ld a,(iy+E_Y)
        add a,ENEMY_HEIGHT
        ld (ix+C_Y),a
        ret
.drop:  ld (ix+C_STATE),C_FALLING
        ld a,(ix+C_Y)
        ld (ix+C_FROM),a
        ld (ix+C_VY),0
        ret

; Falls, faster and faster; the ship can catch it; it lands well from low
; enough, and dies from too high.
colonist_fall:
        ld a,(ticks)
        and 1
        jr nz,.move
        ld a,(ix+C_VY)
        cp FALL_MAX
        jr nc,.move
        inc (ix+C_VY)
.move:  ld a,(ix+C_Y)
        add a,(ix+C_VY)
        ld (ix+C_Y),a
        ; caught by the ship?
        call ship_touches
        jr nc,.ground
        ld a,(carrying)
        cp 255
        jr nz,.ground
        ld (ix+C_STATE),C_CARRIED
        ld a,(colonist_index)
        ld (carrying),a
        ld de,CATCH_POINTS
        call add_score
        ld a,SFX_CATCH
        jp play_sfx
.ground:
        ld a,(ix+C_Y)
        cp GROUND_Y
        ret c
        ld (ix+C_Y),GROUND_Y
        ld a,(ix+C_FROM)
        cp SAFE_FALL
        jr c,.dies
        ld (ix+C_STATE),C_WALK
        ld de,LAND_POINTS
        call add_score
        ld a,SFX_LAND
        jp play_sfx
.dies:  ld (ix+C_STATE),C_NONE
        ld l,(ix+C_X)
        ld h,(ix+C_X+1)
        ld c,GROUND_Y+3
        ld b,8
        ld e,COLOUR_YELLOW
        push ix
        call explode
        pop ix
        jp colonist_lost

; Carry set when colonist IX touches the ship.
ship_touches:
        ld a,(ship_dead)
        or a
        ret nz                  ; carry clear (or A was 0)
        ld a,(ship_y)
        add a,SHIP_HEIGHT
        sub (ix+C_Y)
        jr c,.no
        jr z,.no
        cp SHIP_HEIGHT+COLONIST_HEIGHT
        jr nc,.no
        ld l,(ix+C_X)
        ld h,(ix+C_X+1)
        call world_to_screen
        jr c,.no
        add a,32
        ld c,a
        ld a,(cam_lead)
        add a,32+SHIP_WIDTH
        sub c
        jr c,.no
        jr z,.no
        cp SHIP_WIDTH+COLONIST_WIDTH
        ret                     ; carry set when it touches
.no:    or a
        ret

; The colonist the ship carries hangs under it; low enough, it is set down.
carry_colonist:
        ld a,(carrying)
        cp 255
        ret z
        call colonist_address
        ld hl,(ship_x)
        ld de,2*8
        add hl,de
        ld a,h
        and &0f
        ld (ix+C_X+1),a
        ld (ix+C_X),l
        ld a,(ship_y)
        add a,SHIP_HEIGHT+1
        ld (ix+C_Y),a
        cp GROUND_Y
        ret c
        ld (ix+C_Y),GROUND_Y
        ld (ix+C_STATE),C_WALK
        ld a,255
        ld (carrying),a
        ld de,LAND_POINTS*2
        call add_score
        ld a,SFX_LAND
        jp play_sfx

; ---- Shots and mines -----------------------------------------------------------------

update_bullets:
        ld ix,bullets
        ld b,MAX_BULLETS
.one:   push bc
        ld a,(ix+B_LIFE)
        or a
        jr z,.next
        dec (ix+B_LIFE)
        call move_actor
        ld a,(ix+ACT_Y)
        cp PLAY_TOP
        jr c,.gone
        cp 198
        jr nc,.gone
        ; the ship hit?
        ld a,(ship_dead)
        or a
        jr nz,.next
        ld a,(ship_safe)
        or a
        jr nz,.next
        ld a,(ix+ACT_Y)
        ld hl,ship_y
        sub (hl)
        jr c,.next
        cp SHIP_HEIGHT
        jr nc,.next
        ld l,(ix+ACT_X)
        ld h,(ix+ACT_X+1)
        call world_to_screen
        jr c,.next
        ld hl,cam_lead
        sub (hl)
        jr c,.next
        cp SHIP_WIDTH
        jr nc,.next
        call kill_ship
.gone:  ld (ix+B_LIFE),0
.next:  ld de,B_SIZE
        add ix,de
        pop bc
        djnz .one
        ret

; ---- Sparks -----------------------------------------------------------------------------

update_particles:
        ld ix,particles
        ld b,MAX_PARTICLES
.one:   push bc
        ld a,(ix+P_LIFE)
        or a
        jr z,.next
        dec (ix+P_LIFE)
        call move_actor
        ld a,(ix+ACT_Y)
        cp PLAY_TOP
        jr c,.gone
        cp 200
        jr c,.next
.gone:  ld (ix+P_LIFE),0
.next:  ld de,P_SIZE
        add ix,de
        pop bc
        djnz .one
        ret

; B sparks of colour E fly from x HL (units), line C. Keeps IX, uses the rest.
explode:
        push ix
        call .sparks
        pop ix
        ret
.sparks:
        ld a,e
        ld (spark_colour),a
        ld ix,particles
        ld a,MAX_PARTICLES
.slot:  ld (spark_left),a
        ld a,(ix+P_LIFE)
        or a
        jr nz,.next
        push bc
        call random
        and 15
        add a,SPARK_LIFE
        ld (ix+P_LIFE),a
        ld (ix+ACT_X),l
        ld (ix+ACT_X+1),h
        ld (ix+ACT_Y),c
        ld a,(spark_colour)
        ld (ix+P_COL),a
        call random
        and 63
        sub 32
        ld (ix+ACT_VX),a
        call random
        and 7
        sub 4
        ld (ix+ACT_VY),a
        pop bc
        dec b
        ret z
.next:  ld de,P_SIZE
        add ix,de
        ld a,(spark_left)
        dec a
        jr nz,.slot
        ret
