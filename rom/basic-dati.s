; Costanti, macro, memoria e tabelle del BASIC. Incluso da basic.s, con la stessa origine.

; --- Memoria ----------------------------------------------------------------
; Il programma sta nel banco $02, tutto il resto nel banco $03. Il banco dati è
; sempre $03; il testo si legge con puntatori a 24 bit.
BPRG    = ^M_PROGRAMMA
BVAR    = ^M_VARIABILI
BLAV    = ^M_LAVORO             ; banco di lavoro per pulizia e RENUMBER

BUF     = $0200                 ; riga in corso, nel banco del programma
BUFL    = BPRG * $10000 + BUF
BUFPAG  = >BUF
BUFLEN  = 240
TXTTAB  = .loword(M_PROGRAMMA)  ; inizio del programma, preceduto da uno zero
TXTMAX  = .loword(M_FINE_PROGRAMMA)

CACHE   = $0700                 ; destinazioni dei salti: 64 voci da 4 byte
RCIMA   = $0BFE                 ; pila di FOR, GOSUB e DO, verso il basso
RFONDO  = $0800
VARTAB  = .loword(M_VARIABILI)  ; inizio delle variabili
MEMSIZ  = .loword(M_FINE_STRINGHE) ; fine delle stringhe, esclusa

VPAG    = $0100                 ; pagina del segmento VAR
BASE    = BPRG * $10000         ; per indicizzare il testo

PILA    = $1FFF                 ; stack della CPU, nel banco 0
PILAMIN = $1200

; --- Parole con un posto preciso --------------------------------------------
STRSIZ  = 3
NUMTMP  = 3
CLMWID  = 10
PI      = 255
FORSIZ  = 18                    ; voci della pila di FOR, GOSUB e DO
GOSSIZ  = 5
LUNG_NOME = 187                 ; quanto entra in una testata del nastro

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
; Parole nuove, con i token dei BASIC 3.5 e 7.0
HEXTK   = $D2
ELSETK  = $D5
DOTK    = $EB
LOOPTK  = $EC
EXITTK  = $ED
RENUTK  = $F8
UNTITK  = $FC
WHILTK  = $FD
DUETK   = $FE                   ; prefisso: segue un secondo byte
BEGITK  = $18
BENDTK  = $19

; --- Errori, con i numeri del V2 e del 7.0 ----------------------------------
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
ERRBD   = 24                    ; dati sbagliati in un file
ERRST   = 25
ERRCN   = 26
ERRUF   = 27
ERRVER  = 28
ERRLO   = 29
ERRLD   = 31                    ; LOOP senza DO
ERRNL   = 32                    ; DO senza LOOP
ERRNB   = 33                    ; BEGIN senza BEND
ERRLN   = 34                    ; numero di riga troppo grande

; --- Macro del sorgente Microsoft -------------------------------------------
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

; --- Macro del C24 ----------------------------------------------------------
.macro largo                    ; registri a 16 bit
        rep     #$30
        .a16
        .i16
.endmacro
.macro stretto                  ; registri a 8 bit, come nel resto del BASIC
        sep     #$30
        .a8
        .i8
.endmacro
.macro scrivi testo             ; testo in ROM, chiuso da uno zero
        largo
        lda     #.loword(testo)
        ldx     #^testo
        jsl     K_STROUT
        stretto
.endmacro
.macro errore numero
        ldx     #numero
        jmp     ERROR
.endmacro
; Parola in una lista: l'ultima lettera ha il bit 7 a 1.
.macro dci testo
        .repeat .strlen(testo) - 1, i
        .byte   .strat(testo, i)
        .endrepeat
        .byte   .strat(testo, .strlen(testo) - 1) | $80
.endmacro

; --- Pagina zero ------------------------------------------------------------
        .segment "ZERO" : zeropage
CHARAC: .res 1                  ; carattere che chiude
INTEGR  = CHARAC
ENDCHR: .res 1                  ; l'altro carattere che chiude
COUNT:  .res 1
DIMFLG: .res 1                  ; diverso da zero dentro DIM
VALTYP: .res 1                  ; 0 numero, 255 stringa
INTFLG: .res 1                  ; 128 se intero
DORES:  .res 1                  ; dentro DATA, o tra virgolette in LIST
GARBFL  = DORES
SUBFLG: .res 1                  ; vieta le variabili con indice
INPFLG: .res 1                  ; 0 INPUT, 64 GET, altro READ
TANSGN: .res 1
DOMASK  = TANSGN
LINNUM: .res 2
POKER:  .res 3                  ; indirizzo a 24 bit di PEEK, POKE, WAIT e SYS
TEMPPT: .res 1                  ; primo descrittore temporaneo libero
LASTPT: .res 2
INDEX1: .res 2
INDEX   = INDEX1
INDEX2: .res 2
RESHO:  .res 1
RESMOH: .res 1
RESMO:  .res 1
RESLO:  .res 1
        .res 1                  ; riporto della divisione
