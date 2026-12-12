; ---- Engine: the variables of input.asm ---------------------------------------
;
; key_table, written by keyTableAsm() of disks/lib/input.ts, goes with them.

input:          db 0            ; the controls held, the game's bits
input_pressed:  db 0            ; the controls pressed since the read before
wait_mask:      db 0            ; the controls wait_input waits for
