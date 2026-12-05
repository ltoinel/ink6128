; ---- Variables ------------------------------------------------------------------

        align 256
mask_table:     ds 256          ; sprite masks, by sprite byte
lines:          ds 200*2        ; screen offset of each line
scrmap:         ds PLAY_W*PLAY_H ; tiles of the screen shown
dirty_c0:       ds PLAY_W*PLAY_H ; tiles to redraw, screen at &C000
dirty_80:       ds PLAY_W*PLAY_H ; ... and at &8000
ents:           ds SLOTS*E_SIZE
voices:         ds 3*V_SIZE
        align 4
text_pairs:     ds 4
line_text:      ds 32
money_text:     ds 1            ; "$", then the number
num_text:       ds 7
time_text:      ds 6
arrow_text:     ds 2

ram_config:     db RAM_MAIN
frames:         db 0
last_flip:      db 0
input:          db 0
input_pressed:  db 0
seed:           dw &5eed
back:           db &c0
tile_base:      db &c0

spr_w:          db 0
spr_stride:     db 0
spr_h:          db 0
spr_src:        dw 0
spr_x:          db 0
spr_y:          db 0
mark_x0:        db 0
mark_x1:        db 0
box_line:       db 0
box_lines:      db 0
box_fill:       db 0
box_x:          db 0
box_w:          db 0
num_zeros:      db 0

org_x:          dw 0
org_y:          dw 0
scr_x:          db 0
scr_y:          db 0
bx:             dw 0
by:             dw 0
bmask:          db 0
bhw:            db 0
bhh:            db 0
ov_margin:      db 0
touch_margin:   db 0
probe_dist:     db 0
exit_x:         dw 0
exit_y:         dw 0
drive_mode:     db 0
lane_ptr:       dw 0
lane_options:   db 0
chase_first:    db 0
chase_second:   db 0
contact:        db 0
bust_timer:     db 0

wanted:         db 0
heat_timer:     db 0
money:          dw 0
mission:        db 0
mission_start:  dw 0
step_ptr:       dw 0
fail_reason:    db 0
timer_on:       db 0
timer_sub:      db 0
timer_last:     db 0
timer_secs:     db 0
special_zone:   db 255
special_model:  db 0
item_zone:      db 255
item_taken:     db 0
zone_x:         dw 0
zone_y:         dw 0
police_timer:   db 0
traffic_timer:  db 0
ped_timer:      db 0

hud_objective:  db 0
hud_arrow:      db 0
hud_money:      dw 0
hud_wanted:     db 0
hud_secs:       db 0
arrow_zone:     db 0
arrow_dx:       dw 0
arrow_dy:       dw 0
arrow_adx:      dw 0
arrow_ady:      dw 0

music_on:       db 0
radio_on:       db 0
sfx_ptr:        dw 0
mixer:          db &3f
instr_flags:    db 0
instr_noise:    db 0
instr_slide:    db 0
voice_volume:   db 0
