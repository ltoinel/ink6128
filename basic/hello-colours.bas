10 REM Hello Colours
20 REM Text in colour: INK gives each pen a colour, PEN and PAPER
30 REM pick them for the text, BORDER colours the edge and LOCATE
40 REM places the text cursor.
50 REM
60 MODE 1
70 BORDER 1
80 INK 0,1:INK 1,24:INK 2,20:INK 3,6
90 PAPER 0:CLS
100 PEN 1:PRINT "Hello from the Amstrad CPC 6128!"
110 PRINT
120 REM Mode 1 has four pens, numbered 0 to 3
130 FOR p=1 TO 3
140 PEN p:PRINT "This is pen";p
150 NEXT p
160 PRINT
170 REM PAPER sets the colour behind each letter
180 PEN 0:PAPER 2:PRINT " Pen 0 on paper 2 "
190 PAPER 0
200 REM LOCATE moves the text cursor: column, then row
210 PEN 3:LOCATE 12,14:PRINT "Column 12, row 14"
220 PEN 2:LOCATE 1,25:PRINT "Press a key to change the inks";
230 WHILE INKEY$="":WEND
240 REM INK changes a pen's colour on the whole screen at once
250 INK 0,13:INK 1,0:INK 2,3:INK 3,26:BORDER 13
260 PEN 1:LOCATE 1,20:PRINT "Same text, new inks."
270 LOCATE 1,25:PRINT SPACE$(30);
280 LOCATE 1,22
