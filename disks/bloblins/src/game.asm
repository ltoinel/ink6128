; ---- The game: title, codes, levels, the bar, the pointer, results -------------

; ---- Title ------------------------------------------------------------------------

title:
        ld sp,&0100
        call stop_music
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
        ld (back_hi),a
        ld (text_hi),a
        call show_screen
        call set_palette
        call title_texts
        ld a,MUSIC_TITLE
        call play_music
.release:
        call wait_frame
        call read_input
        ld a,(input)
        and INPUT_FIRE
        jr nz,.release          ; fire still held from before
.wait:  call wait_frame
        call read_input
        ld a,(input_pressed)
        bit 2,a                 ; left
        jr z,.right
        ld a,(level)
        or a
        jr z,.wait
        dec a
        jr .pick
.right: bit 3,a
        jr z,.code
        ld a,(unlocked)
        ld b,a
        ld a,(level)
        cp b
        jr nc,.wait
        inc a
.pick:  ld (level),a
        ld a,SFX_SELECT
        call play_sfx
        call title_level
        jr .wait
.code:  ld a,KEY_P
        call key_hit
        jr z,.fire
        call enter_code
        call title_texts
        jr .wait
.fire:  ld a,(input_pressed)
        and INPUT_FIRE
        jr z,.wait
        call stop_music
        jp level_card

; The texts under the title picture.
title_texts:
        call title_level
        ld bc,TITLE_KEYS_LINE*256+1
        call clear_text_lines
        ld hl,txt_title_keys
        ld c,TITLE_KEYS_LINE
        ld e,COLOUR_GLASS
        call text_centred
        ld bc,TITLE_CODE_LINE*256+1
        call clear_text_lines
        ld hl,txt_title_code
        ld c,TITLE_CODE_LINE
        ld e,COLOUR_EARTH
        jp text_centred

; "LEVEL 01 NAME" on the title.
title_level:
        call select_level
        ld bc,TITLE_LEVEL_LINE*256+1
        call clear_text_lines
        ld de,line_text
        call level_name_text
        ld hl,line_text
        ld c,TITLE_LEVEL_LINE
        ld e,COLOUR_YELLOW
        jp text_centred

; Clears B text lines (8 screen lines each) from line... B: first line, C: count.
clear_text_lines:
        ld a,b
        ld b,c
        sla b
        sla b
        sla b                   ; 8 lines a text line
        ld c,a
        jp clear_lines

; Writes "LEVEL 01 NAME" at DE.
level_name_text:
        ld hl,txt_level
        call copy_text
        ld a,(level)
        inc a
        call two_digits
        ld a,' '
        ld (de),a
        inc de
        ld ix,(level_ptr)
        ld l,(ix+L_NAME)
        ld h,(ix+L_NAME+1)
        call copy_text
        xor a
        ld (de),a
        ret

; Points (level_ptr) at level (level)'s record.
select_level:
        ld a,(level)
        ld l,a
        ld h,0
        ld de,L_SIZE
        call multiply
        ld de,levels
        add hl,de
        ld (level_ptr),hl
        ret

; HL = L * DE (L small). Uses A, BC.
multiply:
        ld a,l
        ld hl,0
        or a
        ret z
.add:   add hl,de
        dec a
        jr nz,.add
        ret

; ---- Codes ------------------------------------------------------------------------

; Reads a code of CODE_LENGTH letters on the title; a level's code takes
; the player to it.
enter_code:
        ld a,SFX_SELECT
        call play_sfx
        xor a
        ld (typed_count),a
.show:  ld bc,TITLE_CODE_LINE*256+1
        call clear_text_lines
        ld de,line_text
        ld hl,txt_code
        call copy_text
        ld hl,code_typed
        ld a,(typed_count)
        ld b,a
        or a
        jr z,.dashes
.typed: ld a,(hl)
        ld (de),a
        inc hl
        inc de
        djnz .typed
.dashes:
        ld a,(typed_count)
        ld b,a
        ld a,CODE_LENGTH
        sub b
        jr z,.end
        ld b,a
.dash:  ld a,'-'
        ld (de),a
        inc de
        djnz .dash
