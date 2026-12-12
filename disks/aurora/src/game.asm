; ---- The game: title, waves, the ship, its laser, bombs and hyperspace ---------
;
; World x positions are in eighths of a screen byte (units), 0-4095: the
; planet is 512 bytes (1024 mode 0 pixels, six screens and a half) round.
; Positions on screen are in bytes (two pixels) and lines.

; ---- Title ------------------------------------------------------------------------

title:
        call stop_music
        ld sp,&0100
        xor a
        ld (raster_on),a
        ld (sky_flash),a
        ld (shake),a
        call black_palette
        ; the title picture, kept in bank 4, back on the screen at &C000
        ld a,RAM_TITLE
        call set_ram
        ld hl,&4000
        ld de,&c000
        ld bc,&4000
        ldir
        ld a,RAM_MAIN
        call set_ram
        ld a,&c0
        call show_screen
        ld a,&c0
        ld (text_hi),a
        call set_palette
        ld hl,txt_press
        ld c,TITLE_TEXT
        ld e,COLOUR_YELLOW
        ld b,(80-3*TXT_PRESS_LEN)/2
        call draw_text
        ld hl,txt_keys
        ld c,TITLE_TEXT+9
        ld b,(80-3*TXT_KEYS_LEN)/2
        ld e,COLOUR_CYAN
        call draw_text
        ; the best score, at the top
        ld hl,hiscore
        ld de,number_text
        ld b,3
        call bcd_text
        ld hl,txt_best
        ld bc,25*256+TITLE_TEXT+16
        ld e,COLOUR_GREY
        call draw_text
        ld hl,number_text
        ld bc,40*256+TITLE_TEXT+16
        ld e,COLOUR_WHITE
        call draw_text
        ld a,MUSIC_TITLE
        call play_music
        xor a
        ld (shimmer),a
.release:
        call wait_frame
        call read_input
        ld a,(input)
        and INPUT_FIRE
        jr nz,.release          ; fire still held from the last game
.press: call wait_frame
        call shimmer_tick
        call read_input
        ld a,(input_pressed)
        and INPUT_FIRE
        jr z,.press
        call stop_music
        call set_palette        ; the greens back as they were
        jp new_game

; The aurora shimmers on the title: every few frames its three greens turn
; round one step (shimmer_colours holds them twice, so three in a row from
; any step).
shimmer_tick:
        ld a,(frames)
        and SHIMMER_EVERY - 1
        ret nz
        ld a,(shimmer)
        inc a
        cp 3
        jr c,.step
        xor a
.step:  ld (shimmer),a
        ld e,a
        ld d,0
        ld hl,shimmer_colours
        add hl,de
        ld bc,&7f00 + PEN_GREEN ; Gate Array: select the pen, then its colour
        out (c),c
        ld a,(hl)
        out (c),a
        inc hl
        ld c,PEN_SEA_GREEN
        out (c),c
        ld a,(hl)
        out (c),a
        inc hl
        ld c,PEN_BRIGHT_GREEN
        out (c),c
        ld a,(hl)
        out (c),a
        ret

; ---- A game -----------------------------------------------------------------------

new_game:
        xor a
        ld (score),a
        ld (score+1),a
        ld (score+2),a
        ld a,START_LIVES
        ld (lives),a
        ld a,START_BOMBS
        ld (bombs),a
        xor a
        ld (wave),a
        ld (planet_lost),a
        call clear_screens
        ld a,&80
        ld (back_hi),a
        call reset_lists
        ld hl,NO_TERRAIN
        ld (terrain_cam0),hl
        ld (terrain_cam1),hl
        call draw_frame
        call new_colonists
        call next_wave
        ld a,1
        ld (raster_on),a
        ; shows the empty screen at &C000 while drawing on &8000
        ld a,&c0
        call show_screen
        ld a,(frames)
        ld (last_flip),a

; The main loop: one update, then the screens swap.
play:
        call erase_world
        call message_tick
        call read_input
        call update_ship
        call update_laser
        call update_enemies
        call update_colonists
        call update_bullets
        call update_particles
        call spawn_tick
        call wave_tick
        call draw_world
        call draw_hud
        call flip
        call shake_screen
        ld hl,ticks
        inc (hl)
        ld a,(game_over)
        or a
        jr z,play
        dec a
        ld (game_over),a
        jr nz,play
        ; game over: keep the best score, back to the title
        ld hl,score
        ld de,hiscore
        ld b,3
.cmp:   ld a,(de)
        cp (hl)
        jr c,.best              ; hiscore < score
        jr nz,.title            ; hiscore > score
        inc hl
        inc de
        djnz .cmp
        jr .title
