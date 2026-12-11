10 REM Screen Modes
20 REM The three screen modes of the CPC: MODE 0 has 20 columns and
30 REM 16 pens, MODE 1 has 40 columns and 4 pens, MODE 2 has 80
40 REM columns and 2 pens. Wider text means fewer colours.
50 REM
60 DIM columns(2),inks(2)
70 columns(0)=20:columns(1)=40:columns(2)=80
80 inks(0)=16:inks(1)=4:inks(2)=2
90 FOR m=0 TO 2
100 MODE m
110 PRINT "MODE";m
120 PRINT columns(m);"columns,";inks(m);"pens"
130 PRINT columns(m)*8;"pixels across"
140 PRINT
150 REM A bar in every pen this mode has
160 FOR p=1 TO inks(m)-1
170 PEN p:PRINT STRING$(columns(m)-1,143)
180 NEXT p
190 REM The same line in every mode shows the size of a pixel
200 MOVE 0,20:DRAW 639,140,1
210 PEN 1:LOCATE 1,25:PRINT "Press a key";
220 WHILE INKEY$="":WEND
230 NEXT m
240 MODE 1
250 PRINT "Back in MODE 1, the mode the CPC"
260 PRINT "starts in."
