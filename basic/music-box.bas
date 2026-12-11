10 REM Music Box
20 REM Plays a tune written as DATA: READ takes each note in turn,
30 REM a DEF FN turns its name into the period the sound chip
40 REM needs, ENV makes it fade like a music box, and RESTORE goes
50 REM back to the start to play it again.
60 REM
70 MODE 1:INK 0,0:INK 1,24:INK 2,20:BORDER 0
80 names$="C C#D D#E F F#G G#A A#B "
90 REM The AY chip divides 125 kHz by the period; A4 is 440 Hz
100 DEF FNperiod(s)=ROUND(125000/(440*2^((s-57)/12)))
110 REM Envelope 1: start loud, then fade by 1 every 3/100 s
120 ENV 1,15,-1,3
130 PEN 2:PRINT "Music box":PRINT
140 FOR tune=1 TO 2
150 PEN 1:PRINT "Time";tune;": ";
160 RESTORE 400
170 READ n$
180 WHILE n$<>"end"
190 READ beats
200 IF n$="r" THEN SOUND 1,0,beats*20,0 ELSE GOSUB 300
210 READ n$
220 WEND
230 PRINT:PRINT
240 NEXT tune
250 REM A last chord: three channels that wait for each other
260 SOUND 1+16+32,239,100,15,1
270 SOUND 2+8+32,190,100,15,1
280 SOUND 4+8+16,159,100,15,1
290 END
300 REM Queue one note: a name and an octave, like E4 or C#5
310 k$=LEFT$(n$,LEN(n$)-1):octave=VAL(RIGHT$(n$,1))
320 IF LEN(k$)=1 THEN k$=k$+" "
330 s=octave*12+(INSTR(names$,k$)-1)/2
340 SOUND 1,FNperiod(s),beats*20,15,1
350 PRINT n$;" ";
360 RETURN
400 DATA E4,1,G4,1,C5,2,B4,1,G4,1,A4,2,r,1
410 DATA A4,1,C5,1,F5,2,E5,1,C5,1,D5,2,r,1
420 DATA E5,1,D5,1,C5,1,A4,1,G4,1,E4,1,F4,1,D4,1
430 DATA C4,3,end