ADDEND  = RESMO
TXTEND: .res 2                  ; fine del programma
ARYTAB: .res 2                  ; inizio delle matrici
STREND: .res 2                  ; fine delle matrici
FRETOP: .res 2                  ; inizio delle stringhe
FRESPC: .res 2
CURLIN: .res 2                  ; riga in corso; byte alto 255 nel modo diretto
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
DECCNT: .res 1                  ; da qui a SGNFLG l'ordine conta: FIN li azzera
TENEXP: .res 1
DPTFLG: .res 1
EXPSGN: .res 1
FAC:
FACEXP: .res 1                  ; accumulatore reale
FACHO:  .res 1
FACMOH: .res 1
FACMO:  .res 1
FACLO:  .res 1
FACSGN: .res 1
SGNFLG: .res 1
DEGREE  = SGNFLG
DSCTMP  = FAC                   ; qui nascono i descrittori: lunghezza, indirizzo
INDICE  = FACMO
BITS:   .res 1
ARGEXP: .res 1                  ; secondo operando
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
; Puntatori a 24 bit. Il banco non cambia, tranne quello di TXTPTR dentro VAL.
TXTPTR: .res 3
LOWTR:  .res 3
BUFDST: .res 3
LITPTR: .res 3
; Del C24
RPILA:  .res 2                  ; cima della pila di FOR, GOSUB e DO
T1:     .res 4
T2:     .res 2
T3:     .res 2
T4:     .res 2
T5:     .res 2
SALTO:  .res 3                  ; destinazione a 24 bit
CHANNL: .res 1                  ; file di PRINT#, INPUT#, GET# e CMD, 0 se nessuno
FILEF:  .res 1                  ; parametri di OPEN, CLOSE, LOAD, SAVE e VERIFY
DISPF:  .res 1
SECF:   .res 1
VERCK:  .res 1                  ; 1 per VERIFY
FINE_ZERO:
        .assert FINE_ZERO <= $80, error, "da $80 in su la pagina zero è dei programmi"

        .segment "VAR"
LOFBUF: .res 1                  ; numeri convertiti in testo
FBUFFR: .res 24
TEMPST: .res STRSIZ * NUMTMP    ; descrittori temporanei
TEMPF1: .res 5
TEMPF2: .res 5
TEMPF3: .res 5
RNDX:   .res 5
NOMEF:  .res LUNG_NOME
PAGTMP  = VPAG                  ; pagina di TEMPST

; --- Tabelle copiate nel banco delle variabili --------------------------------
        .segment "TABELLE"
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

; --- Tabelle lette dalla ROM ------------------------------------------------
        .segment "BASIC"
STMDSP: .addr   END-1, FOR-1, NEXT-1, DATA-1, INPUTN-1, INPUT-1, DIM-1, READ-1
        .addr   LET-1, GOTO-1, RUN-1, IF-1, RESTOR-1, GOSUB-1, RETURN-1, REM-1
        .addr   STOP-1, ONGOTO-1, FNWAIT-1, LOAD-1, SAVE-1, VERIFY-1, DEF-1, POKE-1
        .addr   PRINTN-1, PRINT-1, CONT-1, LIST-1, CLEAR-1, CMD-1, SYS-1, OPEN-1
        .addr   CLOSE-1, GET-1, SCRATH-1
FUNDSP: .addr   SGN, INT, ABS, USR, FRE, POS, SQR, RND, LOG, EXP, COS, SIN, TAN
        .addr   ATN, PEEK, LEN, STR, VAL, ASC, CHR, LEFT, RIGHT, MID

; Parole del V2, in ordine di token da $80.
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

; Parole nuove e loro token; NUOVTK segue lo stesso ordine.
NUOVE:  dci "DO"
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
NUOVTK: .byte   DOTK, LOOPTK, EXITTK, WHILTK, UNTITK, ELSETK
        .byte   DUETK, DUETK, HEXTK, RENUTK
N_NUOVE = * - NUOVTK
P_BEGIN = 6                     ; posizione di BEGIN; segue BEND
; Istruzioni nuove
ISTRTK: .byte   DOTK, LOOPTK, EXITTK, ELSETK, RENUTK, DUETK
N_ISTR  = * - ISTRTK
ISTRDS: .addr   DO-1, LOOP-1, EXIT-1, ELSE-1, RENUMB-1, DUE-1

; Messaggi di errore, a partire dal numero 1.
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
; 18 e 146 accendono e spengono i caratteri inversi: gli spazi inversi sono le
; strisce colorate. 5 è il bianco.
TITOLO: .byte   147, 13, " ", 18, 28, "   ", 158, "   ", 30, "   ", 159, "   ", 146, 5
        .byte   "   C24 BASIC 2.5   1024K RAM", 13, 13, 0
LIBERI: .byte   " BYTES FOR PROGRAM,", 0
LIBER2: .byte   " FOR VARIABLES", 13, 0
FATTO_OK: .byte 13, "OK", 13, 0
