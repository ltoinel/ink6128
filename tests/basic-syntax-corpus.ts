/**
 * Valid Locomotive BASIC 1.1 listings: the syntax checker must find nothing
 * wrong in them. Together they use every keyword and every function of BASIC
 * 1.1, with the syntax of chapter 8 of the CPC 6128 User Instructions.
 *
 * RUNNABLE ones were typed on the emulated CPC 6128 with its real ROM and ran
 * without a "Syntax error", "Type mismatch" or "Operand missing"
 * (tests/basic-syntax.test.ts runs a few of them again). The others need a
 * disc, a key press or the editor (LOAD, INPUT, AUTO…) and follow the manual.
 */
export const RUNNABLE: readonly string[] = [
  `10 MODE 1:BORDER 1:BORDER 2,3:INK 0,1:INK 1,24,6:PAPER 0:PEN 1:CLS
20 PRINT "Hello";" ";"World":PRINT 1,2;3 4
30 ? "short":PRINT
40 LOCATE 2,3:PRINT TAB(5);"x";SPC(2);"y"
50 PRINT USING "###.##";3.14159;2.5
60 PAPER #1,0:PEN #1,1:CLS #1:LOCATE #1,1,1:PRINT #1,"stream"`,

  `10 FOR i=1 TO 10 STEP 2:PRINT i;:NEXT i
20 FOR j%=10 TO 1 STEP -1:NEXT
30 FOR a=1 TO 2:FOR b=1 TO 2:PRINT a*b;:NEXT b,a
40 n=0:WHILE n<3:n=n+1:WEND:PRINT n`,

  `10 a=5:IF a=5 THEN PRINT "five" ELSE PRINT "other"
20 IF a>3 AND a<10 OR a=0 THEN 40 ELSE 30
30 PRINT "never"
40 IF a<>5 THEN 30
50 IF NOT a=4 GOTO 60
60 IF a XOR 1 THEN PRINT a MOD 3;a\\2;a^2;-a;+a
70 GOSUB 100:END
100 PRINT "sub":RETURN`,

  `10 DIM a(10),b$(5,5),c%[3]
20 a(1)=2:b$(1,2)="x":c%[2]=7:LET d=a(1)+c%[2]
30 ERASE a,b$:DIM a(3)
40 x$="ABCDEF":MID$(x$,2,2)="zz":MID$(x$,5)="Q":PRINT x$
50 DEFINT i-k,n:DEFREAL r:i=3.7:PRINT i
60 DEF FNdbl(x)=x*2:DEF FNj$(s$,n)=LEFT$(s$,n):PRINT FNdbl(3);FN dbl(4);FNj$("abc",2)`,

  `10 RESTORE 50:READ a,b$,c:PRINT a;b$;c
20 RESTORE:READ a
30 DATA 1,two,3,"four, five"
40 ' a comment
50 DATA 7,"seven":REM DATA keeps "quotes", colons are separators
60 DATA 8 : PRINT "after data"`,

  `10 PRINT ABS(-1);ASC("A");ATN(1);CHR$(65);CINT(1.5);COS(0);CREAL(2)
20 PRINT EXP(1);FIX(-1.5);FRE(0);FRE("");INKEY(47);INP(&F4FF);INT(2.5);JOY(0)
30 PRINT LEN("abc");LOG(2);LOG10(100);LOWER$("A");PEEK(&C000);REMAIN(0);SGN(-3)
40 PRINT SIN(0);SPACE$(2);SQ(1);SQR(4);STR$(5);TAN(0);UNT(&FFFF);UPPER$("a");VAL("12")
50 PRINT EOF;ERR;HIMEM;INKEY$;PI;RND;RND(1);TIME;XPOS;YPOS;DERR;ERL
60 PRINT BIN$(5);BIN$(5,8);DEC$(3.14,"##.#");HEX$(255);HEX$(255,4)
70 PRINT INSTR("abc","b");INSTR(2,"abcb","b");LEFT$("abc",2);RIGHT$("abc",2);MID$("abcd",2);MID$("abcd",2,1)
80 PRINT MAX(1);MAX(1,2,3);MIN(4,5);POS(#0);VPOS(#0);ROUND(1.25);ROUND(1.25,1)
90 PRINT STRING$(3,"*");STRING$(3,42);TEST(0,0);TESTR(1,1);COPYCHR$(#0)`,

  `10 PRINT &FF;&HFF;&X1010;1E3;.5;2.5E-2;1.5e+2
20 a$="unclosed string at the end of a line accepted
30 a=0:a$="":x=@a:y=@a$
40 PRINT 1=1;1<>2;1<2;1>2;1<=2;1=<2;1>=2;1=>2;"a"<"b"
50 PRINT (1+2)*(3-(4/2))
60 a.b=1:a1=2:long.name.var=3:PRINT a.b+a1+long.name.var
70 i%=1:r!=1.5:s$="s":PRINT i%;r!;s$
80 total=5:format=1:toe=2:print total+format+toe`,

  `10 MOVE 10,10:DRAW 100,100:DRAW 120,100,1:DRAW 140,100,1,0:DRAWR 10,0
20 MOVER 5,5:MOVER 5,5,2:PLOT 1,1:PLOT 2,2,3:PLOTR 1,1:PLOTR 1,1,1,0
30 ORIGIN 0,0:ORIGIN 0,0,0,639,399,0:CLG:CLG 2
40 GRAPHICS PEN 1:GRAPHICS PEN 1,1:GRAPHICS PAPER 0:MASK 255:MASK ,1:MASK 85,0
50 FILL 3:FRAME:TAG:PRINT "x";:TAGOFF:TAG #0:TAGOFF #0
60 WINDOW 1,40,1,25:WINDOW #1,1,10,1,10:WINDOW SWAP 0,1:WINDOW SWAP 0`,

  `10 SOUND 1,478:SOUND 1,478,50:SOUND 2,239,50,12,0,0,0
20 ENV 1,10,1,5:ENV 2,=11,100:ENT 1,10,2,3:ENT -2,=500,10
30 RELEASE 7:PRINT SQ(1)
40 SPEED INK 10,10:SPEED KEY 30,3:SPEED WRITE 1
50 KEY 128,"RUN"+CHR$(13):KEY DEF 66,1,32:KEY DEF 66,1,32,33,34
60 SYMBOL AFTER 240:SYMBOL 240,1,2,3,4,5,6,7,8:SYMBOL 241,255`,

  `10 ON ERROR GOTO 100
20 ERROR 5
30 END
100 PRINT ERR;ERL:RESUME NEXT`,

  `10 ON BREAK GOSUB 100:ON BREAK CONT:ON BREAK STOP
20 x=2:ON x GOSUB 100,100:ON x GOTO 30,40
30 PRINT "30"
40 ON SQ(1) GOSUB 100
50 AFTER 50 GOSUB 100:AFTER 50,1 GOSUB 100:EVERY 25 GOSUB 100:EVERY 25,2 GOSUB 100
60 DI:EI:PRINT REMAIN(1);REMAIN(2):END
100 RETURN`,

  `10 MEMORY HIMEM-1:POKE &4000,1:OUT &BC00,12:WAIT &F5FE,1
20 a=0:CALL &BD19:CALL &BD19+0,1,@a
30 WIDTH 80:ZONE 13:CURSOR 1:CURSOR 1,1:CURSOR ,1
40 RANDOMIZE 7:DEG:RAD:TRON:TROFF:CLEAR INPUT
50 x=1:PRINT "end";:CLEAR`,

  `10 WRITE 1,"two";3
20 WRITE #0,"x"
30 WRITE
40 ON ERROR GOTO 0
50 STOP`,
];

