10 REM Guess the Number
20 REM A game: the CPC picks a number from 1 to 100 and tells you
30 REM higher or lower until you find it. Shows RND, INPUT and a
40 REM WHILE...WEND loop, with a sound for each answer.
50 REM
60 MODE 1:INK 0,1:INK 1,24:INK 2,18:INK 3,6:BORDER 1
70 RANDOMIZE TIME
80 best=0
90 CLS:PEN 2:PRINT "Guess the Number":PEN 1:PRINT
100 secret=INT(RND*100)+1
110 tries=0:guess=0
120 PRINT "I am thinking of a number"
130 PRINT "from 1 to 100."
140 WHILE guess<>secret
150 PRINT:INPUT "Your guess";guess
160 tries=tries+1
170 PEN 3
180 IF guess<secret THEN PRINT "Higher!":SOUND 1,319,15,12
190 IF guess>secret THEN PRINT "Lower!":SOUND 1,638,15,12
200 PEN 1
210 WEND
220 REM Found it: a little fanfare, C E G and a high C
230 RESTORE 340
240 FOR n=1 TO 4:READ period:SOUND 1,period,15,15:NEXT n
250 PEN 2:PRINT:PRINT "Yes! It was";secret;"."
260 PRINT "You found it in";tries;"tries."
270 IF best=0 OR tries<best THEN best=tries:PRINT "That is a new best!"
280 PRINT "Best so far:";best;"tries"
290 PEN 1:PRINT:PRINT "Play again? (Y/N)"
300 a$=UPPER$(INKEY$):IF a$<>"Y" AND a$<>"N" THEN 300
310 IF a$="Y" THEN 90
320 PRINT "Thanks for playing!"
330 END
340 DATA 478,379,319,239