.end:   xor a
        ld (de),a
        ld hl,line_text
        ld c,TITLE_CODE_LINE
        ld e,COLOUR_WHITE
        call text_centred
        ld a,(typed_count)
        cp CODE_LENGTH
        jr z,.check
.key:   call wait_frame
        call read_keys
        ld a,KEY_ESC
        call key_hit
        ret nz
        ld a,KEY_DEL
        call key_hit
        jr z,.letters
        ld a,(typed_count)
        or a
        jr z,.key
        dec a
        ld (typed_count),a
        jr .show
.letters:
        ld hl,letter_keys
        ld b,26
.letter:
        push bc
        push hl
        ld a,(hl)
        call key_hit
        pop hl
        pop bc
        jr nz,.typed_one
        inc hl
        djnz .letter
        jr .key
.typed_one:
        ld a,'Z'+1
        sub b                   ; the letter
        ld hl,code_typed
        ld a,(typed_count)
        ld e,a
        ld d,0
        add hl,de
        ld a,'Z'+1
        sub b
        ld (hl),a
        ld a,(typed_count)
        inc a
        ld (typed_count),a
        ld a,SFX_SELECT
        call play_sfx
        jp .show
.check: ; the levels' codes
        ld hl,levels+L_PASS
        ld c,0
.level: push hl
        ld de,code_typed
        ld b,CODE_LENGTH
.cmp:   ld a,(de)
        cp (hl)
        jr nz,.differ
        inc hl
        inc de
        djnz .cmp
        pop hl
        ; found: level C
        ld a,c
        ld (level),a
        ld a,(unlocked)
        cp c
        jr nc,.known
        ld a,c
        ld (unlocked),a
.known: ld a,SFX_HOME
        call play_sfx
        call title_level
        ld a,25
        jp wait_frames
.differ:
        pop hl
        ld de,L_SIZE
        add hl,de
        inc c
        ld a,c
        cp LEVEL_COUNT
        jr nz,.level
        ld bc,TITLE_CODE_LINE*256+1
        call clear_text_lines
        ld hl,txt_bad_code
        ld c,TITLE_CODE_LINE
        ld e,COLOUR_SYRUP
        call text_centred
        ld a,SFX_SPLAT
        call play_sfx
        ld a,50
        jp wait_frames

; ---- A level ------------------------------------------------------------------------

; The level's card: its name, what to do, the roles it gives and their
; keys, the controls, its code; the level is built behind it, then fire
; starts it.
level_card:
        ld sp,&0100
        call select_level
        ld a,&c0
        ld (back_hi),a
        ld (text_hi),a
        ld bc,200*256+0
        call clear_lines
        call card_scene
        ld c,CARD_RULE1_Y
        call card_rule
        ld c,CARD_RULE2_Y
        call card_rule
        ld c,CARD_RULE3_Y
        call card_rule
        ld de,line_text
        call level_name_text
        ld hl,line_text
        ld c,CARD_NAME_Y
        ld e,COLOUR_YELLOW
        call text_centred
        ; "BLOBS 20  SAVE 15"
        ld de,line_text
        ld hl,txt_blobs
        call copy_text
        ld ix,(level_ptr)
        ld a,(ix+L_TOTAL)
        call two_digits
        ld hl,txt_save
        call copy_text
        ld ix,(level_ptr)
        ld a,(ix+L_NEED)
        call two_digits
        ld hl,line_text
        ld c,CARD_STATS_Y
        ld e,COLOUR_JELLY
        call text_centred
        ; "TIME 3 MIN  RATE 50"
        ld de,line_text
        ld hl,txt_time
        call copy_text
        ld ix,(level_ptr)
        ld a,(ix+L_MINUTES)
        add a,'0'
        ld (de),a
        inc de
        ld hl,txt_rate
        call copy_text
        ld ix,(level_ptr)
        ld a,(ix+L_RATE)
        call two_digits
        ld hl,line_text
        ld c,CARD_STATS_Y+CARD_LINE_STEP
        ld e,COLOUR_JELLY
        call text_centred
        call card_roles
        call card_keys
        ; "CODE ABCDE"
        ld de,line_text
        ld hl,txt_code
        call copy_text
        ld hl,(level_ptr)
        ld bc,L_PASS
        add hl,bc
        ld bc,CODE_LENGTH
        ldir
        xor a
        ld (de),a
        ld hl,line_text
        ld bc,CARD_CODE_X*256+CARD_CODE_Y
        ld e,COLOUR_GLASS
        call draw_text
        ld hl,txt_fire
        ld bc,CARD_FIRE_X*256+CARD_CODE_Y
        ld e,COLOUR_WHITE
        call draw_text
        ld a,&c0
        call show_screen
        call build_level
        ld a,(turbo)
        or a
        jr nz,start_level
