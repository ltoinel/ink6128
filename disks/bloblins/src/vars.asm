; ---- Texts and variables ----------------------------------------------------------

txt_title_keys: db "FIRE PLAY   ARROWS LEVEL",0
txt_title_code: db "P TYPE A LEVEL CODE",0
txt_level:      db "LEVEL ",0
txt_code:       db "CODE ",0
txt_bad_code:   db "NO LEVEL HAS THAT CODE",0
txt_blobs:      db "BLOBS ",0
txt_save:       db "  SAVE ",0
txt_time:       db "TIME ",0
txt_rate:       db " MIN  RATE ",0
txt_fire:       db "PRESS FIRE",0
txt_out:        db "OUT ",0
txt_saved:      db " SAVED ",0
txt_well_done:  db "WELL DONE!",0
txt_not_enough: db "NOT ENOUGH BLOBS HOME",0
txt_saved_of:   db "SAVED ",0
txt_of:         db " OF ",0
txt_blank:      db "  ",0
txt_needed:     db "NEEDED ",0
txt_next_code:  db "NEXT LEVEL CODE ",0
txt_all_home:   db "ALL THE LEVELS DONE!",0
txt_fire_next:  db "FIRE: NEXT LEVEL",0
txt_fire_again: db "FIRE: TRY AGAIN",0
txt_fire_title: db "FIRE: TITLE",0
txt_esc_title:  db "ESC: TITLE",0
txt_none:       db "-",0

; The controls on the level's card: the keys, then what they do.
card_key_table:
        dw key_arrows,act_arrows
        dw key_fire,act_fire
        dw key_roles,act_roles
        dw key_rate,act_rate
        dw key_pause,act_pause
        dw key_quit,act_quit
        dw key_joy,act_joy
        dw 0
key_arrows:     db "ARROWS",0
act_arrows:     db "MOVE POINTER",0
key_fire:       db "SPACE COPY",0
act_fire:       db "GIVE ROLE",0
key_roles:      db "1-7  TAB",0
act_roles:      db "CHOOSE ROLE",0
key_rate:       db "-  +",0
act_rate:       db "DROP RATE",0
key_pause:      db "P  F",0
act_pause:      db "PAUSE  FAST",0
key_quit:       db "ESC TWICE",0
act_quit:       db "GIVE UP",0
key_joy:        db "JOYSTICK",0
act_joy:        db "POINTER FIRE",0

; Keys 1 to 7 pick the roles.
role_keys:      db 64,65,57,56,49,48,41
; A to Z, for the codes.
letter_keys:    db 69,54,62,61,58,53,52,44,35,45,37,36,38,46,34,27,67,50,60,51,42,55,59,63,43,71

ram_config:     db RAM_MAIN
band:           db 0            ; interrupts since the last frame
frames:         db 0
last_flip:      db 0
updates:        db 0            ; screens shown in a level
idle:           dw 0            ; turns of the flip's wait loop
input:          db 0
input_pressed:  db 0
keys:           ds 10
keys_new:       ds 10
back_hi:        db &80
text_hi:        db &c0
text_colour:    db 0
line_text:      ds 32
turbo:          db 0            ; the tests: no drawing, no waiting
finished:       db 0            ; the tests: a level ended

; the lists of what is drawn on each screen
rect_list:      dw 0
pend_back:      dw 0
pend_other:     dw 0
ptr_drawn0:     ds 4            ; the pointer on each screen: shape, address
ptr_drawn1:     ds 4
rect_end:       dw 0            ; where the next sprite's entry goes
rect_room:      db 0            ; entries left in the back screen's list
erase_end:      dw 0
erase_next:     dw 0
spr_data:       dw 0
saved_sp:       dw 0
spr_w:          db 0
spr_h:          db 0
dirt_x0:        db 255
dirt_x1:        db 0
dirt_y0:        db 255
dirt_y1:        db 0
cell_texture:   dw 0
cell_shape:     dw 0
dug:            db 0
hit_hard:       db 0

; the game
level:          db 0
unlocked:       db 0
level_ptr:      dw levels
typed_count:    db 0
code_typed:     ds CODE_LENGTH

; the level's numbers
total:          db 0
need:           db 0
minutes:        db 0
rate:           db 0
min_rate:       db 0
start_dir:      db 1
jar_x:          db 0
jar_y:          db 0
pot_x:          db 0
pot_y:          db 0
stock:          ds ROLES
ptr_x:          db 80
ptr_y:          db 80
replay_ptr:     dw replay_buf

; set to 0 when a level starts
level_vars:
released:       db 0
alive:          db 0
saved:          db 0
lost:           db 0
nuking:         db 0
nuke_armed:     db 0
paused:         db 0
fast:           db 0
role:           db 0
level_ticks:    dw 0
seconds:        db 0
sub_ticks:      db 0
time_up:        db 0
level_over:     db 0
won:            db 0
hover:          db 0
ptr_hold:       db 0
hud_dirty:      db 0
hud_shown0:     ds 32           ; the HUD line each screen shows (0: nothing yet)
hud_shown1:     ds 32
bar_dirty:      db 0
release_timer:  db 0
end_timer:      db 0
bouncer_count:  db 0
bouncers:       ds MAX_BOUNCERS*2
LEVEL_VARS_SIZE equ $-level_vars

; the music player
voices:         ds 3*V_SIZE
music_on:       db 0
sfx_ptr:        dw 0
mixer:          db &3f
instr_flags:    db 0
instr_noise:    db 0
instr_slide:    db 0
voice_volume:   db 0
