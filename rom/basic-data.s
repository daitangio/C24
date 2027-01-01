; Constants, macros, memory and tables of BASIC. Included by basic.s, with the same origin.

; --- Memory -----------------------------------------------------------------
; The program is in bank $02, everything else in bank $03. The data bank is always
; $03; the text is read with 24-bit pointers.
BPRG    = ^M_PROGRAM
BVAR    = ^M_VARIABLES
BWRK    = ^M_WORK               ; work bank for garbage collection and RENUMBER

BUF     = $0200                 ; current line, in the program bank
BUFL    = BPRG * $10000 + BUF
BUFPAG  = >BUF
BUFLEN  = 240
TXTTAB  = .loword(M_PROGRAM)    ; start of the program, preceded by a zero
TXTMAX  = .loword(M_PROGRAM_END)

CACHE   = $0700                 ; jump targets: 64 entries of 4 bytes
RTOP   = $0BFE                  ; stack of FOR, GOSUB and DO, growing down
RBOTTOM  = $0800
VARTAB  = .loword(M_VARIABLES)  ; start of the variables
MEMSIZ  = .loword(M_STRINGS_END)   ; end of the strings, excluded

VPAG    = $0100                 ; page of the VAR segment
BASE    = BPRG * $10000         ; to index the text

STACK    = $1FFF                ; CPU stack, in bank 0
STACKMIN = $1200

; --- Keywords with a specific place -----------------------------------------
STRSIZ  = 3
NUMTMP  = 3
CLMWID  = 10
PI      = 255
FORSIZ  = 18                    ; stack entries of FOR, GOSUB and DO
GOSSIZ  = 5
NAME_MAX = 187                  ; what fits in a tape header

ENDTK   = $80
FORTK   = $81
DATATK  = $83
GOTOTK  = $89
RUNTK   = $8A
IFTK    = $8B
GOSUTK  = $8D
REMTK   = $8F
PRINTK  = $99
SCRATK  = $A2
TABTK   = $A3
TOTK    = $A4
FNTK    = $A5
SPCTK   = $A6
THENTK  = $A7
NOTTK   = $A8
STEPTK  = $A9
PLUSTK  = $AA
MINUTK  = $AB
GREATK  = $B1
EQULTK  = $B2
LESSTK  = $B3
ONEFUN  = $B4
LASNUM  = $C7
GOTK    = $CB
; New keywords, with the tokens of BASIC 3.5 and 7.0
HEXTK   = $D2
ELSETK  = $D5
DOTK    = $EB
LOOPTK  = $EC
EXITTK  = $ED
RENUTK  = $F8
UNTITK  = $FC
WHILTK  = $FD
DUETK   = $FE                   ; prefix: a second byte follows
BEGITK  = $18
BENDTK  = $19

; --- Errors, with the numbers of V2 and 7.0 ---------------------------------
ERRNF   = 10
ERRSN   = 11
ERRRG   = 12
ERROD   = 13
ERRFC   = 14
ERROV   = 15
ERROM   = 16
ERRUS   = 17
ERRBS   = 18
ERRDD   = 19
ERRDV0  = 20
ERRID   = 21
ERRTM   = 22
ERRLS   = 23
ERRBD   = 24                    ; wrong data in a file
ERRST   = 25
ERRCN   = 26
ERRUF   = 27
ERRVER  = 28
ERRLO   = 29
ERRLD   = 31                    ; LOOP without DO
ERRNL   = 32                    ; DO without LOOP
ERRNB   = 33                    ; BEGIN without BEND
ERRLN   = 34                    ; line number too large

; --- Macros of the Microsoft source -----------------------------------------
        .macpack longbranch
.macro ldwd wd
        lda     wd
        ldy     wd+1
.endmacro
.macro ldwdi wd
        lda     #<(wd)
        ldy     #>(wd)
.endmacro
.macro ldwx wd
        lda     wd
        ldx     wd+1
.endmacro
.macro ldxy wd
        ldx     wd
        ldy     wd+1
.endmacro
.macro ldxyi wd
        ldx     #<(wd)
        ldy     #>(wd)
.endmacro
.macro stwd wd
        sta     wd
        sty     wd+1
.endmacro
.macro stwx wd
        sta     wd
        stx     wd+1
