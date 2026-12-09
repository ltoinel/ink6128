; ---- Texts and variables ----------------------------------------------------------

txt_press:      db "PRESS FIRE TO DEFEND",0
TXT_PRESS_LEN   equ $-txt_press-1
txt_keys:       db "SPACE FIRE B BOMB H HYPER",0
TXT_KEYS_LEN    equ $-txt_keys-1
txt_best:       db "BEST",0
txt_wave_n:     db "WAVE 00",0
txt_lives:      db "S0",0
txt_bombs:      db "B0",0
txt_cleared:    db "WAVE CLEARED",0
txt_lost:       db "THE COLONY IS LOST",0
txt_game_over:  db "GAME OVER",0

; Far stars: column (0-127), line, byte.
stars:
        db 3,40,STAR_A, 17,71,STAR_B, 29,52,STAR_A, 44,96,STAR_B
        db 58,37,STAR_B, 66,118,STAR_A, 79,63,STAR_A, 91,140,STAR_B
        db 103,45,STAR_A, 112,88,STAR_B, 121,129,STAR_A, 9,110,STAR_B
STAR_COUNT      equ ($-stars)/3

; The laser beam: a sprite one line high, its width set when it is drawn.
laser_sprite:   db 0,1
        db LASER_A,LASER_B,LASER_A,LASER_A,LASER_B,LASER_A,LASER_A,LASER_B
        db LASER_A,LASER_B,LASER_A,LASER_A,LASER_B,LASER_A,LASER_A,LASER_B
        db LASER_A,LASER_B,LASER_A,LASER_A,LASER_B,LASER_A,LASER_A,LASER_B
        db LASER_A,LASER_B,LASER_A,LASER_A,LASER_B,LASER_A,LASER_A,LASER_B
        db LASER_A,LASER_B,LASER_A,LASER_A,LASER_B,LASER_A,LASER_A,LASER_B
        db LASER_A,LASER_B,LASER_A,LASER_A,LASER_B,LASER_A,LASER_A,LASER_B
        db LASER_A,LASER_B,LASER_A,LASER_A,LASER_B,LASER_A,LASER_A,LASER_B
        db LASER_A,LASER_B,LASER_A,LASER_A,LASER_B,LASER_A,LASER_A,LASER_B
        db LASER_A,LASER_B,LASER_A,LASER_A,LASER_B,LASER_A,LASER_A,LASER_B
        db LASER_A,LASER_B,LASER_A,LASER_A,LASER_B,LASER_A,LASER_A,LASER_B

ram_config:     db RAM_MAIN
band:           db 0            ; the interrupt's band of lines, 0 at the VSYNC
raster_on:      db 0            ; the raster sky is on (in a game)
sky_flash:      db 0            ; Gate Array colour of the sky during a flash, 0 for none
shake:          db 0
shimmer:        db 0            ; the title's step of the aurora's greens, 0-2            ; updates the screen still shakes for
frames:         db 0
last_flip:      db 0
ticks:          db 0
input:          db 0
input_pressed:  db 0
seed:           dw &5eed
back_hi:        db &80
text_hi:        db &c0
text_colour:    db 0
number_text:    ds 8

; the lists of what is drawn on each screen
sprite_list:    dw 0
dot_list:       dw 0
terrain_cam0:   dw NO_TERRAIN      ; the camera of the hills on each screen
terrain_cam1:   dw NO_TERRAIN
sprites0:       ds 2+MAX_SPRITES*S_SIZE
sprites1:       ds 2+MAX_SPRITES*S_SIZE
dots0:          ds 2+MAX_DOTS*3
dots1:          ds 2+MAX_DOTS*3
spr_w:          db 0
spr_h:          db 0
spr_n:          db 0
dot_byte:       db 0

; the game
score:          ds 3
hiscore:        db 0,&50,&00
lives:          db 0
bombs:          db 0
wave:           db 0
planet_lost:    db 0
game_over:      db 0
hud_dirty:      db 0
wave_timer:     db 0
spawn_timer:    db 0
spawn_index:    db 0
reserve_raiders: db 0
reserve_drifters: db 0
flash:          db 0
star_shift:     db 0
colonist_index: db 0
spark_left:     db 0
spark_colour:   db 0

msg_text:       dw 0
msg_colour:     db 0
msg_draw:       db 0
msg_clear:      db 0
msg_timer:      db 0

; the ship: ship_x and ship_y are laid out as an actor's x and y
ship_x:         dw 0
ship_y:         db 0
ship_vx:        dw 0
ship_dir:       db 0
ship_dead:      db 0
ship_safe:      db 0
cam_x:          dw 0
cam_lead:       db 0
carrying:       db 255

laser_wait:     db 0
laser_time:     db 0
laser_y:        db 0
laser_from:     db 0
laser_to:       db 0
laser_best:     db 0

enemies:        ds MAX_ENEMIES*E_SIZE
bullets:        ds MAX_BULLETS*B_SIZE
particles:      ds MAX_PARTICLES*P_SIZE
colonists:      ds MAX_COLONISTS*C_SIZE

; the music player
voices:         ds 3*V_SIZE
music_on:       db 0
sfx_ptr:        dw 0
mixer:          db &3f
instr_flags:    db 0
instr_noise:    db 0
instr_slide:    db 0
voice_volume:   db 0
