10 REM Bouncing Ball
20 REM A ball falls, bounces and slows down. SYMBOL draws the ball,
30 REM TAG prints it at any graphics point, FRAME waits for the
40 REM screen to be drawn so it moves smoothly, and SOUND plays a
50 REM bump at each bounce. ESC twice stops it.
60 REM
70 MODE 1:INK 0,1:INK 1,26:INK 2,24:INK 3,6:BORDER 1
80 SYMBOL 240,&3C,&7E,&DF,&BF,&FF,&FF,&7E,&3C
90 REM The floor and the walls
100 MOVE 0,30:DRAW 639,30,1:MOVE 0,30:DRAW 0,399:MOVE 639,30:DRAW 639,399
110 PEN 2:LOCATE 2,1:PRINT "Bounces:"
120 x=20:y=380:dx=6:dy=0:g=1:bounces=0
130 TAG
140 WHILE -1
150 ox=x:oy=y
160 dy=dy-g:x=x+dx:y=y+dy
170 REM The ball is 16 units across: it stays inside the walls
180 IF x<4 OR x>620 THEN dx=-dx:x=ox:SOUND 129,200,3,10
190 IF y<47 THEN y=47:dy=-dy*0.85:bounces=bounces+1:GOSUB 300
200 REM Wait for the frame, rub the old ball out, draw the new one
210 FRAME
220 MOVE ox,oy:PRINT " ";
230 MOVE x,y,3:PRINT CHR$(240);
240 IF ABS(dy)<2 AND y<50 THEN dy=22:dx=SGN(dx)*(2+RND*6)
250 WEND
300 REM A bounce: a bump that is louder when the ball falls faster
310 SOUND 129,1000,5,MIN(15,ABS(dy)),0,0,6
320 TAGOFF:LOCATE 11,1:PEN 2:PRINT bounces:TAG
330 RETURN