.release:
        call wait_frame
        call read_input
        ld a,(input)
        and INPUT_FIRE
        jr nz,.release
.wait:  call wait_frame
        call read_input
        ld a,KEY_ESC
        call key_hit
        jp nz,title
        ld a,(input_pressed)
        and INPUT_FIRE
        jr z,.wait

; Shows the level and starts it.
start_level:
        call black_palette
        call clear_screens
        call master_to_screens
        call clear_dirt
        ; the HUD on both screens
        ld a,&80
        call draw_frame
        ld a,&c0
        call draw_frame
        ; the level's numbers
        ld ix,(level_ptr)
        ld a,(ix+L_TOTAL)
        ld (total),a
        ld a,(ix+L_NEED)
        ld (need),a
        ld a,(ix+L_MINUTES)
        ld (minutes),a
        ld a,(ix+L_RATE)
        ld (rate),a
        ld (min_rate),a
        ld a,(ix+L_DIR)
        ld (start_dir),a
        ld a,(ix+L_JAR_X)
        ld (jar_x),a
        ld a,(ix+L_JAR_Y)
        ld (jar_y),a
        ld a,(ix+L_POT_X)
        ld (pot_x),a
        ld a,(ix+L_POT_Y)
        ld (pot_y),a
        push ix
        pop hl
        ld de,L_STOCK
        add hl,de
        ld de,stock
        ld bc,ROLES
        ldir
        ; and the rest from nothing
        ld hl,level_vars
        ld de,level_vars+1
        ld bc,LEVEL_VARS_SIZE-1
        ld (hl),0
        ldir
        ld hl,blobs
        ld de,blobs+1
        ld bc,MAX_BLOBS*B_SIZE-1
        ld (hl),0
        ldir
        ld hl,particles
        ld de,particles+1
        ld bc,MAX_PARTICLES*P_SIZE-1
        ld (hl),0
        ldir
        ld a,FIRST_DROP
        ld (release_timer),a
        ld a,END_WAIT
        ld (end_timer),a
        ld a,2
        ld (hud_dirty),a
        ld (bar_dirty),a
        ld a,(jar_x)
        ld (ptr_x),a
        ld a,PTR_START_Y
        ld (ptr_y),a
        ld hl,replay_buf
        ld (replay_ptr),hl
        ld a,&80
        ld (back_hi),a
        call reset_lists
        ld a,&c0
        call show_screen
        call set_palette
        ld a,(frames)
        ld (last_flip),a
        ld a,MUSIC_LEVEL
        call play_music

; The main loop: one update, then the screens swap.
play:
        ld a,(turbo)
        or a
        jr nz,.steps
        call erase_back
        call play_input
.steps: ld a,(paused)
        or a
        jr nz,.draw
        ld b,1
        ld a,(fast)
        or a
        jr z,.step
        ld b,FAST_STEPS
.step:  push bc
        call level_step
        pop bc
        ld a,(level_over)
        or a
        jr nz,.draw
        djnz .step
.draw:  ld a,(turbo)
        or a
        jr nz,.end
        call draw_blobs
        call draw_hud
        call draw_bar
        call save_rects
        call pointer_draw
        call flip
        ld hl,updates
        inc (hl)
.end:   ld a,(level_over)
        or a
        jr z,play
        jp results

; One update of the level's world.
level_step:
        call replay_tick
        ld hl,(level_ticks)
        inc hl
        ld (level_ticks),hl
        call clock_tick
        call release_tick
        call blobs_tick
        call nuke_tick
        call particles_tick
        ; the end: time up, or every blob dropped and gone (but bouncers,
        ; which would stand there till the time is up)
        ld a,(time_up)
        or a
        jr nz,.over
        ld a,(bouncer_count)
        ld b,a
        ld a,(alive)
        sub b
        ret nz
        ld a,(nuking)
        or a
        jr nz,.gone
        ld a,(total)
        ld b,a
        ld a,(released)
        cp b
        ret c