.endmacro
.macro stxy wd
        stx     wd
        sty     wd+1
.endmacro
.macro clr wd
        lda     #0
        sta     wd
.endmacro
.macro com wd
        lda     wd
        eor     #255
        sta     wd
.endmacro
.macro pulwd wd
        pla
        sta     wd
        pla
        sta     wd+1
.endmacro
.macro pshwd wd
        lda     wd+1
        pha
        lda     wd
        pha
.endmacro
.macro synchk q
        lda     #q
        jsr     SYNCHR
.endmacro

; --- C24 macros -------------------------------------------------------------
.macro wide                     ; 16-bit registers
        rep     #$30
        .a16
        .i16
.endmacro
.macro narrow                   ; 8-bit registers, as in the rest of BASIC
        sep     #$30
        .a8
        .i8
.endmacro
.macro write text               ; text in ROM, ended by a zero
        wide
        lda     #.loword(text)
        ldx     #^text
        jsl     K_STROUT
        narrow
.endmacro
.macro throw number
        ldx     #number
        jmp     ERROR
.endmacro
; Keyword in a list: the last letter has bit 7 set.
.macro dci text
        .repeat .strlen(text) - 1, i
        .byte   .strat(text, i)
        .endrepeat
        .byte   .strat(text, .strlen(text) - 1) | $80
.endmacro

; --- Zero page --------------------------------------------------------------
        .segment "ZERO" : zeropage
CHARAC: .res 1                  ; closing character
INTEGR  = CHARAC
ENDCHR: .res 1                  ; the other closing character
COUNT:  .res 1
DIMFLG: .res 1                  ; nonzero inside DIM
VALTYP: .res 1                  ; 0 number, 255 string
INTFLG: .res 1                  ; 128 if integer
DORES:  .res 1                  ; inside DATA, or inside quotes in LIST
GARBFL  = DORES
SUBFLG: .res 1                  ; forbids subscripted variables
INPFLG: .res 1                  ; 0 INPUT, 64 GET, other READ
TANSGN: .res 1
DOMASK  = TANSGN
LINNUM: .res 2
POKER:  .res 3                  ; 24-bit address of PEEK, POKE, WAIT and SYS
TEMPPT: .res 1                  ; first free temporary descriptor
LASTPT: .res 2
INDEX1: .res 2
INDEX   = INDEX1
INDEX2: .res 2
RESHO:  .res 1
RESMOH: .res 1
RESMO:  .res 1
RESLO:  .res 1
        .res 1                  ; carry of the division
ADDEND  = RESMO
TXTEND: .res 2                  ; end of the program
ARYTAB: .res 2                  ; start of the arrays
STREND: .res 2                  ; end of the arrays
FRETOP: .res 2                  ; start of the strings
FRESPC: .res 2
CURLIN: .res 2                  ; current line; high byte 255 in direct mode
OLDLIN: .res 2
OLDTXT: .res 2
DATLIN: .res 2
DATPTR: .res 2
INPPTR: .res 2
VARNAM: .res 2
VARPNT: .res 2
FDECPT  = VARPNT
FORPNT: .res 2
LSTPNT  = FORPNT
ANDMSK  = FORPNT
EORMSK  = FORPNT + 1
OPPTR:  .res 2
VARTXT  = OPPTR
OPMASK: .res 1
DEFPNT: .res 2
DSCPNT: .res 2
TMPRET: .res 1
OLDOV:  .res 1
ARYPNT: .res 2
DECCNT: .res 1                  ; from here to SGNFLG the order matters: FIN clears them
TENEXP: .res 1
DPTFLG: .res 1
EXPSGN: .res 1
FAC:
FACEXP: .res 1                  ; floating point accumulator
FACHO:  .res 1
FACMOH: .res 1
FACMO:  .res 1
FACLO:  .res 1
FACSGN: .res 1
SGNFLG: .res 1
DEGREE  = SGNFLG
DSCTMP  = FAC                   ; descriptors are born here: length, address
INDEX_  = FACMO
BITS:   .res 1
ARGEXP: .res 1                  ; second operand
ARGHO:  .res 1
ARGMOH: .res 1
ARGMO:  .res 1
ARGLO:  .res 1
ARGSGN: .res 1
ARISGN: .res 1
FACOV:  .res 1
STRNG1  = ARISGN
FBUFPT: .res 2
STRNG2  = FBUFPT
POLYPT  = FBUFPT
CURTOL  = FBUFPT
; 24-bit pointers. The bank does not change, except that of TXTPTR inside VAL.
TXTPTR: .res 3
LOWTR:  .res 3
BUFDST: .res 3
LITPTR: .res 3
; C24 only
RSTACK: .res 2                 ; top of the stack of FOR, GOSUB and DO
T1:     .res 4
T2:     .res 2
T3:     .res 2
T4:     .res 2
T5:     .res 2
JUMP:   .res 3                   ; 24-bit target
CHANNL: .res 1                  ; file of PRINT#, INPUT#, GET# and CMD, 0 if none
FILEF:  .res 1                  ; parameters of OPEN, CLOSE, LOAD, SAVE and VERIFY
DISPF:  .res 1
SECF:   .res 1
VERCK:  .res 1                  ; 1 for VERIFY
ZERO_END:
        .assert ZERO_END <= $80, error, "from $80 up the zero page belongs to programs"

        .segment "VAR"
