10 REM Snake
20 REM A game: steer the snake with the cursor keys or joystick to
30 REM eat the apples, and it grows. Do not hit the wall or your
40 REM own tail! A grid array remembers what is on each square and
50 REM two arrays hold the snake's body, from tail to head.
60 REM
70 MODE 1:INK 0,0:INK 1,18:INK 2,6:INK 3,24:BORDER 0
80 DEFINT a-z
90 SYMBOL 240,&18,&10,&7C,&FE,&FE,&FE,&7C,&38
100 SYMBOL 241,&3C,&7E,&FF,&FF,&FF,&FF,&7E,&3C
110 DIM g(40,25),bx(400),by(400)
120 RANDOMIZE TIME:best=0
130 REM ----- A new game -----
140 CLS:ERASE g:DIM g(40,25)
150 PEN 1
160 FOR i=1 TO 40:LOCATE i,2:PRINT CHR$(143);:LOCATE i,24:PRINT CHR$(143);:g(i,2)=1:g(i,24)=1:NEXT i
170 FOR j=3 TO 23:LOCATE 1,j:PRINT CHR$(143);:LOCATE 40,j:PRINT CHR$(143);:g(1,j)=1:g(40,j)=1:NEXT j
180 PEN 3:LOCATE 1,1:PRINT "Score: 0";TAB(30);"Best:";best
190 REM The snake: three squares, the head on the right
200 t=1:h=3:x=20:y=13:dx=1:dy=0:grow=0:score=0
210 FOR i=1 TO 3:bx(i)=17+i:by(i)=13:g(17+i,13)=1:NEXT i
220 PEN 2:LOCATE 18,13:PRINT STRING$(3,241);
230 GOSUB 500
240 alive=1
250 WHILE alive
260 FRAME:FRAME:FRAME:FRAME
270 j=JOY(0)
280 IF (INKEY(8)=0 OR (j AND 4)) AND dx=0 THEN dx=-1:dy=0
290 IF (INKEY(1)=0 OR (j AND 8)) AND dx=0 THEN dx=1:dy=0
300 IF (INKEY(0)=0 OR (j AND 1)) AND dy=0 THEN dx=0:dy=-1
310 IF (INKEY(2)=0 OR (j AND 2)) AND dy=0 THEN dx=0:dy=1
320 x=x+dx:y=y+dy:hit=g(x,y)
330 IF hit=1 THEN alive=0 ELSE GOSUB 400
340 WEND
350 REM ----- Game over -----
360 SOUND 129,0,60,15,0,0,25:IF score>best THEN best=score
370 PEN 3:LOCATE 15,11:PRINT " GAME OVER "
380 LOCATE 10,13:PRINT " SPACE to play again "
390 WHILE INKEY(47)<>0:WEND:GOTO 140
400 REM Move: a new head, and the tail follows unless it grows
410 h=h MOD 400+1:bx(h)=x:by(h)=y:g(x,y)=1
420 PEN 2:LOCATE x,y:PRINT CHR$(241);
430 IF hit=2 THEN score=score+10:grow=grow+3:SOUND 129,60,8,15:GOSUB 500:PEN 3:LOCATE 7,1:PRINT score
440 IF grow>0 THEN grow=grow-1 ELSE g(bx(t),by(t))=0:LOCATE bx(t),by(t):PRINT " ";:t=t MOD 400+1
450 RETURN
500 REM Put an apple on a free square
510 ax=INT(RND*38)+2:ay=INT(RND*21)+3
520 IF g(ax,ay)<>0 THEN 510
530 g(ax,ay)=2:PEN 1:LOCATE ax,ay:PRINT CHR$(240);
540 RETURN