.gone:  ld hl,end_timer
        dec (hl)
        ret nz
.over:  ld a,1
        ld (level_over),a
        ret

; The clock: a second every 50 frames, FRAMES_A_UPDATE at each update.
clock_tick:
        ld hl,sub_ticks         ; frames of the second so far
        ld a,(hl)
        add a,FRAMES_A_UPDATE
        ld (hl),a
        cp FRAMES_A_SECOND
        ret c
        sub FRAMES_A_SECOND
        ld (hl),a
        ld a,2
        ld (hud_dirty),a
        ld hl,seconds
        ld a,(hl)
        or a
        jr nz,.second
        ld a,(minutes)
        or a
        jr z,.up
        dec a
        ld (minutes),a
        ld (hl),60
.second:
        dec (hl)
        ld a,(hl)
        ld hl,minutes
        or (hl)
        ret nz
.up:    ld a,1
        ld (time_up),a
        ret

; Plays the recorded moves of replay_buf due at this update: an entry is
; the update (2 bytes), the pointer's column and line, and a button of the
; bar to press first (255 for none, REPLAY_RATE to set the rate to the
; column). The tests replay a solution of each level this way.
replay_tick:
        ld hl,(replay_ptr)
        ld e,(hl)
        inc hl
        ld d,(hl)
        inc hl
        ld a,e
        and d
        inc a
        ret z                   ; &FFFF: the end
        push hl
        ld hl,(level_ticks)
        or a
        sbc hl,de
        pop hl
        ret nz
        ld a,(hl)
        ld (ptr_x),a
        inc hl
        ld a,(hl)
        ld (ptr_y),a
        inc hl
        ld a,(hl)
        inc hl
        ld (replay_ptr),hl
        cp REPLAY_RATE
        jr nz,.button
        ld a,(ptr_x)
        ld (rate),a
        jr replay_tick
.button:
        cp 255
        call nz,press_button
        ld a,(ptr_y)
        cp PLAY_H
        call c,assign_role
        jr replay_tick

; ---- The level's card ---------------------------------------------------------------

; The hill of the title picture (kept in bank 4) at the bottom of the card:
; walking blobs, the bridge over the syrup, the pot.
card_scene:
        ld a,RAM_TITLE
        call set_ram
        ld c,CARD_SCENE_FROM
        ld b,CARD_SCENE_LINES
.line:  push bc
        call line_addr          ; on the screen at &C000
        ld a,h
        sub &80                 ; the same line of the picture at &4000
        ld h,a
        push hl
        ld a,c
        add a,CARD_SCENE_Y-CARD_SCENE_FROM
        ld c,a
        call line_addr
        ex de,hl
        pop hl
        ld bc,80
        ldir
        pop bc
        inc c
        djnz .line
        ld a,RAM_MAIN
        jp set_ram

; A thin line across the card, on line C. Uses A, B, HL.
card_rule:
        call line_addr
        ld a,l
        add a,CARD_RULE_X
        ld l,a
        adc a,h
        sub l
        ld h,a
        ld b,80-2*CARD_RULE_X
.byte:  ld (hl),COLOUR_STEEL_DARK
        inc hl
        djnz .byte
        ret

; The seven roles' icons, the key of each under it, and how many of it the
; level gives (a dash when none).
card_roles:
        call bank_in            ; the icons are in bank 5
        ld de,icons+BUTTON_ROLES*BUTTON_W*ICON_H
        ld b,CARD_ICON_X
.icon:  push bc
        ld c,CARD_ICON_Y
        call put_icon
        pop bc
        ld a,b
        add a,CARD_ICON_STEP
        ld b,a
        cp CARD_ICON_X+ROLES*CARD_ICON_STEP
        jr nz,.icon
        call bank_out
        ld ix,(level_ptr)
        ld c,CARD_ICON_X+1      ; a character is 3 bytes, an icon 6
        ld a,'1'