LOFBUF: .res 1                  ; numbers converted to text
FBUFFR: .res 24
TEMPST: .res STRSIZ * NUMTMP    ; temporary descriptors
TEMPF1: .res 5
TEMPF2: .res 5
TEMPF3: .res 5
RNDX:   .res 5
NOMEF:  .res NAME_MAX
PAGTMP  = VPAG                  ; page of TEMPST

; --- Tables copied to the variable bank ---------------------------------------
        .segment "TABLES"
OPTAB:  .byte   121
        .addr   FADDT-1
        .byte   121
        .addr   FSUBT-1
        .byte   123
        .addr   FMULTT-1
        .byte   123
        .addr   FDIVT-1
        .byte   127
        .addr   FPWRT-1
        .byte   80
        .addr   ANDOP-1
        .byte   70
        .addr   OROP-1
NEGTAB: .byte   125
        .addr   NEGOP-1
NOTTAB: .byte   90
        .addr   NOTOP-1
PTDORL: .byte   100
        .addr   DOREL-1
PIVAL:  .byte   $82, $49, $0F, $DA, $A1
N32768: .byte   $90, $80, $00, $00, $00

; --- Tables read from the ROM -----------------------------------------------
        .segment "BASIC"
STMDSP: .addr   END-1, FOR-1, NEXT-1, DATA-1, INPUTN-1, INPUT-1, DIM-1, READ-1
        .addr   LET-1, GOTO-1, RUN-1, IF-1, RESTOR-1, GOSUB-1, RETURN-1, REM-1
        .addr   STOP-1, ONGOTO-1, FNWAIT-1, LOAD-1, SAVE-1, VERIFY-1, DEF-1, POKE-1
        .addr   PRINTN-1, PRINT-1, CONT-1, LIST-1, CLEAR-1, CMD-1, SYS-1, OPEN-1
        .addr   CLOSE-1, GET-1, SCRATH-1
FUNDSP: .addr   SGN, INT, ABS, USR, FRE, POS, SQR, RND, LOG, EXP, COS, SIN, TAN
        .addr   ATN, PEEK, LEN, STR, VAL, ASC, CHR, LEFT, RIGHT, MID

