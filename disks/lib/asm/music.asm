; ---- Engine: music and sound effects on the AY-3-8912 -------------------------
;
; Part of the game engine of disks/lib/asm (disks/README.md, "The engine").
; Its variables are in music_vars.asm; it needs psg_write and sound_off of
; hw.asm, whose interrupt calls music_tick 50 times a second when the game
; sets ENGINE_MUSIC to 1. musicAsm() of disks/lib/music.ts writes its data:
; note_periods, instruments, songs and sfx_table.
;
; Three voices read streams of commands:
;   0-95      note (semitones from C1), then its length in frames
;   96        rest, then its length
;   128+i     instrument i
;   250 lo hi play the pattern at lo hi, then come back (one level)
;   251       end of a pattern
;   252 lo hi go on at lo hi (loop)
; An instrument: flags (1 tone, 2 noise, 4 pitch drop), noise period,
; pitch drop per frame, volume envelope (255: hold), arpeggio (128: loop).
; Sound effects take the third voice over while they play.

REST     equ 96
MUS_CALL equ 250
MUS_RET  equ 251
MUS_JUMP equ 252

; Voice state
V_PTR    equ 0
V_RET    equ 2
V_WAIT   equ 4
V_NOTE   equ 5
V_INSTR  equ 6
V_ENV    equ 8
V_ARP    equ 10
V_SLIDE  equ 12
V_SIZE   equ 14

; Starts song A.
play_music:
        di
        add a,a
        ld e,a
        ld d,0
        ld hl,songs
        add hl,de
        ld a,(hl)
        inc hl
        ld h,(hl)
        ld l,a                  ; the song: three stream addresses
        ld ix,voices
        ld b,3
.voice: ld e,(hl)
        inc hl
        ld d,(hl)
        inc hl
        ld (ix+V_PTR),e
        ld (ix+V_PTR+1),d
        ld (ix+V_WAIT),1
        ld (ix+V_NOTE),REST
        ld de,V_SIZE
        add ix,de
        djnz .voice
        ld a,1
        ld (music_on),a
        ei
        ret

stop_music:
        di
        xor a
        ld (music_on),a
        call sound_off
        ei
        ret

; Plays sound effect A (on the third voice).
play_sfx:
        push hl
        push de
        add a,a
        ld e,a
        ld d,0
        ld hl,sfx_table
        add hl,de
        ld e,(hl)
        inc hl
        ld d,(hl)
        di
        ld (sfx_ptr),de
        ei
        pop de
        pop hl
        ret

; Called 50 times a second, from the interrupt.
music_tick:
        ld a,&3f                ; all off: the voices turn on what they use
        ld (mixer),a
        ld a,(music_on)
        or a
        jr z,.sfx
        ld ix,voices
        ld iy,0                 ; voice number in IYL
        ld b,3
.voice: push bc
        call voice_tick
        pop bc
        ld de,V_SIZE
        add ix,de
        inc iyl
        djnz .voice
.sfx:   call sfx_tick
        ld a,(mixer)
        ld c,a
        ld a,7
        jp psg_write

; Advances voice IX (number IYL) by one frame and sets its sound.
voice_tick:
        dec (ix+V_WAIT)
        call z,voice_read
        ld a,(ix+V_NOTE)
        cp REST
        jp z,.silent
        ld l,(ix+V_INSTR)
        ld h,(ix+V_INSTR+1)
        ld a,(hl)               ; flags
        ld (instr_flags),a
        inc hl
        ld a,(hl)
        ld (instr_noise),a
        inc hl
        ld a,(hl)
        ld (instr_slide),a
        ; volume: the envelope, held on its last value
        ld l,(ix+V_ENV)
        ld h,(ix+V_ENV+1)
        ld a,(hl)
        inc hl
        ld c,a
        ld a,(hl)
        cp 255
        jr z,.hold
        ld (ix+V_ENV),l
        ld (ix+V_ENV+1),h
.hold:  ld a,c
        ld (voice_volume),a
        ; pitch: note + arpeggio
        ld a,(ix+V_NOTE)
        ld c,a
        ld l,(ix+V_ARP)
        ld h,(ix+V_ARP+1)
        ld a,h
        or l
        jr z,.pitch
        ld a,(hl)
        inc hl
        cp 128
        jr nz,.arp
        ld e,(ix+V_INSTR)       ; loop the arpeggio
        ld d,(ix+V_INSTR+1)
        ex de,hl
        ld de,5
        add hl,de
        ld a,(hl)
        inc hl
        ld h,(hl)
        ld l,a
        ld a,(hl)
        inc hl
.arp:   ld (ix+V_ARP),l
        ld (ix+V_ARP+1),h
        add a,c
        ld c,a
.pitch: ld a,c
        cp 96
        jr c,.note
        ld a,95