.best:  ld hl,score
        ld de,hiscore
        ld bc,3
        ldir
.title: jp title

; The scanner's frame and the line under the HUD, on both screens.
draw_frame:
        ld a,&80
        call .one
        ld a,&c0
.one:   ld (back_hi),a
        ld c,HUD_LINE
        call line_addr
        ld b,80
.line:  ld (hl),COLOUR_BLUE
        inc hl
        djnz .line
        ld c,SCANNER_TOP-1
        call line_addr
        ld de,SCANNER_LEFT-1
        add hl,de
        ld b,SCANNER_WIDTH+2
.top:   ld (hl),COLOUR_BLUE
        inc hl
        djnz .top
        ld a,1
        ld (hud_dirty),a
        ld a,&80
        ld (back_hi),a
        ret

; Starts the next wave: more raiders, and the colonists back when the planet
; was lost or every fourth wave.
next_wave:
        ld hl,wave
        inc (hl)
        ld a,(hl)
        dec a
        and 3
        jr z,.colonists
        ld a,(planet_lost)
        or a
        jr z,.go
.colonists:
        ld a,(wave)
        cp 1
        call nz,new_colonists
        xor a
        ld (planet_lost),a
.go:    ; raiders: 6 + 2 a wave, at most 20; drifters: one a wave up to 4
        ld a,(wave)
        add a,a
        add a,4
        cp 20
        jr c,.r
        ld a,20
.r:     ld (reserve_raiders),a
        ld a,(wave)
        cp 4
        jr c,.d
        ld a,4
.d:     ld (reserve_drifters),a
        call clear_actors
        call new_ship
        ld a,SPAWN_FIRST
        ld (spawn_timer),a
        xor a
        ld (wave_timer),a
        ld (game_over),a
        ; WAVE nn
        ld de,txt_wave_n+5
        ld a,(wave)
        call two_digits
        ld hl,txt_wave_n
        ld a,COLOUR_CYAN
        call show_message
        ld a,1
        ld (hud_dirty),a
        ret

; The ship in the middle of the planet's day side, at rest.
new_ship:
        ld hl,0
        ld (ship_vx),hl
        ld a,SHIP_START_Y
        ld (ship_y),a
        xor a
        ld (ship_dir),a
        ld (ship_dead),a
        ld a,SAFE_TIME
        ld (ship_safe),a
        ld a,LEAD_RIGHT
        ld (cam_lead),a
        ld a,255
        ld (carrying),a
        jp place_camera

; No raider, shot, mine or spark left.
clear_actors:
        ld hl,enemies
        ld bc,MAX_ENEMIES*E_SIZE+MAX_BULLETS*B_SIZE+MAX_PARTICLES*P_SIZE-1
        ld d,h
        ld e,l
        inc de
        ld (hl),0
        ldir
        xor a
        ld (laser_time),a
        ret

; Ends the wave when every raider of it is gone.
wave_tick:
        ld a,(wave_timer)
        or a
        jr z,.check
        dec a
        ld (wave_timer),a
        ret nz
        jp next_wave
.check: ld a,(ship_dead)
        or a
        ret nz
        ld a,(reserve_raiders)
        ld hl,reserve_drifters
        or (hl)
        ret nz
        ld ix,enemies
        ld b,MAX_ENEMIES
        ld de,E_SIZE
.enemy: ld a,(ix+E_TYPE)
        or a
        ret nz
        add ix,de
        djnz .enemy
        ; cleared: 100 points a colonist alive
        call count_colonists
        or a
        jr z,.none
        ld b,a
.bonus: push bc
        ld de,&0100
        call add_score
        pop bc
        djnz .bonus
.none:  ld a,SFX_WAVE
        call play_sfx
        ld hl,txt_cleared
        ld a,COLOUR_YELLOW
        call show_message
        ld a,WAVE_PAUSE
        ld (wave_timer),a
        ret

; ---- The score ---------------------------------------------------------------------

; Adds the BCD number DE (4 digits) to the score (6 digits, 3 bytes, most
; significant first), and gives a ship every 10 000 points.
add_score:
        ld hl,score+2
        ld a,(hl)
        add a,e
        daa
        ld (hl),a
        dec hl
        ld a,(hl)
        adc a,d
        daa
        ld (hl),a
        dec hl
        ld a,(hl)
        ld b,a                  ; the ten thousands before
        adc a,0
        daa
        ld (hl),a
        cp b
        jr z,.same
        ld a,(lives)
        cp 9
        jr nc,.same
        inc a
        ld (lives),a
