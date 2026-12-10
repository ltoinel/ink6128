; ---- The blobs ----------------------------------------------------------------------
;
; A blob is a record of B_SIZE bytes in the blobs table; IX points at it.
; B_X is the column of its middle (its body covers B_X-2 to B_X+1), B_Y the
; line of its feet (its body covers B_Y-5 to B_Y). It walks a pixel every
; other update, on the updates of its phase, so that half of them move on
; each update.

B_STATE equ 0
B_X     equ 1
B_Y     equ 2
B_DIR   equ 3                   ; 1 right, -1 left
B_FLAGS equ 4
B_FALL  equ 5                   ; lines fallen
B_TIMER equ 6                   ; the state's own timer
B_COUNT equ 7                   ; the stretcher's bridge length
B_SPLIT equ 8                   ; updates before it splits, 0 if it does not
B_AUX   equ 9                   ; the bridge's next pixel; the squeezer's steps in air
B_PHASE equ 10
B_ANIM  equ 11
B_SIZE  equ 12

F_STICKY equ 0                  ; bits of B_FLAGS
F_BUBBLE equ 1

; States: the living ones first.
S_NONE    equ 0
S_WALK    equ 1
S_FALL    equ 2
S_FLOAT   equ 3
S_CLIMB   equ 4
S_BOUNCE  equ 5
S_STRETCH equ 6
S_MELT    equ 7
S_SQUEEZE equ 8
S_SPLAT   equ 9
S_HOME    equ 10
S_FIZZ    equ 11
S_LIVING  equ S_SPLAT           ; states below this one can take a role

; ---- An update of every blob ------------------------------------------------------

blobs_tick:
        call find_bouncers
        ld ix,blobs
        ld b,MAX_BLOBS
.blob:  push bc
        ld a,(ix+B_STATE)
        or a
        call nz,blob_tick
        ld de,B_SIZE
        add ix,de
        pop bc
        djnz .blob
        ret

; Lists the bouncers (column, line) for the walkers to turn at.
find_bouncers:
        ld hl,bouncers
        ld ix,blobs
        ld b,MAX_BLOBS
        ld c,0
        ld de,B_SIZE
.blob:  ld a,(ix+B_STATE)
        cp S_BOUNCE
        jr nz,.next
        ld a,c
        cp MAX_BOUNCERS
        jr nc,.next
        inc c
        ld a,(ix+B_X)
        ld (hl),a
        inc hl
        ld a,(ix+B_Y)
        ld (hl),a
        inc hl
.next:  add ix,de
        djnz .blob
        ld a,c
        ld (bouncer_count),a
        ret

; One update of blob IX.
blob_tick:
        inc (ix+B_ANIM)
        ; a splitter's count
        ld a,(ix+B_SPLIT)
        or a
        jr z,.state
        ld a,(ix+B_STATE)
        cp S_LIVING
        jr nc,.state
        dec (ix+B_SPLIT)
        jp z,blob_split
.state: ld a,(ix+B_STATE)
        add a,a
        ld e,a
        ld d,0
        ld hl,state_table-2
        add hl,de
        ld a,(hl)
        inc hl
        ld h,(hl)
        ld l,a
        jp (hl)

state_table:
        dw st_walk, st_fall, st_float, st_climb, st_bounce, st_stretch
        dw st_melt, st_squeeze, st_splat, st_home, st_fizz

; Z if it is the blob's turn to move a pixel (every other update).
my_turn:
        ld a,(level_ticks)
        xor (ix+B_PHASE)
        and 1
        ret

; ---- Walking ---------------------------------------------------------------------------

st_walk:
        call my_turn
        ret nz
        call bouncer_check
        ; falls through

; Moves the blob a pixel on: up a step, down a step, off an edge (it
; falls), or round at a wall (a sticky blob climbs it).
walk_step:
        ld a,(ix+B_X)
        add a,(ix+B_DIR)
        ld b,a
        cp X_MIN
        jr c,turn
        cp X_MAX+1
        jr nc,turn
        ld c,(ix+B_Y)
        call solid_at
        jr z,.open
        ; a step or a wall: up to STEP_UP lines
        ld e,STEP_UP
.up:    dec c
        call solid_at
        jr z,.step
        dec e
        jr nz,.up
        bit F_STICKY,(ix+B_FLAGS)
        jr z,turn
        ld (ix+B_STATE),S_CLIMB
        ret
.step:  ld (ix+B_X),b
        ld (ix+B_Y),c
        jp check_home