.role:  push af
        push bc
        ld (line_text),a
        xor a
        ld (line_text+1),a
        ld b,c
        ld c,CARD_DIGIT_Y
        ld e,COLOUR_YELLOW
        ld hl,line_text
        call draw_text
        ld a,(ix+L_STOCK)
        ld hl,txt_none
        ld e,COLOUR_STEEL
        or a
        jr z,.count
        ld de,line_text
        cp 10
        jr nc,.two
        add a,'0'
        ld (de),a
        inc de
        xor a
        ld (de),a
        jr .shown
.two:   call two_digits
.shown: ld hl,line_text
        ld e,COLOUR_WHITE
.count: pop bc
        push bc
        ld b,c
        inc hl
        ld a,(hl)
        dec hl
        or a
        jr z,.one
        dec b                   ; two characters: under the whole icon
.one:   ld c,CARD_COUNT_Y
        call draw_text
        pop bc
        inc ix
        ld a,c
        add a,CARD_ICON_STEP
        ld c,a
        pop af
        inc a
        cp '1'+ROLES
        jr nz,.role
        ret

; The controls, a line each: the keys in yellow, what they do in white.
card_keys:
        ld ix,card_key_table
        ld c,CARD_KEYS_Y
.key:   ld l,(ix+0)
        ld h,(ix+1)
        ld a,h
        or l
        ret z
        push bc
        ld b,CARD_KEY_X
        ld e,COLOUR_YELLOW
        call draw_text
        pop bc
        push bc
        ld l,(ix+2)
        ld h,(ix+3)
        ld b,CARD_ACTION_X
        ld e,COLOUR_WHITE
        call draw_text
        pop bc
        ld de,4
        add ix,de
        ld a,c
        add a,CARD_LINE_STEP
        ld c,a
        jr .key

; ---- The HUD ------------------------------------------------------------------------

; The line under the playfield and the bar's icons, on screen A.
draw_frame:
        ld (back_hi),a
        ld (text_hi),a
        ld c,HUD_LINE
        call line_addr
        ld b,80
.line:  ld (hl),COLOUR_STEEL_DARK
        inc hl
        djnz .line
        call bank_in            ; the icons are in bank 5
        ld de,icons
        ld b,0
.icon:  push bc
        ld a,b
        add a,a
        ld c,a
        add a,a
        add a,c                 ; * 6
        add a,BAR_X
        ld b,a
        ld c,ICON_Y
        call put_icon
        pop bc
        inc b
        ld a,b
        cp BUTTONS
        jr nz,.icon
        jp bank_out

; Copies the icon at DE (in bank 5, which must be in) to column B, line C of
; the back screen. Returns DE past the icon. Uses A, BC, HL.
put_icon:
        ld a,ICON_H
.row:   push af
        push bc
        push de
        call line_addr
        pop de
        pop bc
        ld a,l
        add a,b
        ld l,a
        adc a,h
        sub l
        ld h,a
        ex de,hl
        push bc
        ld bc,BUTTON_W
        ldir
        pop bc
        ex de,hl                ; DE: the icon's next line
        inc c
        pop af
        dec a
        jr nz,.row
        ret

; "OUT 00 SAVED 00/00 0:00" on the back screen when it changed.
draw_hud:
        ld a,(hud_dirty)
        or a
        ret z
        dec a
        ld (hud_dirty),a
        ld de,line_text
        ld hl,txt_out
        call copy_text
        ld a,(alive)
        call two_digits
        ld hl,txt_saved
        call copy_text
        ld a,(saved)
        call two_digits
        ld a,'/'
        ld (de),a
        inc de
        ld a,(need)
        call two_digits
        ld a,' '
        ld (de),a
        inc de
        ld a,(minutes)
        add a,'0'
        ld (de),a
        inc de
        ld a,':'
        ld (de),a
        inc de
        ld a,(seconds)
        call two_digits
        xor a
        ld (de),a
        ; only the characters that changed since this screen showed the line
        ld a,(back_hi)
        ld (text_hi),a
        ld hl,hud_shown0
        cp &80
        jr z,.shown
        ld hl,hud_shown1
.shown: ld de,line_text
        ld b,STATUS_X
        push bc
        call bank_in            ; the font
        pop bc