.same:  ld a,1
        ld (hud_dirty),a
        ret

; ---- Messages in the middle of the playfield ---------------------------------------

; Shows text HL in colour A for a while. Written on each screen once its
; moving things are erased, so the XOR drawings over it stay right.
show_message:
        ld (msg_text),hl
        ld (msg_colour),a
        ld a,2
        ld (msg_draw),a
        xor a
        ld (msg_clear),a
        ld a,MESSAGE_TIME
        ld (msg_timer),a
        ret

; After erase_back: writes or clears the message on the back screen.
message_tick:
        ld a,(msg_draw)
        or a
        jr z,.clear
        dec a
        ld (msg_draw),a
        ld c,MESSAGE_LINE
        ld b,7
        call clear_lines
        ld hl,(msg_text)
        ld c,MESSAGE_LINE
        ld a,(msg_colour)
        ld e,a
        ld a,(back_hi)
        ld (text_hi),a
        jp text_centred
.clear: ld a,(msg_clear)
        or a
        jr z,.timer
        dec a
        ld (msg_clear),a
        ld c,MESSAGE_LINE
        ld b,7
        jp clear_lines
.timer: ld a,(msg_timer)
        or a
        ret z
        dec a
        ld (msg_timer),a
        ret nz
        ld a,2
        ld (msg_clear),a
        ret

; ---- The HUD: score, wave, ships and bombs ------------------------------------------

draw_hud:
        ld a,(hud_dirty)
        or a
        ret z
        xor a
        ld (hud_dirty),a
        ld hl,score
        ld de,number_text
        ld b,3
        call bcd_text
        ld hl,number_text
        ld bc,0*256+HUD_TEXT
        ld e,COLOUR_WHITE
        call text_both
        ld de,txt_wave_n+5
        ld a,(wave)
        call two_digits
        ld hl,txt_wave_n
        ld bc,27*256+HUD_TEXT
        ld e,COLOUR_CYAN
        call text_both
        ; ships and bombs: a letter and a digit each
        ld a,(lives)
        add a,'0'
        ld (txt_lives+1),a
        ld hl,txt_lives
        ld bc,56*256+HUD_TEXT
        ld e,COLOUR_YELLOW
        call text_both
        ld a,(bombs)
        add a,'0'
        ld (txt_bombs+1),a
        ld hl,txt_bombs
        ld bc,68*256+HUD_TEXT
        ld e,COLOUR_MAGENTA
        jp text_both

; ---- The ship ------------------------------------------------------------------------

update_ship:
        ld a,(game_over)
        or a
        ret nz                  ; the game is over: no more ships
        ld a,(ship_dead)
        or a
        jr z,.alive
        dec a
        ld (ship_dead),a
        ret nz
        ; the end of the explosion: another ship, or the end
        ld a,(lives)
        or a
        jr nz,.again
        ld hl,txt_game_over
        ld a,COLOUR_RED
        call show_message
        ld a,GAME_OVER_TIME
        ld (game_over),a
        ld a,1
        ld (ship_dead),a        ; stays out of the game
        ret
.again: jp new_ship

.alive: ld a,(ship_safe)
        or a
        jr z,.ctrl
        dec a
        ld (ship_safe),a
.ctrl:  ld a,(input)
        ld c,a
        ; left and right: thrust that way, and face it
        ld hl,(ship_vx)
        bit 3,c                 ; right
        jr z,.notr
        xor a
        ld (ship_dir),a
        ld de,THRUST
        add hl,de
        jr .drag
.notr:  bit 2,c                 ; left
        jr z,.coast
        ld a,1
        ld (ship_dir),a
        ld de,&10000-THRUST
        add hl,de
        jr .drag
.coast: ; no thrust: slows down faster
        call drag
.drag:  call drag
        ; at most MAX_SPEED either way
        bit 7,h
        jr nz,.neg
        ld de,MAX_SPEED
        or a
        push hl
        sbc hl,de
        pop hl
        jr c,.vx
        ld hl,MAX_SPEED
        jr .vx
.neg:   ld de,&10000-MAX_SPEED
        or a
        push hl
        sbc hl,de
        pop hl
        jr nc,.vx
        ld hl,&10000-MAX_SPEED
.vx:    ld (ship_vx),hl
        ld de,(ship_x)
        add hl,de
        ld a,h
        and &0f
        ld h,a
        ld (ship_x),hl
        ; up and down
        ld a,(ship_y)
        bit 0,c
        jr z,.notu
        sub SHIP_CLIMB
        cp SHIP_TOP
        jr nc,.notu
        ld a,SHIP_TOP
