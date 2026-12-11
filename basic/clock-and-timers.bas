10 REM Clock and Timers
20 REM EVERY calls a subroutine again and again while the program
30 REM goes on, AFTER calls one once, and REMAIN stops a timer.
40 REM There are four timers, 0 to 3; times are in 1/50 s, and
50 REM TIME counts in 1/300 s. ESC twice stops it.
60 REM
70 MODE 1:INK 0,1:INK 1,24:INK 2,20:INK 3,6:BORDER 1
80 PEN 2:PRINT "Timers":PEN 1:PRINT
90 PRINT "Timer 0: every second (EVERY 50)"
100 PRINT "Timer 1: once, at 5 s (AFTER 250,1)"
110 PRINT "Timer 2: the wheel (EVERY 5,2)"
120 PRINT:PRINT "SPACE stops the wheel (REMAIN)"
130 seconds=0:loops=0:spoke=0:wheel=1
140 begin=TIME
150 EVERY 50,0 GOSUB 300
160 AFTER 250,1 GOSUB 400
170 EVERY 5,2 GOSUB 500
180 REM Meanwhile the main program just counts
190 WHILE -1
200 loops=loops+1
210 IF wheel AND INKEY(47)=0 THEN GOSUB 600
220 WEND
300 REM Timer 0, every second: show the clock
310 seconds=seconds+1
320 LOCATE 1,10:PRINT USING "Seconds:#####";seconds
330 LOCATE 1,11:PRINT USING "Main loop turns:######";loops
340 LOCATE 1,12:PRINT USING "TIME says:####.## s";(TIME-begin)/300
350 RETURN
400 REM Timer 1, once: ring a bell
410 SOUND 1,142,40,15
420 PEN 3:LOCATE 1,15:PRINT "Ding! Five seconds have passed.":PEN 1
430 RETURN
500 REM Timer 2: turn the wheel a little
510 spoke=spoke MOD 4+1
520 LOCATE 30,10:PRINT MID$("|/-\",spoke,1)
530 RETURN
600 REM REMAIN stops timer 2 and gives the time it had left
610 wheel=0:ticksleft=REMAIN(2)
620 LOCATE 1,17:PRINT "Wheel stopped, with";ticksleft;"/50 s to go"
630 RETURN
