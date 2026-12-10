10 REM String Fun
20 REM Takes words apart with LEN, LEFT$, RIGHT$, MID$ and INSTR,
30 REM changes them with UPPER$, LOWER$, ASC and CHR$, then codes a
40 REM word you type and checks whether it reads the same backwards.
50 REM
60 MODE 1:INK 0,0:INK 1,18:INK 2,26:INK 3,15:BORDER 0
70 w$="Amstrad"
80 PEN 2:PRINT "The word: ";:PEN 1:PRINT w$:PRINT
90 PRINT "Letters:";LEN(w$)
100 PRINT "First three: ";LEFT$(w$,3)
110 PRINT "Last three: ";RIGHT$(w$,3)
120 PRINT "Two from the third: ";MID$(w$,3,2)
130 PRINT "In capitals: ";UPPER$(w$)
140 PRINT "In small letters: ";LOWER$(w$)
150 PRINT "tr starts at letter";INSTR(w$,"tr")
160 PRINT "Code of A:";ASC(w$);"and CHR$(66) is ";CHR$(66)
170 PRINT "Ten stars: ";STRING$(10,"*")
180 REM Numbers and strings: STR$, VAL, HEX$ and BIN$
190 PRINT "VAL(";CHR$(34);"3.5";CHR$(34);")+1 is";VAL("3.5")+1
200 PRINT "6128 in hex: ";HEX$(6128)
210 PRINT "6128 in binary: ";BIN$(6128)
220 REM Your own word, in Caesar's code: each letter moves on 3
230 PRINT:PEN 3:INPUT "Type a word";t$
240 IF t$="" THEN t$="Level"
250 c$=""
260 FOR i=1 TO LEN(t$)
270 k=ASC(UPPER$(MID$(t$,i,1)))
280 IF k>=65 AND k<=90 THEN k=(k-65+3) MOD 26+65
290 c$=c$+CHR$(k)
300 NEXT i
310 PEN 1:PRINT "In Caesar's code: ";c$
320 REM Backwards: one letter at a time, from the last
330 r$=""
340 FOR i=LEN(t$) TO 1 STEP -1:r$=r$+MID$(t$,i,1):NEXT i
350 PRINT "Backwards: ";r$
360 IF UPPER$(r$)=UPPER$(t$) THEN PRINT "It is a palindrome!" ELSE PRINT "Not a palindrome."
