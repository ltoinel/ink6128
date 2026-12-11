10 REM Line Art
20 REM Draws on the 640 x 400 graphics screen with MOVE and DRAW
30 REM (to a point) and DRAWR (from where the last line ended).
40 REM
50 MODE 1:INK 0,0:INK 1,20:INK 2,6:INK 3,24:BORDER 0
60 REM 1. String art: straight lines that make a curve
70 FOR i=0 TO 300 STEP 12
80 MOVE 20,320-i:DRAW 20+i,20,1
90 NEXT i
100 REM 2. A square spiral: each DRAWR turns a quarter and
110 REM grows a little
120 MOVE 500,120:d=8
130 FOR i=1 TO 22
140 IF i MOD 4=1 THEN DRAWR d,0,2
150 IF i MOD 4=2 THEN DRAWR 0,d,2
160 IF i MOD 4=3 THEN DRAWR -d,0,2
170 IF i MOD 4=0 THEN DRAWR 0,-d,2
180 d=d+8
190 NEXT i
200 REM 3. A star: five lines, turning 144 degrees each time
210 DEG
220 MOVE 330,290
230 FOR i=0 TO 4
240 DRAWR 140*COS(i*144),140*SIN(i*144),3
250 NEXT i
260 REM 4. A fan of lines from one corner
270 FOR a=0 TO 90 STEP 6
280 MOVE 639,399:DRAWR -150*COS(a),-150*SIN(a),1
290 NEXT a
300 PEN 3:LOCATE 1,25:PRINT "MOVE, DRAW and DRAWR";
310 LOCATE 1,1