.notu:  bit 1,c
        jr z,.y
        add a,SHIP_CLIMB
        cp SHIP_BOTTOM
        jr c,.y
        ld a,SHIP_BOTTOM
.y:     ld (ship_y),a
        ; the camera leads the ship: more room ahead of it
        ld a,(ship_dir)
        or a
        ld b,LEAD_RIGHT
        jr z,.lead
        ld b,LEAD_LEFT
.lead:  ld a,(cam_lead)
        cp b
        jr z,.cam
        jr c,.more
        sub LEAD_STEP
        cp b
        jr nc,.set
        ld a,b
        jr .set
.more:  add a,LEAD_STEP
        cp b
        jr c,.set
        ld a,b
.set:   ld (cam_lead),a
.cam:   call place_camera
        ; the colonist the ship carries
        call carry_colonist
        ; fire, bomb, hyperspace
        ld a,(input_pressed)
        bit 5,a
        call nz,smart_bomb
        ld a,(input_pressed)
        bit 6,a
        call nz,hyperspace
        ld a,(laser_wait)
        or a
        jr z,.ready
        dec a
        ld (laser_wait),a
        ret
.ready: ld a,(input)
        and INPUT_FIRE
        ret z
        jp fire_laser

; HL: the speed, less a sixteenth of it (towards zero); below 16 either
; way, one less. Uses A, DE.
drag:
        ld d,h
        ld e,l
        sra d
        rr e
        sra d
        rr e
        sra d
        rr e
        sra d
        rr e
        ld a,d
        or e
        jr z,.small
        or a
        sbc hl,de
        ret
.small: ld a,h
        or l
        ret z
        bit 7,h
        jr nz,.up
        dec hl
        ret
.up:    inc hl
        ret

; The camera: cam_lead bytes left of the ship (or right of it facing left).
place_camera:
        ld a,(cam_lead)
        ld l,a
        ld h,0
        add hl,hl
        add hl,hl
        add hl,hl               ; bytes to units
        ex de,hl
        ld hl,(ship_x)
        or a
        sbc hl,de
        ld a,h
        and &0f
        ld h,a
        ld (cam_x),hl
        ret

; The ship's column on screen, in A.
ship_column:
        ld a,(cam_lead)
        ret

; Destroys the ship (unless it is safe for a moment after it appeared).
kill_ship:
        ld a,(ship_safe)
        or a
        ret nz
        ld a,(ship_dead)
        or a
        ret nz
        ld a,SHIP_DEATH
        ld (ship_dead),a
        ld a,SHAKE_TIME
        ld (shake),a
        ld hl,lives
        dec (hl)
        ld a,1
        ld (hud_dirty),a
        ld a,SFX_DIE
        call play_sfx
        ; a colonist carried falls
        ld a,(carrying)
        cp 255
        jr z,.boom
        call colonist_iy        ; IY: its callers walk their tables with IX
        ld (iy+C_STATE),C_FALLING
        ld a,(iy+C_Y)
        ld (iy+C_FROM),a
        ld (iy+C_VY),0
        ld a,255
        ld (carrying),a
.boom:  ld hl,(ship_x)
        ld de,3*8
        add hl,de
        ld a,(ship_y)
        add a,3
        ld c,a
        ld b,24
        ld e,COLOUR_WHITE
        call explode
        ld hl,(ship_x)
        ld a,(ship_y)
        ld c,a
        ld b,16
        ld e,COLOUR_CYAN
        call explode
        ; the raiders' shots are gone
        ld hl,bullets
        ld bc,MAX_BULLETS*B_SIZE-1
        ld d,h
        ld e,l
        inc de
        ld (hl),0
        ldir
        ret

; ---- The laser ------------------------------------------------------------------------

; Fires a beam from the ship's nose to the edge of the screen it faces: it
; destroys the nearest raider in its line.
fire_laser:
        ld a,LASER_RELOAD
        ld (laser_wait),a
        ld a,LASER_SHOWN
        ld (laser_time),a
        ld a,(ship_y)
        add a,3
        ld (laser_y),a
        ld a,SFX_LASER
        call play_sfx
        ; the span on screen: from the nose to the edge
        call ship_column
        ld b,a
        ld a,(ship_dir)
        or a
        jr nz,.left
        ld a,b
        add a,SHIP_WIDTH
        ld (laser_from),a
        ld a,80
        ld (laser_to),a
        jr .hit
.left:  xor a
        ld (laser_from),a
        ld a,b
        ld (laser_to),a
.hit:   ; the nearest raider in the line
        ld ix,enemies
        ld b,MAX_ENEMIES
        ld iy,0                 ; the one hit so far
        ld a,255
        ld (laser_best),a       ; its distance from the ship
