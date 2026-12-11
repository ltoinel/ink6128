10 REM Meteor Dodge
20 REM A game: fly your ship down through a meteor shower with the
30 REM cursor keys or joystick. Printing on the last line scrolls
40 REM the screen up, EVERY brings more meteors as time goes by,
50 REM and COPYCHR$ reads the screen to see what the ship hits.
60 REM
70 MODE 1:INK 0,0:INK 1,15:INK 2,20:INK 3,24:BORDER 0
80 SYMBOL 240,&81,&C3,&E7,&FF,&7E,&3C,&18,&18
90 SYMBOL 241,&3C,&7E,&DF,&BF,&FF,&F7,&7E,&3C
100 ENV 1,15,-1,6
110 best=0:RANDOMIZE TIME
120 REM ----- A new game -----
130 CLS:x=20:ox=20:level=1:score=0:crashed=0
140 PEN 2:PRINT "Meteor Dodge: left and right to steer"
150 EVERY 250,1 GOSUB 400
160 WHILE crashed=0
170 j=JOY(0)
180 IF (INKEY(8)=0 OR (j AND 4)) AND x>1 THEN x=x-1
190 IF (INKEY(1)=0 OR (j AND 8)) AND x<40 THEN x=x+1
200 REM A new line of meteors: MID$ puts them in a line of spaces
210 m$=SPACE$(40)
220 FOR m=1 TO level:MID$(m$,INT(RND*40)+1,1)=CHR$(241):NEXT m
230 REM Printing it below the last line scrolls the whole screen up,
240 REM the ship too: rub it out on line 4, see what is now on line 5
250 FRAME
260 PEN 1:LOCATE 1,25:PRINT:PRINT m$;
270 LOCATE ox,4:PRINT " ";
280 LOCATE x,5:IF COPYCHR$(#0)<>" " THEN crashed=1
290 PEN 3:PRINT CHR$(240);:ox=x
300 score=score+level
310 WEND
320 REM ----- Crash -----
330 dummy=REMAIN(1)
340 SOUND 129,0,0,15,1,0,20
350 IF score>best THEN best=score
360 PEN 2:LOCATE 14,11:PRINT "   CRASH!   "
370 LOCATE 9,13:PRINT " Score";score;" Best";best;" "
380 LOCATE 7,15:PRINT " Press SPACE to fly again "
390 WHILE INKEY(47)<>0:WEND:GOTO 130
400 REM Every 5 seconds: one more meteor on each line
410 IF level<6 THEN level=level+1:SOUND 130,100,10,10
420 RETURN