.open:  ld (ix+B_X),b
        ld e,STEP_DOWN+1
.down:  inc c
        call solid_at
        jr nz,.ground
        dec e
        jr nz,.down
        jp start_fall
.ground:
        dec c
        ld (ix+B_Y),c
        jp check_home

turn:   ld a,(ix+B_DIR)
        neg
        ld (ix+B_DIR),a
        ret

; Turns the walker round if it walks into a bouncer.
bouncer_check:
        ld a,(bouncer_count)
        or a
        ret z
        ld b,a
        ld hl,bouncers
.one:   ld a,(hl)
        sub (ix+B_X)            ; how far the bouncer is
        bit 7,(ix+B_DIR)
        jr z,.right
        neg
.right: dec a
        cp BOUNCE_REACH
        jr nc,.next             ; behind it, or too far
        inc hl
        ld a,(hl)
        dec hl
        sub (ix+B_Y)
        add a,BOUNCE_HEIGHT
        cp BOUNCE_HEIGHT*2+1
        jr c,turn
.next:  inc hl
        inc hl
        djnz .one
        ret

; The blob reaches the pot when its middle is at the pot's door.
check_home:
        ld a,(pot_x)
        sub (ix+B_X)
        add a,1
        cp 3
        ret nc
        ld a,(pot_y)
        sub (ix+B_Y)
        add a,HOME_BELOW
        cp HOME_BELOW+HOME_ABOVE+1
        ret nc
        ld (ix+B_STATE),S_HOME
        ld (ix+B_TIMER),HOME_TIME
        ld a,SFX_HOME
        jp play_sfx

; ---- Falling and floating ----------------------------------------------------------

start_fall:
        ld (ix+B_STATE),S_FALL
        ld (ix+B_FALL),0
        ret

st_fall:
        call fall_line
        ret nz
        ; falls through: a second line

; Moves the blob a line down. NZ if it stopped falling: it landed, splatted,
; fell into syrup or out of the playfield.
fall_line:
        ld b,(ix+B_X)
        ld a,(ix+B_Y)
        inc a
        ld c,a
        call solid_at
        jr nz,.land
        ld (ix+B_Y),c
        ld a,(ix+B_FALL)
        inc a
        jr z,.far
        ld (ix+B_FALL),a
.far:   ld a,c
        cp PLAY_H-1
        jr nc,.out
        call syrup_at
        jr z,.syrup
        bit F_BUBBLE,(ix+B_FLAGS)
        jr z,.on
        ld a,(ix+B_FALL)
        cp BUBBLE_OPEN
        jr c,.on
        ld (ix+B_STATE),S_FLOAT
.on:    xor a
        ret
.land:  ld a,(ix+B_STATE)
        cp S_FLOAT
        jr z,.safe
        ld a,(ix+B_FALL)
        cp SPLAT_FALL
        jr nc,.splat
.safe:  ld (ix+B_STATE),S_WALK
        call check_home
        or 1
        ret
.splat: ld (ix+B_STATE),S_SPLAT
        ld (ix+B_TIMER),SPLAT_TIME
        ld a,SFX_SPLAT
        call play_sfx
        or 1
        ret
.syrup: ld (ix+B_STATE),S_FIZZ
        ld (ix+B_TIMER),FIZZ_TIME
        ld a,SFX_FIZZ
        call play_sfx
        or 1
        ret
.out:   call blob_lost
        or 1
        ret

; A bubble: a line every update, and a soft landing.
st_float:
        jp fall_line

; ---- Roles ------------------------------------------------------------------------------

; Sticky: up the wall a line every other update; over the top, it walks on;
; under a ceiling, it lets go and falls back.
st_climb:
        call my_turn
        ret nz
        ld b,(ix+B_X)
        ld a,(ix+B_Y)
        sub BLOB_HEIGHT+1
        jr c,.let_go            ; the top of the playfield
        ld c,a
        call solid_at
        jr nz,.let_go
        dec (ix+B_Y)
        ld a,(ix+B_X)
        add a,(ix+B_DIR)
        ld b,a
        ld c,(ix+B_Y)
        call solid_at
        ret nz                  ; still the wall
        ld (ix+B_X),b           ; over the top
        ld (ix+B_STATE),S_WALK
        ret
.let_go:
        call turn
        jp start_fall

; Bouncer: stays where it is while there is ground under it.
st_bounce:
        ld b,(ix+B_X)
        ld a,(ix+B_Y)
        inc a
        ld c,a
        call solid_at
        ret nz
        jp start_fall

