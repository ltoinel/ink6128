10 REM Bar Chart
20 REM READs a table from DATA, finds the largest value, then
30 REM RESTOREs the DATA to read it again and draws one bar for
40 REM each row with a subroutine (GOSUB). TAG writes the labels.
50 REM
60 MODE 1:INK 0,26:INK 1,0:INK 2,2:INK 3,6:BORDER 26
70 REM First pass: count the rows and find the largest value
80 count=0:biggest=0
90 READ day$
100 WHILE day$<>"*"
110 READ v:count=count+1:biggest=MAX(biggest,v)
120 READ day$
130 WEND
140 PEN 1:LOCATE 4,1:PRINT "Visitors to the museum this week"
150 REM The axes: the largest bar will be 280 units high
160 MOVE 40,340:DRAW 40,40,1:DRAW 630,40
170 REM Second pass: RESTORE goes back to the first DATA line
180 RESTORE
190 wide=580/count
200 FOR i=1 TO count
210 READ day$,v
220 h=v/biggest*280:x=46+(i-1)*wide
230 p=2:IF v=biggest THEN p=3
240 GOSUB 400
250 NEXT i
260 LOCATE 1,25:PRINT "Saturday was the busiest day.";
270 END
400 REM One bar at x, h units high, in pen p, with its labels
410 FOR k=0 TO wide-16 STEP 2
420 MOVE x+k,42:DRAWR 0,h,p
430 NEXT k
440 TAG
450 MOVE x+8,34,1:PRINT day$;
460 MOVE x+8,h+64:PRINT MID$(STR$(v),2);
470 TAGOFF
480 RETURN
500 DATA Mon,42,Tue,55,Wed,38,Thu,61
510 DATA Fri,90,Sat,120,Sun,104
520 DATA *