.char:  ld a,(de)
        or a
        jp z,bank_out
        cp (hl)
        jr z,.same
        ld (hl),a
        push hl
        push de
        push bc
        ld c,STATUS_Y
        ld e,COLOUR_WHITE
        call draw_char
        pop bc
        pop de
        pop hl
.same:  inc hl
        inc de
        inc b
        inc b
        inc b
        jr .char

; The bar's numbers and marks on the back screen when they changed: the
; lowest and the current rate, the stock of each role; a mark under the
; chosen role and under pause, fast and give up when they are on.
draw_bar:
        ld a,(bar_dirty)
        or a
        ret z
        dec a
        ld (bar_dirty),a
        ld a,(back_hi)
        ld (text_hi),a
        ld b,0
.button:
        push bc
        ; its number: the rate over faster, the stock over a role (none
        ; when it is used up), so that the numbers stand apart
        ld a,b
        or a
        jr z,.mark
        dec a
        ld a,(rate)
        ld e,COLOUR_YELLOW
        jr z,.number
        ld a,b
        cp BUTTON_PAUSE
        jr nc,.mark
        sub BUTTON_ROLES
        ld e,a
        ld d,0
        ld hl,stock
        add hl,de
        ld a,(hl)
        ld e,COLOUR_WHITE
.number:
        push de
        ld de,line_text
        or a
        jr nz,.digits
        ld hl,txt_blank
        call copy_text
        ld (de),a               ; copy_text ends with A zero
        jr .text
.digits:
        call two_digits
.text:  pop de
        pop bc
        push bc
        ld a,b
        add a,a
        ld c,a
        add a,a
        add a,c
        add a,BAR_X
        ld b,a
        ld c,DIGITS_Y
        ld hl,line_text
        call draw_text
.mark:  pop bc
        push bc
        call button_on
        ld e,0
        jr z,.off
        ld e,COLOUR_YELLOW
.off:   ld a,b
        add a,a
        ld c,a
        add a,a
        add a,c
        add a,BAR_X
        ld b,a
        ld c,MARK_Y
        ld d,MARK_H
.line:  push bc
        push de
        call line_addr
        pop de
        pop bc
        ld a,l
        add a,b
        ld l,a
        adc a,h
        sub l
        ld h,a
        push bc
        ld b,BUTTON_W
.byte:  ld (hl),e
        inc hl
        djnz .byte
        pop bc
        inc c
        dec d
        jr nz,.line
        pop bc
        inc b
        ld a,b
        cp BUTTONS
        jr nz,.button
        ret

; NZ if button B is on: the chosen role, pause, fast, give up armed or on.
; Keeps BC.
button_on:
        ld a,b
        sub BUTTON_ROLES
        ld hl,role
        cp (hl)
        jr z,.yes
        ld a,b
        cp BUTTON_PAUSE
        ld a,(paused)
        jr z,.flag
        ld a,b
        cp BUTTON_FAST
        ld a,(fast)
        jr z,.flag
        ld a,b
        cp BUTTON_NUKE
        jr nz,.no
        ld a,(nuke_armed)
        ld hl,nuking
        or (hl)
.flag:  or a
        ret
.yes:   or 1
        ret
.no:    xor a
        ret

; ---- The pointer and the keys ---------------------------------------------------------

play_input:
        call read_input
        call move_pointer
        ld a,(nuke_armed)
        or a
        jr z,.keys
        dec a
        ld (nuke_armed),a
        jr nz,.keys
        ld a,2
        ld (bar_dirty),a
.keys:  ; 1-7: the roles
        ld hl,role_keys
        ld b,ROLES
.role:  push bc
        push hl
        ld a,(hl)
        call key_hit
        pop hl
        pop bc
        jr z,.next_key
        ld a,ROLES
        sub b
        add a,BUTTON_ROLES
        call press_button
        jr .others
.next_key:
        inc hl
        djnz .role
.others:
        ld a,(input_pressed)
        and INPUT_NEXT
        jr z,.pause
        ld a,(role)
        inc a
        cp ROLES
        jr c,.pick
        xor a
.pick:  add a,BUTTON_ROLES
        call press_button