; Stretcher: walks on to the next edge, then lays a jelly bridge across the
; gap, a pixel an update, until it meets ground or a wall or it is
; BRIDGE_MAX long; then the blob is the bridge.
st_stretch:
        ld a,(ix+B_COUNT)
        or a
        jr nz,.bridge
        call my_turn
        ret nz
        ld a,(ix+B_X)
        add a,(ix+B_DIR)
        ld b,a
        cp X_MIN
        jp c,walk_step
        cp X_MAX+1
        jp nc,walk_step
        ld c,(ix+B_Y)
        call solid_at
        jp nz,walk_step         ; a step or a wall: as a walker
        ld e,STEP_DOWN+1
.down:  inc c
        call solid_at
        jp nz,walk_step         ; ground on: walks on
        dec e
        jr nz,.down
        ; the edge: the bridge starts at the next column
        ld (ix+B_AUX),b
        ld (ix+B_TIMER),b       ; where it starts, for its face
        ld (ix+B_COUNT),1
        ld a,SFX_STRETCH
        jp play_sfx
.bridge:
        ld b,(ix+B_AUX)
        ld a,b
        cp X_MIN
        jr c,.done
        cp X_MAX+1
        jr nc,.done
        ld c,(ix+B_Y)
        call solid_at
        jr nz,.done             ; a wall
        inc c
        call solid_at
        jr z,.lay
        ld a,(ix+B_COUNT)
        cp BRIDGE_MIN
        jr nc,.done             ; ground on the other side
.lay:   call put_jelly
        inc c
        call put_jelly
        call flush_dirt
        ld a,(ix+B_AUX)
        add a,(ix+B_DIR)
        ld (ix+B_AUX),a
        inc (ix+B_COUNT)
        ld a,(ix+B_COUNT)
        cp BRIDGE_MAX+1
        ret c
.done:  ; a face under the bridge's start: two eyes on its lower line
        ld a,(ix+B_Y)
        add a,2
        ld c,a
        ld a,(ix+B_TIMER)
        add a,(ix+B_DIR)
        ld b,a
        ld a,EYE_BYTE
        call put_pixel
        ld a,b
        add a,(ix+B_DIR)
        add a,(ix+B_DIR)
        ld b,a
        ld a,EYE_BYTE
        call put_pixel
        call flush_dirt
        jp blob_lost

; Melter: melts the soft ground under it, a line every MELT_EVERY updates,
; and sinks into the hole. Hard ground stops it; when there is nothing
; under it, it falls.
st_melt:
        inc (ix+B_TIMER)
        ld a,(ix+B_TIMER)
        and MELT_EVERY-1
        ret nz
        ld a,(ix+B_X)
        sub MELT_LEFT
        ld b,a
        ld a,(ix+B_Y)
        inc a
        ld c,a
        xor a
        ld (dug),a
        ld (hit_hard),a
        ld e,MELT_WIDTH
.px:    push de
        call dig
        call note_dig
        pop de
        inc b
        dec e
        jr nz,.px
        call flush_dirt
        ld a,(hit_hard)
        or a
        jr nz,.stop
        ld a,(dug)
        or a
        jp z,start_fall
        inc (ix+B_Y)
        ld a,(ix+B_Y)
        cp PLAY_H-1
        ret c
        jp start_fall
.stop:  ld (ix+B_STATE),S_WALK
        ret

; Counts what dig found (A): soft ground melted, hard ground met.
note_dig:
        dec a
        ret m                   ; air
        jr nz,.hard
        ld a,1
        ld (dug),a
        ret
.hard:  ld (hit_hard),a
        ret

; Squeezer: walks on (B_COUNT 0) until the ground in front is higher than
; a step; then melts it, a column every SQUEEZE_EVERY updates, and moves
; into it. Hard ground stops it; after a few columns of air it walks on.
st_squeeze:
        ld a,(ix+B_COUNT)
        or a
        jr nz,.dig
        call my_turn
        ret nz
        call squeeze_front
        ld a,(ix+B_Y)
        sub STEP_UP+1
        ld c,a
        call solid_at
        jp z,walk_step          ; no wall yet
        ld (ix+B_COUNT),1
        ret