/** Valid listings whose commands need a disc, the keyboard or the editor. */
export const STATIC: readonly string[] = [
  `10 OPENOUT "data.txt":PRINT #9,"line":WRITE #9,1,"a":CLOSEOUT
20 OPENIN "data.txt":INPUT #9,a$:LINE INPUT #9,b$:CLOSEIN
30 WHILE NOT EOF:LINE INPUT #9,c$:WEND
40 INPUT "Name";n$:INPUT "Age",age:INPUT a,b:INPUT;x$:LINE INPUT "Line: ";l$
50 SAVE "prog":SAVE "prog",A:SAVE "prog",P:SAVE "screen",B,&C000,&4000:SAVE "code",B,&4000,&100,&4000
60 LOAD "prog":LOAD "screen",&C000:MERGE "more":CHAIN "next":CHAIN "next",100:CHAIN MERGE "more",10,DELETE 100-200
70 RUN "game":RUN:CAT:|DISC:|TAPE:|ERA,"old.bas":|REN,"new.bas","old.bas":|A`,

  `10 LIST:LIST 10:LIST 10-20:LIST -20:LIST 10-:LIST ,#1
20 DELETE 30:DELETE 30-40:DELETE -30
30 RENUM:RENUM 100:RENUM 100,10,5
40 AUTO:AUTO 100:AUTO 100,5
50 EDIT 10:CONT:NEW:WAIT &F5FE,1,0`,

  `10 IF a THEN 20 ELSE 30
20 IF a$="y" OR a$="Y" THEN |DISC ELSE RUN 30
30 ELSE this line is skipped like a comment
40 GOTO 10: GOSUB 10: RESTORE 30`,

  `10 DEFSTR s:s="text":t=1:PRINT s+"!"
20 a$=s:PRINT a$:RANDOMIZE`,
];

/** All of them: together they use every keyword and function (tests/basic-syntax.test.ts checks it). */
export const ALL_LISTINGS: readonly string[] = [...RUNNABLE, ...STATIC];