.pause: ld a,KEY_P
        call key_hit
        ld a,BUTTON_PAUSE
        call nz,press_button
        ld a,KEY_F
        call key_hit
        ld a,BUTTON_FAST
        call nz,press_button
        ld a,KEY_ESC
        call key_hit
        ld a,BUTTON_NUKE
        call nz,press_button
        ld a,KEY_MINUS
        call key_down
        ld a,BUTTON_SLOWER
        call nz,press_button
        ld a,KEY_PLUS
        call key_down
        ld a,BUTTON_FASTER
        call nz,press_button
        ; fire
        ld a,(input_pressed)
        and INPUT_FIRE
        jr z,.held
        ld a,(ptr_y)
        cp BAR_TOP
        jp c,assign_role
        call pointer_button
        ret c
        jp press_button
.held:  ; held on a rate button, the rate keeps changing
        ld a,(input)
        and INPUT_FIRE
        jr z,.hover
        ld a,(ptr_y)
        cp BAR_TOP
        jr c,.hover
        call pointer_button
        jr c,.hover
        cp BUTTON_ROLES
        jp c,press_button
.hover: ; is there a blob under the pointer?
        xor a
        ld (hover),a
        ld a,(ptr_y)
        cp PLAY_H
        ret nc
        ld ix,blobs
        ld b,MAX_BLOBS
        ld de,B_SIZE
.blob:  push bc
        call under_pointer
        pop bc
        jr z,.found
        add ix,de
        djnz .blob
        ret
.found: ld a,1
        ld (hover),a
        ret

; The bar's button under the pointer in A; carry if none.
pointer_button:
        ld a,(ptr_x)
        srl a
        sub BAR_X
        ret c
        ld b,0
.count: sub BUTTON_W
        jr c,.found
        inc b
        jr .count
.found: ld a,b
        cp BUTTONS
        ccf
        ret

; Moves the pointer with the arrows or the joystick, faster while held.
move_pointer:
        ld a,(input)
        and INPUT_UP+INPUT_DOWN+INPUT_LEFT+INPUT_RIGHT
        jr nz,.held
        ld (ptr_hold),a
        ret
.held:  ld hl,ptr_hold
        ld a,(hl)
        cp PTR_FASTEST
        jr nc,.speed
        inc (hl)
.speed: ld a,(hl)
        ld c,1
        cp PTR_FASTER
        jr c,.go
        inc c
        cp PTR_FASTEST
        jr c,.go
        inc c                   ; C: pixels a step
.go:    ld a,(input)
        ld b,a
        ld hl,ptr_x
        bit 2,b
        jr z,.right
        ld a,(hl)
        sub c
        jr c,.left_edge
        cp PTR_HALF
        jr nc,.x
.left_edge:
        ld a,PTR_HALF
.x:     ld (hl),a
.right: bit 3,b
        jr z,.up
        ld a,(hl)
        add a,c
        cp PLAY_W-PTR_HALF
        jr c,.x2
        ld a,PLAY_W-PTR_HALF-1
.x2:    ld (hl),a
.up:    sla c                   ; lines are half as wide as pixels
        ld hl,ptr_y
        bit 0,b
        jr z,.down
        ld a,(hl)
        sub c
        jr c,.top
        cp PTR_HALF
        jr nc,.y
.top:   ld a,PTR_HALF
.y:     ld (hl),a
.down:  bit 1,b
        ret z
        ld a,(hl)
        add a,c
        cp 200-PTR_HALF
        jr c,.y2
        ld a,200-PTR_HALF-1
.y2:    ld (hl),a
        ret

; Presses button A of the bar.
press_button:
        cp BUTTON_SLOWER
        jr nz,.faster
        ld hl,min_rate
        ld a,(rate)
        cp (hl)
        ret z
        dec a
        jr .rate
.faster:
        cp BUTTON_FASTER
        jr nz,.role
        ld a,(rate)
        cp 99
        ret nc
        inc a
.rate:  ld (rate),a
        ld a,2
        ld (bar_dirty),a
        ret
.role:  cp BUTTON_PAUSE
        jr nc,.pause
        sub BUTTON_ROLES
        ld hl,role
        cp (hl)
        ret z
        ld (hl),a
        ld a,SFX_SELECT
        call play_sfx
        jr .dirty