.note:  add a,a
        ld e,a
        ld d,0
        ld hl,note_periods
        add hl,de
        ld e,(hl)
        inc hl
        ld d,(hl)
        ; pitch drop (drums)
        ld a,(instr_flags)
        and 4
        jr z,.period
        ld a,(ix+V_SLIDE)
        ld l,a
        ld h,0
        add hl,de
        ex de,hl
        ld a,(instr_slide)
        add a,(ix+V_SLIDE)
        ld (ix+V_SLIDE),a
.period:
        ; the third voice is silent while a sound effect plays
        ld a,iyl
        cp 2
        jr nz,.out
        ld hl,(sfx_ptr)
        ld a,h
        or l
        ret nz
.out:   ld a,iyl
        add a,a
        push af
        ld c,e
        call psg_write          ; fine period
        pop af
        inc a
        ld c,d
        call psg_write          ; coarse period
        ld a,(instr_flags)
        and 2
        jr z,.tone
        ld a,(instr_noise)
        ld c,a
        ld a,6
        call psg_write
.tone:  ; mixer: clear the voice's tone and noise bits as needed
        ld a,iyl
        ld b,a
        ld c,1
        inc b
        jr .shift
.sh:    sla c
.shift: djnz .sh                ; C: the voice's tone bit
        ld a,(instr_flags)
        and 1
        jr z,.notone
        ld a,c
        cpl
        ld hl,mixer
        and (hl)
        ld (hl),a
.notone:
        ld a,(instr_flags)
        and 2
        jr z,.vol
        ld a,c
        add a,a
        add a,a
        add a,a                 ; noise bit
        cpl
        ld hl,mixer
        and (hl)
        ld (hl),a
.vol:   ld a,(voice_volume)
        ld c,a
        ld a,iyl
        add a,8
        jp psg_write
.silent:
        ld a,iyl
        cp 2
        jr nz,.mute
        ld hl,(sfx_ptr)
        ld a,h
        or l
        ret nz
.mute:  ld a,iyl
        add a,8
        ld c,0
        jp psg_write

; Reads the commands of voice IX up to its next note or rest.
voice_read:
        ld l,(ix+V_PTR)
        ld h,(ix+V_PTR+1)
.next:  ld a,(hl)
        inc hl
        cp MUS_CALL
        jr nz,.ret
        ld e,(hl)
        inc hl
        ld d,(hl)
        inc hl
        ld (ix+V_RET),l
        ld (ix+V_RET+1),h
        ex de,hl
        jr .next
.ret:   cp MUS_RET
        jr nz,.jump
        ld l,(ix+V_RET)
        ld h,(ix+V_RET+1)
        jr .next
.jump:  cp MUS_JUMP
        jr nz,.instr
        ld e,(hl)
        inc hl
        ld d,(hl)
        ex de,hl
        jr .next
.instr: cp 128
        jr c,.note
        sub 128                 ; instrument: 7 bytes each
        ld e,a
        add a,a
        add a,a
        add a,a
        sub e
        ld e,a
        ld d,0
        push hl
        ld hl,instruments
        add hl,de
        ld (ix+V_INSTR),l
        ld (ix+V_INSTR+1),h
        pop hl
        jr .next
.note:  ld (ix+V_NOTE),a
        ld a,(hl)
        inc hl
        ld (ix+V_WAIT),a
        ld (ix+V_PTR),l
        ld (ix+V_PTR+1),h
        ld a,(ix+V_NOTE)
        cp REST
        ret z
        ; start the instrument's envelopes
        ld l,(ix+V_INSTR)
        ld h,(ix+V_INSTR+1)
        inc hl
        inc hl
        inc hl
        ld a,(hl)
        ld (ix+V_ENV),a
        inc hl
        ld a,(hl)
        ld (ix+V_ENV+1),a
        inc hl
        ld a,(hl)
        ld (ix+V_ARP),a
        inc hl
        ld a,(hl)
        ld (ix+V_ARP+1),a
        ld (ix+V_SLIDE),0
        ret

; Plays a frame of the sound effect: period (2 bytes), noise period,
; volume, mixer bits for the voice (1 tone, 2 noise); 255 ends it.
sfx_tick:
        ld hl,(sfx_ptr)
        ld a,h
        or l
        ret z
        ld a,(hl)
        cp 255
        jr nz,.play
        ld hl,0
        ld (sfx_ptr),hl
        ld a,10
        ld c,0
        jp psg_write
.play:  ld c,a
        inc hl
        ld a,4
        call psg_write
        ld c,(hl)
        inc hl
        ld a,5
        call psg_write
        ld c,(hl)
        inc hl
        ld a,6
        call psg_write
        ld c,(hl)
        inc hl
        ld a,10
        call psg_write
        ld a,(hl)
        inc hl
        ld (sfx_ptr),hl
        ld c,a
        ld hl,mixer
        bit 0,c
        jr z,.n
        res 2,(hl)
.n:     bit 1,c
        ret z
        res 5,(hl)
        ret