; Keywords of V2, in token order from $80.
RESLST: dci "END"
        dci "FOR"
        dci "NEXT"
        dci "DATA"
        dci "INPUT#"
        dci "INPUT"
        dci "DIM"
        dci "READ"
        dci "LET"
        dci "GOTO"
        dci "RUN"
        dci "IF"
        dci "RESTORE"
        dci "GOSUB"
        dci "RETURN"
        dci "REM"
        dci "STOP"
        dci "ON"
        dci "WAIT"
        dci "LOAD"
        dci "SAVE"
        dci "VERIFY"
        dci "DEF"
        dci "POKE"
        dci "PRINT#"
        dci "PRINT"
        dci "CONT"
        dci "LIST"
        dci "CLR"
        dci "CMD"
        dci "SYS"
        dci "OPEN"
        dci "CLOSE"
        dci "GET"
        dci "NEW"
        dci "TAB("
        dci "TO"
        dci "FN"
        dci "SPC("
        dci "THEN"
        dci "NOT"
        dci "STEP"
        dci "+"
        dci "-"
        dci "*"
        dci "/"
        dci "^"
        dci "AND"
        dci "OR"
        dci ">"
        dci "="
        dci "<"
        dci "SGN"
        dci "INT"
        dci "ABS"
        dci "USR"
        dci "FRE"
        dci "POS"
        dci "SQR"
        dci "RND"
        dci "LOG"
        dci "EXP"
        dci "COS"
        dci "SIN"
        dci "TAN"
        dci "ATN"
        dci "PEEK"
        dci "LEN"
        dci "STR$"
        dci "VAL"
        dci "ASC"
        dci "CHR$"
        dci "LEFT$"
        dci "RIGHT$"
        dci "MID$"
        dci "GO"
        .byte   0

; New keywords and their tokens; NEWTK follows the same order.
NEWWORDS:  dci "DO"
        dci "LOOP"
        dci "EXIT"
        dci "WHILE"
        dci "UNTIL"
        dci "ELSE"
        dci "BEGIN"
        dci "BEND"
        dci "HEX$"
        dci "RENUMBER"
        .byte   0
NEWTK:  .byte   DOTK, LOOPTK, EXITTK, WHILTK, UNTITK, ELSETK
        .byte   DUETK, DUETK, HEXTK, RENUTK
N_NEW = * - NEWTK
P_BEGIN = 6                     ; position of BEGIN; BEND follows
; New statements
ISTRTK: .byte   DOTK, LOOPTK, EXITTK, ELSETK, RENUTK, DUETK
N_STMT  = * - ISTRTK
ISTRDS: .addr   DO-1, LOOP-1, EXIT-1, ELSE-1, RENUMB-1, DUE-1

; Error messages, starting from number 1.
ERRTAB: dci "TOO MANY FILES"
        dci "FILE OPEN"
        dci "FILE NOT OPEN"
        dci "FILE NOT FOUND"
        dci "DEVICE NOT PRESENT"
        dci "NOT INPUT FILE"
        dci "NOT OUTPUT FILE"
        dci "MISSING FILE NAME"
        dci "ILLEGAL DEVICE NUMBER"
        dci "NEXT WITHOUT FOR"
        dci "SYNTAX"
        dci "RETURN WITHOUT GOSUB"
        dci "OUT OF DATA"
        dci "ILLEGAL QUANTITY"
        dci "OVERFLOW"
        dci "OUT OF MEMORY"
        dci "UNDEF'D STATEMENT"
        dci "BAD SUBSCRIPT"
        dci "REDIM'D ARRAY"
        dci "DIVISION BY ZERO"
        dci "ILLEGAL DIRECT"
        dci "TYPE MISMATCH"
        dci "STRING TOO LONG"
        dci "FILE DATA"
        dci "FORMULA TOO COMPLEX"
        dci "CAN'T CONTINUE"
        dci "UNDEF'D FUNCTION"
        dci "VERIFY"
        dci "LOAD"
        dci "BREAK"
        dci "LOOP WITHOUT DO"
        dci "LOOP NOT FOUND"
        dci "BEND NOT FOUND"
        dci "LINE NUMBER TOO LARGE"
ERR:    .byte   " ERROR", 0
INTXT:  .byte   " IN ", 0
REDDY:  .byte   13, "READY.", 13, 0
BRKTXT: .byte   13, "BREAK", 0
EXIGNT: .byte   "?EXTRA IGNORED", 13, 0
TRYAGN: .byte   "?REDO FROM START", 13, 0
; 18 and 146 turn reversed characters on and off: the reversed spaces are the colored
; stripes. 5 is white.
TITLE:  .byte   147, 13, " ", 18, 28, "   ", 158, "   ", 30, "   ", 159, "   ", 146, 5
        .byte   "   C/24 BASIC 2.5   1024K RAM", 13, 13, 0
FREE1:  .byte   " BYTES FOR PROGRAM ", 0
FREE2:  .byte   " FOR VARIABLES", 13, 0
DONE_OK: .byte 13, "OK", 13, 0