.dig:   inc (ix+B_TIMER)
        ld a,(ix+B_TIMER)
        and SQUEEZE_EVERY-1
        ret nz
        call squeeze_front
        ld a,(ix+B_Y)
        sub SQUEEZE_HEIGHT-1
        ld c,a
        xor a
        ld (dug),a
        ld (hit_hard),a
        ld e,SQUEEZE_HEIGHT
.px:    push de
        call dig
        call note_dig
        pop de
        inc c
        dec e
        jr nz,.px
        call flush_dirt
        ld a,(hit_hard)
        or a
        jr nz,.stop
        ld a,(dug)
        or a
        jr z,.air
        ld (ix+B_AUX),0
        jr .move
.air:   inc (ix+B_AUX)
        ld a,(ix+B_AUX)
        cp SQUEEZE_AIR
        jr nc,.stop
.move:  ld a,(ix+B_X)
        add a,(ix+B_DIR)
        cp X_MIN
        jr c,.stop
        cp X_MAX+1
        jr nc,.stop
        ld (ix+B_X),a
        ld b,a
        ld c,(ix+B_Y)
        ld e,STEP_DOWN+1
.down:  inc c
        call solid_at
        jr nz,.ground
        dec e
        jr nz,.down
        jp start_fall
.ground:
        dec c
        ld (ix+B_Y),c
        jp check_home
.stop:  ld (ix+B_STATE),S_WALK
        ret

; B: the column a squeezer melts, in front of it. Uses A.
squeeze_front:
        ld a,(ix+B_X)
        ld b,SQUEEZE_RIGHT
        bit 7,(ix+B_DIR)
        jr z,.front
        ld b,SQUEEZE_LEFT
.front: add a,b
        ld b,a
        ret

; ---- Endings ----------------------------------------------------------------------------

st_splat:
st_fizz:
        dec (ix+B_TIMER)
        ret nz
        jp blob_lost

st_home:
        dec (ix+B_TIMER)
        ret nz
        ld (ix+B_STATE),S_NONE
        ld hl,saved
        inc (hl)
        jr one_less

; The blob is gone without reaching the pot.
blob_lost:
        ld (ix+B_STATE),S_NONE
        ld hl,lost
        inc (hl)
one_less:
        ld hl,alive
        dec (hl)
        ld a,2
        ld (hud_dirty),a
        ret

; Splitter: bursts in two halves, blasting a hole round it.
blob_split:
        ld b,(ix+B_X)
        ld c,(ix+B_Y)           ; the hole is centred on its feet: through a floor
        call blast
        ; the two halves fly apart
        ld b,(ix+B_X)
        ld a,(ix+B_Y)
        sub BLOB_HEIGHT/2
        ld c,a
        ld d,-HALF_SPEED
        ld hl,spr_half_l
        call add_particle
        ld b,(ix+B_X)
        ld a,(ix+B_Y)
        sub BLOB_HEIGHT/2
        ld c,a
        ld d,HALF_SPEED
        ld hl,spr_half_r
        call add_particle
        ld a,SFX_POP
        call play_sfx
        jp blob_lost

; ---- The jar ------------------------------------------------------------------------------

; Drops the next blob from the jar when its time comes.
release_tick:
        ld a,(nuking)
        or a
        ret nz
        ld a,(total)
        ld b,a
        ld a,(released)
        cp b
        ret nc
        ld hl,release_timer
        dec (hl)
        ret nz
        call release_interval
        ld ix,blobs
        ld b,MAX_BLOBS
        ld de,B_SIZE
.find:  ld a,(ix+B_STATE)
        or a
        jr z,.found
        add ix,de
        djnz .find
        ret
.found: push ix
        pop hl
        ld b,B_SIZE
.clear: ld (hl),0
        inc hl
        djnz .clear
        ld (ix+B_STATE),S_FALL
        ld a,(jar_x)
        ld (ix+B_X),a
        ld a,(jar_y)
        ld (ix+B_Y),a
        ld a,(start_dir)
        ld (ix+B_DIR),a
        ld hl,released
        ld a,(hl)
        inc (hl)
        and 1
        ld (ix+B_PHASE),a
        ld hl,alive
        inc (hl)
        ld a,2
        ld (hud_dirty),a
        ld a,SFX_DROP
        jp play_sfx

; Sets the time to the next drop from the rate (1-99): RELEASE_FAST updates
; at 99, about two seconds at 1.
release_interval:
        ld a,(rate)
        ld b,a
        ld a,99
        sub b
        srl a
        add a,RELEASE_FAST
        ld (release_timer),a
        ret

