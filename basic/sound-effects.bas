10 REM Sound Effects
20 REM Five sound effects for your games: ENV shapes the volume of a
30 REM sound, ENT bends its pitch, and the noise generator makes
40 REM bangs. Press 1 to 5 to hear them.
50 REM
60 MODE 1:INK 0,1:INK 1,24:INK 2,20:BORDER 1
70 REM Volume envelopes: steps, change at each step, length of a step
80 ENV 1,15,-1,2
90 ENV 2,15,-1,6
100 ENV 3,5,3,1,15,-1,8
110 REM Tone envelopes: the same, for the period (a lower pitch is
120 REM a longer period); a negative number repeats the envelope
130 ENT 1,30,6,1
140 ENT -2,10,-6,2,10,6,2
150 ENT 3,15,-20,1
160 PEN 2:PRINT "Sound effects":PRINT:PEN 1
170 PRINT "1  Laser"
180 PRINT "2  Explosion"
190 PRINT "3  Siren"
200 PRINT "4  Bell"
210 PRINT "5  Jump"
220 PRINT:PRINT "Press 1 to 5"
230 k$=INKEY$:IF k$<"1" OR k$>"5" THEN 230
240 LOCATE 1,12:PRINT "Playing ";k$
250 ON VAL(k$) GOSUB 300,400,500,600,700
260 GOTO 230
300 REM Laser: a high note falling fast, fading quickly
310 SOUND 129,40,30,15,1,1
320 RETURN
400 REM Explosion: noise only (tone period 0), with a long fade
410 SOUND 129,0,90,15,2,0,20
420 RETURN
500 REM Siren: the repeating tone envelope goes up and down
510 SOUND 129,250,200,12,0,2
520 RETURN
600 REM Bell: grows quickly then rings on, two notes together
610 SOUND 129,142,0,0,3:SOUND 130,95,0,0,3
620 RETURN
700 REM Jump: the pitch rises fast
710 SOUND 129,400,15,13,0,3
720 RETURN
