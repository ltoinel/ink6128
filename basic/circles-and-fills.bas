10 REM Circles and Fills
20 REM Locomotive BASIC has no CIRCLE command: a subroutine draws
30 REM one from a table of SIN and COS kept in two arrays, two DEF
40 REM FN give its points, FILL paints inside the lines and TEST
50 REM reads a pixel back.
60 REM
70 MODE 1:INK 0,1:INK 1,26:INK 2,6:INK 3,18:BORDER 1
80 DEG
90 REM SIN and COS are slow: work them out once, every 20 degrees
100 DIM c(18),s(18)
110 FOR i=0 TO 18:c(i)=COS(i*20):s(i)=SIN(i*20):NEXT i
120 REM Point number i of the circle of centre x,y and radius r
130 DEF FNcx(i)=x+r*c(i)
140 DEF FNcy(i)=y+r*s(i)
150 REM A ring of twelve circles, then one in the middle
160 r=50:p=1
170 FOR k=1 TO 12
180 x=320+110*COS(k*30):y=200+110*SIN(k*30)
190 GOSUB 500
200 NEXT k
210 x=320:y=200:r=40:GOSUB 500
220 REM FILL paints from the graphics cursor and stops at lines in
230 REM the graphics pen (here pen 1, set by the last DRAW)
240 MOVE 320,200:FILL 2
250 FOR k=1 TO 12
260 MOVE 320+120*COS(k*30),200+120*SIN(k*30)
270 FILL 2+(k MOD 2)
280 NEXT k
290 PEN 1:LOCATE 1,1:PRINT "Circles made with SIN and COS"
300 LOCATE 1,23:PRINT "TEST(320,200) gives pen";TEST(320,200)
310 END
500 REM Draw a circle of centre x,y and radius r in pen p
510 MOVE FNcx(0),FNcy(0)
520 FOR i=1 TO 18:DRAW FNcx(i),FNcy(i),p:NEXT i
530 RETURN