; Giving up: every other update, the next blob without a count gets one.
nuke_tick:
        ld a,(nuking)
        or a
        ret z
        ld a,(level_ticks)
        and 1
        ret nz
        ld ix,blobs
        ld b,MAX_BLOBS
        ld de,B_SIZE
.find:  ld a,(ix+B_STATE)
        or a
        jr z,.next
        cp S_LIVING
        jr nc,.next
        ld a,(ix+B_SPLIT)
        or a
        jr z,.found
.next:  add ix,de
        djnz .find
        ret
.found: ld (ix+B_SPLIT),SPLIT_TIME
        ret

; ---- Giving roles -------------------------------------------------------------------------

; Gives the chosen role to the blob under the pointer, if there is one that
; can take it and the stock allows.
assign_role:
        ld a,(role)
        ld e,a
        ld d,0
        ld hl,stock
        add hl,de
        ld a,(hl)
        or a
        ret z                   ; none left
        ld ix,blobs
        ld b,MAX_BLOBS
.find:  push bc
        call under_pointer
        jr nz,.next
        call can_take
        jr z,.give
.next:  pop bc
        ld de,B_SIZE
        add ix,de
        djnz .find
        ret
.give:  pop bc
        ld a,(role)
        ld e,a
        ld d,0
        ld hl,stock
        add hl,de
        dec (hl)
        ld a,2
        ld (bar_dirty),a
        ld a,SFX_ASSIGN
        call play_sfx
        ld a,(role)
        add a,a
        ld e,a
        ld d,0
        ld hl,give_table
        add hl,de
        ld a,(hl)
        inc hl
        ld h,(hl)
        ld l,a
        jp (hl)

give_table:
        dw give_bouncer, give_stretcher, give_sticky, give_bubble
        dw give_melter, give_squeezer, give_splitter

give_bouncer:
        ld (ix+B_STATE),S_BOUNCE
        ret
give_stretcher:
        ld (ix+B_STATE),S_STRETCH
        ld (ix+B_COUNT),0
        ret
give_sticky:
        set F_STICKY,(ix+B_FLAGS)
        ret
give_bubble:
        set F_BUBBLE,(ix+B_FLAGS)
        ret
give_melter:
        ld (ix+B_STATE),S_MELT
        ld (ix+B_TIMER),0
        ret
give_squeezer:
        ld (ix+B_STATE),S_SQUEEZE
        ld (ix+B_COUNT),0
        ld (ix+B_TIMER),0
        ld (ix+B_AUX),0
        ret
give_splitter:
        ld (ix+B_SPLIT),SPLIT_TIME
        ret

; Z if blob IX is under the pointer: living, its middle within PTR_REACH
; columns, its body round the pointer's line.
under_pointer:
        ld a,(ix+B_STATE)
        or a
        jr z,.no
        cp S_LIVING
        jr nc,.no
        ld a,(ptr_x)
        sub (ix+B_X)
        add a,PTR_REACH
        cp PTR_REACH*2+1
        jr nc,.no
        ld a,(ptr_y)
        ld c,a
        ld a,(ix+B_Y)
        sub c
        add a,PTR_BELOW
        cp PTR_BELOW+PTR_ABOVE+1
        jr nc,.no
        xor a
        ret
.no:    or 1
        ret

; Z if blob IX can take the chosen role.
can_take:
        ld a,(role)
        cp ROLE_STICKY
        jr nz,.bubble
        bit F_STICKY,(ix+B_FLAGS)
        jr .flag
.bubble:
        cp ROLE_BUBBLE
        jr nz,.split
        bit F_BUBBLE,(ix+B_FLAGS)
.flag:  jr nz,.no
        xor a
        ret
.split: cp ROLE_SPLITTER
        jr nz,.job
        ld a,(ix+B_SPLIT)
        or a
        ret
.job:   ; a job: from walking, melting, squeezing, or a stretcher still walking
        ld c,a
        ld a,(ix+B_STATE)
        cp S_WALK
        jr z,.yes
        cp S_MELT
        jr z,.other
        cp S_SQUEEZE
        jr z,.other
        cp S_STRETCH
        jr nz,.no
        ld a,(ix+B_COUNT)
        or a
        jr nz,.no
.other: ; not the job it has
        ld a,c
        add a,a
        ld e,a
        ld d,0
        ld hl,job_state
        add hl,de
        ld a,(hl)
        cp (ix+B_STATE)
        jr z,.no
.yes:   xor a
        ret
.no:    or 1
        ret

