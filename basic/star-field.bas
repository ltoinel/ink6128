10 REM Star Field
20 REM Flies through space. Each star has a place x,y and a depth
30 REM z, kept in arrays made with DIM; dividing by z gives its
40 REM point on the screen, so near stars move faster. ESC twice
50 REM stops it.
60 REM
70 MODE 1:INK 0,0:INK 1,13:INK 2,23:INK 3,26:BORDER 0
80 n=20
90 DIM sx(n),sy(n),sz(n),ox(n),oy(n)
100 RANDOMIZE TIME
110 FOR i=1 TO n:GOSUB 300:sz(i)=RND*90+10:NEXT i
120 PEN 2:LOCATE 1,25:PRINT "Star field";
130 ORIGIN 320,200
140 WHILE -1
150 FRAME
160 FOR i=1 TO n
170 REM Rub the star out where it was
180 PLOT ox(i),oy(i),0
190 sz(i)=sz(i)-3
200 IF sz(i)<3 THEN GOSUB 300
210 px=sx(i)*100/sz(i):py=sy(i)*100/sz(i)
220 IF ABS(px)>319 OR ABS(py)>199 THEN GOSUB 300:GOTO 210
230 REM Near stars are brighter: pen 3, far ones pen 1
240 PLOT px,py,3-INT(sz(i)/34)
250 ox(i)=px:oy(i)=py
260 NEXT i
270 WEND
300 REM A new star, far away, somewhere ahead
310 sx(i)=RND*400-200:sy(i)=RND*300-150:sz(i)=100
320 RETURN