.pause: jr nz,.fast
        ld a,(paused)
        xor 1
        ld (paused),a
        jr .dirty
.fast:  cp BUTTON_FAST
        jr nz,.nuke
        ld a,(fast)
        xor 1
        ld (fast),a
        jr .dirty
.nuke:  ld a,(nuking)
        or a
        ret nz
        ld a,(nuke_armed)
        or a
        jr nz,.boom
        ld a,NUKE_WINDOW
        ld (nuke_armed),a
        jr .dirty
.boom:  ld a,1
        ld (nuking),a
        ld a,SFX_POP
        call play_sfx
.dirty: ld a,2
        ld (bar_dirty),a
        ret

; ---- The end of a level ------------------------------------------------------------------

results:
        ld a,(need)
        ld b,a
        ld a,(saved)
        cp b
        ld a,0
        jr c,.lost
        inc a
.lost:  ld (won),a
        ld a,(turbo)
        or a
        jr z,.show
        ld a,1
        ld (finished),a
.spin:  jr .spin                ; the tests read the result here
.show:  call stop_music
        ld a,(won)
        or a
        ld a,SFX_WIN
        jr nz,.sound
        ld a,SFX_LOSE
.sound: call play_sfx
        ; on the screen shown last
        ld a,(back_hi)
        xor &40
        ld (back_hi),a
        ld (text_hi),a
        ld bc,RESULT_LINES*256+RESULT_TOP
        call clear_lines
        ld hl,txt_well_done
        ld a,(won)
        or a
        jr nz,.head
        ld hl,txt_not_enough
.head:  ld c,RESULT_TOP+4
        ld e,COLOUR_YELLOW
        call text_centred
        ; "SAVED 08 OF 10"
        ld de,line_text
        ld hl,txt_saved_of
        call copy_text
        ld a,(saved)
        call two_digits
        ld hl,txt_of
        call copy_text
        ld a,(total)
        call two_digits
        ld hl,line_text
        ld c,RESULT_TOP+16
        ld e,COLOUR_WHITE
        call text_centred
        ; "NEEDED 05"
        ld de,line_text
        ld hl,txt_needed
        call copy_text
        ld a,(need)
        call two_digits
        ld hl,line_text
        ld c,RESULT_TOP+26
        ld e,COLOUR_WHITE
        call text_centred
        ld a,(won)
        or a
        jr z,.again
        ld a,(level)
        cp LEVEL_COUNT-1
        jr nc,.all_done
        ; the next level: its code, and it is open
        inc a
        ld (level),a
        ld hl,unlocked
        cp (hl)
        jr c,.open
        ld (hl),a
.open:  call select_level
        ld de,line_text
        ld hl,txt_next_code
        call copy_text
        ld hl,(level_ptr)
        ld bc,L_PASS
        add hl,bc
        ld bc,CODE_LENGTH
        ldir
        xor a
        ld (de),a
        ld hl,line_text
        ld c,RESULT_TOP+40
        ld e,COLOUR_GLASS
        call text_centred
        ld hl,txt_fire_next
        jr .keys
.all_done:
        ld hl,txt_all_home
        ld c,RESULT_TOP+40
        ld e,COLOUR_JELLY
        call text_centred
        xor a
        ld (level),a
        ld hl,txt_fire_title
        jr .keys
.again: ld hl,txt_fire_again
.keys:  ld c,RESULT_TOP+54
        ld e,COLOUR_YELLOW
        call text_centred
        ld hl,txt_esc_title
        ld c,RESULT_TOP+64
        ld e,COLOUR_GLASS
        call text_centred
        ld a,(back_hi)
        call show_screen
.release:
        call wait_frame
        call read_input
        ld a,(input)
        and INPUT_FIRE
        jr nz,.release
.wait:  call wait_frame
        call read_input
        ld a,KEY_ESC
        call key_hit
        jp nz,title
        ld a,(input_pressed)
        and INPUT_FIRE
        jr z,.wait
        ld a,(won)
        or a
        jp z,level_card
        ld a,(level)
        or a
        jp z,title              ; after the last level
        jp level_card
