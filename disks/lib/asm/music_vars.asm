; ---- Engine: the variables of music.asm ---------------------------------------

voices:         ds 3*V_SIZE     ; the state of each voice
music_on:       db 0            ; a song plays
sfx_ptr:        dw 0            ; the sound effect's next frame, 0 for none
mixer:          db &3f          ; PSG R7 as the voices set it this frame
instr_flags:    db 0            ; the instrument of the voice being played
instr_noise:    db 0
instr_slide:    db 0
voice_volume:   db 0
