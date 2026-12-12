; ---- Engine: the variables of hw.asm ------------------------------------------

ram_config:     db RAM_MAIN     ; the RAM configuration set_ram chose last
band:           db 0            ; the interrupt's band of lines, 0 at the VSYNC
frames:         db 0            ; frames counted by the interrupt, 0 again after 255
seed:           dw &5eed        ; the state of random, never 0