.enemy: push bc
        ld a,(ix+E_TYPE)
        or a
        jr z,.next
        ld a,(laser_y)
        sub (ix+E_Y)
        jr c,.next
        cp ENEMY_HEIGHT
        jr nc,.next
        ld l,(ix+E_X)
        ld h,(ix+E_X+1)
        call world_to_screen
        jr c,.next
        ; in the span? Columns + 32 so that they compare unsigned.
        add a,32
        ld c,a                  ; its left column
        ld a,(laser_to)
        add a,32
        cp c
        jr c,.next              ; the beam ends left of it
        jr z,.next
        ld a,c
        add a,ENEMY_WIDTH
        ld b,a                  ; its right column (B is saved on the stack)
        ld a,(laser_from)
        add a,32
        cp b
        jr nc,.next             ; the beam starts right of it
        ; its distance from the ship
        call ship_column
        add a,32
        sub c
        jr nc,.dist
        neg
.dist:  ld hl,laser_best
        cp (hl)
        jr nc,.next
        ld (hl),a
        push ix
        pop iy
.next:  ld de,E_SIZE
        add ix,de
        pop bc
        djnz .enemy
        ld a,iyh
        or iyl
        ret z
        push iy
        pop ix
        ; the beam stops at the raider it hit
        ld l,(ix+E_X)
        ld h,(ix+E_X+1)
        call world_to_screen
        ld b,a
        ld a,(ship_dir)
        or a
        jr nz,.stopl
        ld a,b
        add a,ENEMY_WIDTH/2
        ld (laser_to),a
        jr .kill
.stopl: ld a,b
        add a,ENEMY_WIDTH/2
        bit 7,a
        jr z,.from
        xor a
.from:  ld (laser_from),a
.kill:  jp kill_enemy

update_laser:
        ld a,(laser_time)
        or a
        ret z
        dec a
        ld (laser_time),a
        ret

; ---- Smart bomb and hyperspace ----------------------------------------------------------

; Destroys every raider on the screen, and their shots.
smart_bomb:
        ld a,(bombs)
        or a
        ret z
        dec a
        ld (bombs),a
        ld a,1
        ld (hud_dirty),a
        ld a,SFX_BOMB
        call play_sfx
        ld a,FLASH_TIME
        ld (flash),a
        ld ix,enemies
        ld b,MAX_ENEMIES
.enemy: push bc
        ld a,(ix+E_TYPE)
        or a
        jr z,.next
        ld l,(ix+E_X)
        ld h,(ix+E_X+1)
        call world_to_screen
        jr c,.next
        bit 7,a
        jr nz,.next
        cp 80
        jr nc,.next
        call kill_enemy
.next:  ld de,E_SIZE
        add ix,de
        pop bc
        djnz .enemy
        ld hl,bullets
        ld bc,MAX_BULLETS*B_SIZE-1
        ld d,h
        ld e,l
        inc de
        ld (hl),0
        ldir
        ret

; Jumps to a random place of the planet.
hyperspace:
        call random
        ld l,a
        call random
        and &0f
        ld h,a
        ld (ship_x),hl
        call random
        and 127
        add a,SHIP_TOP
        cp SHIP_BOTTOM
        jr c,.y
        ld a,SHIP_BOTTOM
.y:     ld (ship_y),a
        ld hl,0
        ld (ship_vx),hl
        ld a,SFX_HYPER
        call play_sfx
        ld a,HYPER_SAFE
        ld (ship_safe),a
        jp place_camera

; ---- Positions ----------------------------------------------------------------------------

; World x HL (units) → screen column A (signed bytes). Carry set when the
; thing is far off the screen (not within 16 bytes of it). Uses DE.
world_to_screen:
        ld de,(cam_x)
        or a
        sbc hl,de
        ld a,h
        and &0f
        ld h,a
        bit 3,h                 ; the far half of the planet is behind: negative
        jr z,.pos
        or &f0
        ld h,a
.pos:   sra h
        rr l
        sra h
        rr l
        sra h
        rr l
        ld a,h
        or a
        jr z,.right
        inc a
        jr nz,.off
        ld a,l
        cp &f0
        ret                     ; carry set when below -16
.right: ld a,l
        cp 96
        ccf
        ret
.off:   scf
        ret

; Signed distance in units from HL to DE across the round planet, in HL (-2048 to 2047).
world_delta:
        ex de,hl
        or a
        sbc hl,de
        ld a,h
        and &0f
        ld h,a
        bit 3,h
        ret z
        or &f0
        ld h,a
        ret
