10 REM Times Tables
20 REM Asks for a number with INPUT, prints its table with
30 REM FOR...NEXT, lines up the columns with PRINT USING, then
40 REM does some more arithmetic with it.
50 REM
60 MODE 1:INK 0,1:INK 1,24:INK 2,20:BORDER 1
70 PEN 2:PRINT "Times tables":PEN 1:PRINT
80 INPUT "Which table (1 to 12)";n
90 IF n<1 OR n>12 OR n<>INT(n) THEN PRINT "A whole number from 1 to 12, please.":GOTO 80
100 PRINT
110 FOR i=1 TO 12
120 PRINT USING "## x ## = ###";i;n;i*n
130 NEXT i
140 PRINT
150 REM ^ raises to a power, SQR is the square root, ROUND rounds
160 PEN 2
170 PRINT n;"squared is";n^2
180 PRINT "Its square root is about";ROUND(SQR(n),3)
190 REM \ divides whole numbers, MOD gives what is left over
200 PRINT "100 \";n;"=";100\n;"and";100 MOD n;"left over"
210 PEN 1:PRINT:PRINT "Another table? (Y/N)"
220 a$=UPPER$(INKEY$):IF a$<>"Y" AND a$<>"N" THEN 220
230 IF a$="Y" THEN CLS:GOTO 70
240 PRINT "Goodbye!"
