10 REM Keys and Joystick
20 REM Moves a face with the cursor keys or joystick 0. INKEY(n)
30 REM tells whether key number n is held down (0 when it is), and
40 REM JOY(0) gives the joystick as bits: 1 up, 2 down, 4 left,
50 REM 8 right, 16 and 32 the fire buttons. ESC twice stops it.
60 REM
70 MODE 1:INK 0,0:INK 1,26:INK 2,18:INK 3,6:BORDER 0
80 x=20:y=14:c=2
90 PEN 1:PRINT "Cursor keys or joystick: move"
100 PRINT "SPACE or FIRE: change colour"
110 MOVE 0,335:DRAW 639,335,1
120 WHILE -1
130 j=JOY(0)
140 dx=0:dy=0
150 IF INKEY(8)=0 OR (j AND 4) THEN dx=-1
160 IF INKEY(1)=0 OR (j AND 8) THEN dx=1
170 IF INKEY(0)=0 OR (j AND 1) THEN dy=-1
180 IF INKEY(2)=0 OR (j AND 2) THEN dy=1
190 IF INKEY(47)=0 OR (j AND 48) THEN GOSUB 300
200 REM Keep the face inside the screen, below the title
210 nx=MAX(1,MIN(40,x+dx)):ny=MAX(4,MIN(24,y+dy))
220 IF nx<>x OR ny<>y THEN LOCATE x,y:PRINT " ";
230 x=nx:y=ny
240 LOCATE x,y:PEN c:PRINT CHR$(224);
250 PEN 1:LOCATE 1,25:PRINT "JOY(0) =";j;"bits ";BIN$(j,6);"  ";
260 FRAME:FRAME:FRAME
270 WEND
300 REM Fire: next colour, a beep, then wait until it is let go
310 c=c MOD 3+1:SOUND 129,100,5,12
320 WHILE INKEY(47)=0 OR (JOY(0) AND 48):WEND
330 RETURN
