10 REM Colour Palette
20 REM The 27 colours of the CPC, nine at a time: INK gives a pen
30 REM one colour, or two to flash between, and SPEED INK sets how
40 REM fast they flash. (Colour 0 is black, like the paper.)
50 REM
60 MODE 0:BORDER 0:INK 0,0:INK 15,26
70 FOR first=0 TO 18 STEP 9
80 CLS:PEN 15:PRINT "Colours";first;"to";first+8
90 FOR p=1 TO 9
100 c=first+p-1
110 INK p,c
120 LOCATE 1,p*2+1:PEN 15:PRINT USING "##";c;
130 PEN p:PRINT " ";STRING$(14,143)
140 NEXT p
150 LOCATE 1,24:PEN 15:PRINT "Press a key";
160 WHILE INKEY$="":WEND
170 NEXT first
180 REM Two colours for one pen: it flashes between them
190 CLS:PEN 15:PRINT "Flashing inks"
200 INK 1,6,24:INK 2,2,20:INK 3,18,9
210 PEN 1:LOCATE 2,7:PRINT "Red and yellow"
220 PEN 2:LOCATE 2,10:PRINT "Blue and cyan"
230 PEN 3:LOCATE 2,13:PRINT "Two greens"
240 REM SPEED INK: fiftieths of a second for each colour
250 FOR s=50 TO 5 STEP -5
260 SPEED INK s,s
270 LOCATE 2,18:PEN 15:PRINT "SPEED INK";s;" "
280 FOR w=1 TO 50:FRAME:NEXT w
290 NEXT s
300 SPEED INK 10,10