; The state each role's job puts a blob in (roles in bar order).
job_state:
        db S_BOUNCE,0, S_STRETCH,0, S_WALK,0, S_WALK,0
        db S_MELT,0, S_SQUEEZE,0, S_WALK,0

; ---- Particles: the halves of a splitter ---------------------------------------------

P_X     equ 0
P_Y     equ 1
P_VX    equ 2
P_VY    equ 3
P_LIFE  equ 4
P_SPR   equ 5                   ; 2 bytes
P_SIZE  equ 7

; Adds a particle at B, C going sideways at D, drawn with sprite HL.
add_particle:
        push ix
        ld ix,particles
        ld e,MAX_PARTICLES
.find:  ld a,(ix+P_LIFE)
        or a
        jr z,.found
        push de
        ld de,P_SIZE
        add ix,de
        pop de
        dec e
        jr nz,.find
        pop ix
        ret
.found: ld (ix+P_X),b
        ld (ix+P_Y),c
        ld (ix+P_VX),d
        ld (ix+P_VY),-HALF_JUMP
        ld (ix+P_LIFE),HALF_LIFE
        ld (ix+P_SPR),l
        ld (ix+P_SPR+1),h
        pop ix
        ret

particles_tick:
        ld ix,particles
        ld b,MAX_PARTICLES
.one:   ld a,(ix+P_LIFE)
        or a
        jr z,.next
        dec (ix+P_LIFE)
        ld a,(ix+P_X)
        add a,(ix+P_VX)
        cp X_MIN
        jr c,.kill
        cp X_MAX+1
        jr nc,.kill
        ld (ix+P_X),a
        ld a,(level_ticks)
        and 1
        jr z,.move
        inc (ix+P_VY)           ; gravity
.move:  ld a,(ix+P_Y)
        add a,(ix+P_VY)
        cp PLAY_H-1
        jr nc,.kill
        cp HALF_TOP
        jr c,.kill
        ld (ix+P_Y),a
        jr .next
.kill:  ld (ix+P_LIFE),0
.next:  ld de,P_SIZE
        add ix,de
        djnz .one
        ret

; ---- Drawing ---------------------------------------------------------------------------------

; Draws every blob, its count over a splitter, and the particles.
draw_blobs:
        ld ix,blobs
        ld b,MAX_BLOBS
.blob:  push bc
        ld a,(ix+B_STATE)
        or a
        jr z,.next
        ; the state's frames: right, right, left, left; two steps of animation
        add a,a
        ld e,a
        ld d,0
        ld hl,frame_table-2
        add hl,de
        ld a,(hl)
        inc hl
        ld h,(hl)
        ld l,a
        ld a,(ix+B_STATE)
        cp S_STRETCH
        jr z,.job
        cp S_SQUEEZE
        jr nz,.anim
.job:   ld a,(ix+B_COUNT)
        or a
        jr nz,.anim
        ld hl,frames_walk       ; a stretcher or a squeezer on its way
.anim:  ld a,(ix+B_ANIM)
        rrca
        rrca
        and 1
        bit 7,(ix+B_DIR)
        jr z,.dir
        or 2
.dir:   add a,a
        ld e,a
        ld d,0
        add hl,de
        ld e,(hl)
        inc hl
        ld d,(hl)
        ld b,(ix+B_X)
        ld c,(ix+B_Y)
        call draw_sprite
        ; a splitter's count: 3, 2, 1
        ld a,(ix+B_SPLIT)
        or a
        jr z,.next
        ld b,0
.count: inc b
        sub SPLIT_STEP
        jr z,.digit
        jr nc,.count
.digit: ld a,b
        add a,a
        ld e,a
        ld d,0
        ld hl,digit_sprites-2
        add hl,de
        ld e,(hl)
        inc hl
        ld d,(hl)
        ld b,(ix+B_X)
        ld c,(ix+B_Y)
        call draw_sprite
.next:  ld de,B_SIZE
        add ix,de
        pop bc
        djnz .blob
        ; the particles
        ld ix,particles
        ld b,MAX_PARTICLES
.part:  push bc
        ld a,(ix+P_LIFE)
        or a
        jr z,.pnext
        ld e,(ix+P_SPR)
        ld d,(ix+P_SPR+1)
        ld b,(ix+P_X)
        ld c,(ix+P_Y)
        call draw_sprite
.pnext: ld de,P_SIZE
        add ix,de
        pop bc
        djnz .part
        ret
