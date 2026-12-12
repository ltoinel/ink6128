; ---- Engine: the variables of screen.asm --------------------------------------

back_hi:        db &80          ; the screen drawn on: &80 or &C0
last_flip:      db 0            ; (frames) at the last flip
sprite_list:    dw 0            ; the back screen's lists
dot_list:       dw 0
sprites0:       ds 2+MAX_SPRITES*S_SIZE ; what was drawn on the screen at &8000
sprites1:       ds 2+MAX_SPRITES*S_SIZE ; and at &C000
dots0:          ds 2+MAX_DOTS*DOT_SIZE
dots1:          ds 2+MAX_DOTS*DOT_SIZE
spr_w:          db 0            ; the sprite xor_sprite draws: bytes in a line,
spr_h:          db 0            ; lines,
spr_n:          db 0            ; bytes drawn on a line
dot_byte:       db 0
