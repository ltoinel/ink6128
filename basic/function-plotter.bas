10 REM Function Plotter
20 REM ORIGIN puts the point (0,0) in the middle of the screen, DEF
30 REM FN defines three curves, and a subroutine traces each one,
40 REM picked with ON...GOSUB.
50 REM
60 MODE 0:INK 0,0:INK 1,13:INK 2,24:INK 3,20:INK 4,6:BORDER 0
70 RAD
80 DEF FNa(x)=150*SIN(x/40)
90 DEF FNb(x)=x*x/600-120
100 DEF FNc(x)=180*EXP(-ABS(x)/100)*COS(x/16)
110 ORIGIN 320,200
120 REM The axes, with a mark every 40 units
130 MOVE -320,0:DRAW 319,0,1:MOVE 0,-200:DRAW 0,199,1
140 FOR t=-320 TO 320 STEP 40:MOVE t,-4:DRAW t,4,1:NEXT t
150 FOR t=-200 TO 200 STEP 40:MOVE -6,t:DRAW 6,t,1:NEXT t
160 REM Labels: the text screen does not move with ORIGIN
170 PEN 2:LOCATE 1,1:PRINT "150*SIN(x/40)"
180 PEN 3:LOCATE 1,2:PRINT "x*x/600-120"
190 PEN 4:LOCATE 1,3:PRINT "a fading wave"
200 FOR f=1 TO 3
210 p=f+1:GOSUB 300
220 NEXT f
230 END
300 REM Trace curve number f in pen p, one point every 8 units
310 FOR x=-320 TO 320 STEP 8
320 ON f GOSUB 400,410,420
330 IF x=-320 THEN MOVE x,y ELSE DRAW x,y,p
340 NEXT x
350 RETURN
400 y=FNa(x):RETURN
410 y=FNb(x):RETURN
420 y=FNc(x):RETURN
