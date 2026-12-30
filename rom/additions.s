; The parts of BASIC 2.5 that are not in the Microsoft original: reading lines with the
; new keywords, DO and LOOP, ELSE, BEGIN and BEND, hexadecimal numbers, RENUMBER,
; cartridge extensions, string garbage collection. Included by basic.s.

; --- Files and tape ------------------------------------------------------------------
; Kernal error A; 0 means that STOP was pressed.
ERRFILE:
        tax
        beq     STOPPED
        jmp     ERROR
STOPPED:
        jsr     IORELE
        lda     #0
        sec
        jmp     STOPC

; LOAD "name", device, secondary address. Everything is optional: without a device the tape
; is used.
VERIFY: lda     #1
        bra     :+
LOAD:   lda     #0
:       pha
        jsr     PARLOAD
        pla
        sta     VERCK
        rep     #$10
        .i16
        ldx     #TXTTAB
        ldy     #BPRG
        jsl     K_LOAD
        stx     T1                      ; end and bank
        sty     T2
        sep     #$10
        .i8
        bcs     ERRFILE
        jsl     K_READST
        ldx     VERCK
        beq     @reread
        and     #16
        beq     :+
        throw  ERRVER
:       ldx     CURLIN+1
        inx
        bne     :+
        write  DONE_OK
:       rts
@reread: and     #<~64
        beq     :+
        throw  ERRLO
:       lda     T2
        cmp     #BPRG
        bne     @other
        wide
        ldx     T1
        cpx     #TXTMAX - 1
        bcs     @overflow
        lda     #0                      ; the end is certainly there
        sta     f:BASE,x
        sta     f:BASE+2,x
        sta     f:BASE+TXTTAB-1
        narrow
        jsr     LNKPRG
        ldx     CURLIN+1
        inx
        bne     @restart
        jsr     RUNC
        jmp     READY
@other: ldx     CURLIN+1                ; machine language, in bank 0
        inx
        beq     @done
@restart:                               ; in a program it restarts from the beginning, and
        ldwdi   TXTTAB-1                ; the variables stay
        stwd    TXTPTR
        jsr     FORGET
        jsr     RESTOR
        jsr     STKINI
        jmp     NEWSTT
@done:  rts
@overflow: narrow
        jsr     SCRTCH
        jmp     OMERR

; SAVE "name", device, secondary address: 1 to always reload at the same place, 2 to mark the
; end of the tape, 3 for both.
SAVE:   jsr     PARLOAD
        wide
        lda     #TXTTAB
        ldx     TXTEND
        ldy     #BPRG
        jsl     K_SAVE
        narrow
        jcs     ERRFILE
        rts

; OPEN file, device, secondary address, "name"
OPEN:   jsr     PAROPEN
        jsl     K_OPEN
        jcs     ERRFILE
        rts
CLOSE:  jsr     PAROPEN
        lda     FILEF
        cmp     CHANNL
        bne     :+
        jsr     IORELE
        lda     FILEF
:       jsl     K_CLOSE
        jcs     ERRFILE
        rts

; CMD file, ... writes to the file, which stays the output of PRINT and LIST until PRINT#.
PRINTN: jsr     CMD
        jmp     IORELE
CMD:    jsr     GETBYT
        beq     :+
        synchk  ','
:       php
        stx     CHANNL
        jsl     K_CHKOUT
        jcs     ERRFILE
        plp
        jmp     PRINT

INCHANNEL:                              ; "file," of INPUT# and GET#
        jsr     GETBYT
        stx     CHANNL
        synchk  ','
        ldx     CHANNL
        jsl     K_CHKIN
        jcs     ERRFILE
        rts

PARLOAD:
        jsr     PARBASE
        stz     FILEF
        jsr     CHRGOT
        beq     PAREND
        jsr     READNAME
        jsr     AFTERCOMMA
        stx     DISPF
        jsr     AFTERCOMMA
        stx     SECF
        jsr     CHRGOT
        beq     PAREND
        jmp     SNERR
PAROPEN:
        jsr     PARBASE
        jsr     GETBYT
        stx     FILEF
        jsr     AFTERCOMMA
        stx     DISPF
        cpx     #3
        bcc     :+
        dec     SECF                    ; 255 if missing
:       jsr     AFTERCOMMA
        stx     SECF
        jsr     CHRGOT
        beq     PAREND
        jsr     CHKCOM
        jsr     READNAME
        bra     PAREND

; An optional parameter after a comma, in X. If the statement is over it does not return.
AFTERCOMMA:   jsr     CHRGOT
        beq     :+
        jsr     CHKCOM
        jmp     GETBYT
:       pla
        pla
PAREND:
        lda     FILEF
        ldx     DISPF
        ldy     SECF
        jsl     K_SETLFS
        lda     CURLIN+1                ; messages only in direct mode
        inc
        beq     :+
        lda     #0
        bra     :++
:       inc
:       jsl     K_SETMSG
        rts

PARBASE:                                ; no name, tape, secondary address 0
        ldx     #1
        stx     DISPF
        stz     SECF
        lda     #0
        bra     GIVENAME
READNAME:
        jsr     FRMEVL
        jsr     FRESTR
        cmp     #NAME_MAX + 1
        bcc     :+
        throw  ERRLS
:       pha                             ; the string may vanish while reading the other parameters
        tay
        beq     :++
:       dey
        lda     (INDEX),y
        sta     a:NOMEF,y
        tya
        bne     :-
:       pla
GIVENAME:
        rep     #$10
        .i16
        ldx     #.loword(NOMEF)
        ldy     #BVAR
        jsl     K_SETNAM
        sep     #$10
        .i8
        rts

; --- From text to tokens ------------------------------------------------------------
; Converts the line in BUF, from TXTPTR on, and leaves it at the start of BUF. On exit Y is
; the length plus 4 and TXTPTR precedes the line.
CRUNCH: jml     [V_CRUNCH]
crunch_base:
        ldx     TXTPTR
        ldy     #4
        lda     #0
        sta     f:BUFL-1                ; nothing before the line
        stz     DORES
@loop:  lda     f:BASE+BUF,x
        bpl     @low
        cmp     #PI
        beq     @copy
        inx                             ; characters with SHIFT are lost
        bne     @loop
@low:   cmp     #' '
        beq     @copy
        sta     ENDCHR
        cmp     #34
        beq     @string
        bit     DORES
        bvs     @copy
        cmp     #'?'
        bne     :+
        lda     #PRINTK
        bne     @copy
:       cmp     #'0'
        bcc     @word
        cmp     #60
        bcc     @copy
@word:
        cmp     #'$'
        beq     @hexnum
        jsr     MATCHWORD
        bcs     @found
        lda     f:BASE+BUF,x
        bra     @copy
@found:
        cmp     #DUETK                  ; two bytes: the second is in T1
        bne     @copy
        iny
        sta     [BUFDST],y
        inx
        iny
        lda     T1
        sta     [BUFDST],y
        bra     @loop

@copy:  inx
        iny
        sta     [BUFDST],y
        cmp     #0
        beq     @end
        sec
        sbc     #':'
        beq     @data
        cmp     #DATATK-':'
        bne     @rem
@data:  sta     DORES                   ; after DATA no tokens, until the colon
@rem:   sec
        sbc     #REMTK-':'
        bne     @loop
        sta     ENDCHR                  ; after REM until the end of the line
@literal:  lda     f:BASE+BUF,x
        beq     @copy
        cmp     ENDCHR
        beq     @copy
@string:
        iny
        sta     [BUFDST],y
        inx
        bne     @literal

; "$" after a name is part of the name. Otherwise it starts a hexadecimal number, whose
; digits are not keywords: $DEF0 does not contain DEF.
@hexnum:   lda     [BUFDST],y
        jsr     ALPHANUM
        lda     #'$'
        bcs     @copy
:       iny
        sta     [BUFDST],y
        inx
        lda     f:BASE+BUF,x
        jsr     HEXDIGIT
        jcc     @loop
        lda     f:BASE+BUF,x
        bra     :-

@end:   tyx                              ; two zeros: after a direct line there is nothing else
        phy
        lda     #0
        iny
        sta     [BUFDST],y
        iny
        sta     [BUFDST],y
        ldwdi   BUF-1
        stwd    TXTPTR
        ply
        rts

; C = 1 if A is a letter or a digit.
ALPHANUM:
        cmp     #'0'
        bcc     :+
        cmp     #'9'+1
        bcc     @yes
        jmp     ISLETC
@yes:   sec
:       rts

; Value of a hexadecimal digit: C = 1 and A from 0 to 15, otherwise C = 0.
HEXDIGIT:  sec
        sbc     #'0'
        bcc     @no
        cmp     #10
        bcc     @yes
        sbc     #'A'-'0'
        bcc     @no
        cmp     #6
        bcs     @no
        adc     #10
@yes:   sec
        rts
@no:    clc
        rts

; Looks in the buffer, from position X, for the keyword it starts with. C = 1 if there is
; one: A is the token (with DUETK, T1 the second byte) and X the last character. Preserves Y.
; The keywords of the cartridge come first and are written in full; those of BASIC can be
; abbreviated as in V2, with SHIFT on the second or third letter.
MATCHWORD:  phy
        jsr     EXTENSION
        bcs     @base
        jsr     COMPARE
        bcc     @base
        ora     #$80
        sta     T1
        lda     #DUETK
        bra     @yes
@base:  lda     #<RESLST
        ldy     #>RESLST
        jsr     @list
        bcc     @newwords
        ora     #$80
        bra     @yes
@newwords: lda     #<NEWWORDS
        ldy     #>NEWWORDS
        jsr     @list
        bcc     @no
        phx
        tax
        clc
        adc     #BEGITK-P_BEGIN
        sta     T1                      ; needed only for BEGIN and BEND
        lda     f:NEWTK,x
        plx
@yes:   ply
        sec
        rts
@no:    ply
        clc
        rts
@list:  stwd    T1
        lda     #^RESLST
        sta     T1+2
        clr     T1+3                    ; allows abbreviations

; Compares list [T1] with the buffer from X on. C = 1 if it finds keyword number A; X is then
; its last character, otherwise it does not change.
COMPARE:
        stz     COUNT
        rep     #$10
        .i16
        ldy     #0
        stx     T2
@word:
        ldx     T2
@letter:
        lda     [T1],y
        beq     @nothing
        sec
        lda     f:BASE+BUF,x
        sbc     [T1],y
        beq     @equal
        cmp     #$80
        bne     @another
        lda     [T1],y                  ; last letter, or abbreviation
        bmi     @found
        bit     T1+3
        bpl     @found
@another: lda     [T1],y
        iny
        asl
        bcc     @another
        inc     COUNT
        bra     @word
@equal:
        lda     [T1],y
        bmi     @found
        inx
        iny
        bra     @letter
@found:
        sep     #$11
        .i8
        lda     COUNT
        rts
        .i16
@nothing:
        ldx     T2
        sep     #$10
        .i8
        clc
        rts

; Writes the keyword of a new token (A), in line LOWTR at position LSTPNT.
TOKENN: cmp     #DUETK
        beq     @double
        ldx     #N_NEW-1
:       cmp     f:NEWTK,x
        beq     :+
        dex
        bpl     :-
        rts                             ; unknown token
:       txa
        ldx     #1
        jmp     WORD
@double:
        inc     LSTPNT
        ldy     LSTPNT
        lda     [LOWTR],y
        bmi     @cartridge
        sec
        sbc     #BEGITK
        cmp     #2
        bcs     @no
        adc     #P_BEGIN
        ldx     #1
        jmp     WORD
@cartridge:
        and     #$7F
        pha
        jsr     EXTENSION
        plx
        bcs     @no
        rep     #$10
        .i16
        ldy     #0
        inx
:       dex
        beq     @emit
:       lda     [T1],y
        beq     @end
        iny
        asl
        bcc     :-
        bra     :--
@emit:
        lda     [T1],y
        beq     @end
        pha
        and     #$7F
        jsr     OUTDO
        iny
        pla
        bpl     @emit
@end:   sep     #$10
        .i8
@no:    rts

; --- Walking through the program ------------------------------------------------------
; Reads an element of the text and moves past it: A is the character or the token, 1 for BEGIN
; and 2 for BEND. Strings, REM and DATA are skipped. C = 1 at the end of the line, with TXTPTR
; on the zero.
STEPTEXT:  lda     [TXTPTR]
        beq     @end
        cmp     #34
        beq     @quotes
        cmp     #REMTK
        beq     @rem
        cmp     #DATATK
        beq     @skipdata
        pha
        jsr     FORWARD
        pla
        cmp     #DUETK
        beq     @double
        clc
        rts
@quotes:
        jsr     FORWARD
        lda     [TXTPTR]
        beq     @end
        cmp     #34
        bne     @quotes
        jsr     FORWARD
        bra     STEPTEXT
@rem:   jsr     REM
@end:   sec
        rts
@skipdata:  jsr     DATA
        bra     STEPTEXT
@double:
        lda     [TXTPTR]
        pha
        jsr     FORWARD
        pla
        sec
        sbc     #BEGITK-1
        cmp     #3
        bcc     :+
        lda     #3                      ; keyword of a cartridge
:       clc
        rts
FORWARD: inc     TXTPTR
        bne     :+
        inc     TXTPTR+1
:       rts
BACKWARD:
        lda     TXTPTR
        bne     :+
        dec     TXTPTR+1
:       dec     TXTPTR
        rts

; From the end of a line to the start of the text of the next one. C = 1 if there is none.
NEXTLINE:
        lda     TXTPTR+1
        cmp     #BUFPAG
        beq     @end
        ldy     #2
        lda     [TXTPTR],y
        beq     @end
        iny
        lda     [TXTPTR],y
        sta     CURLIN
        iny
        lda     [TXTPTR],y
        sta     CURLIN+1
        rep     #$20
        .a16
        lda     TXTPTR
        clc
        adc     #5
        sta     TXTPTR
        sep     #$20
        .a8
        clc
        rts
@end:   sec
        rts

; Moves past the end of the block just opened, counting the inner ones. T3 is the element that
; opens, T3+1 the one that closes, X the error if the closing one is missing. The error
; reports the line where the block starts.
SKIPTO: stx     T5
        ldwd    CURLIN
        stwd    T4
        lda     #1
        sta     T5+1
@loop:  jsr     STEPTEXT
        bcs     @row
        cmp     T3
        bne     :+
        inc     T5+1
:       cmp     T3+1
        bne     @loop
        dec     T5+1
        bne     @loop
        rts
@row:   jsr     NEXTLINE
        bcc     @loop
        ldwd    T4
        stwd    CURLIN
        ldx     T5
        jmp     ERROR
SKIPBLOCK:
        ldwdi   $0201                   ; BEGIN and BEND according to STEPTEXT
        stwd    T3
        ldx     #ERRNB
        bra     SKIPTO
SKIPLOOP:
        lda     #DOTK
        sta     T3
        lda     #LOOPTK
        sta     T3+1
        ldx     #ERRNL
        bra     SKIPTO

; --- IF, ELSE, BEGIN, BEND --------------------------------------------------------------
IF:     jsr     FRMEVL
        jsr     CHRGOT
        cmp     #GOTOTK
        beq     OKGOTO
        synchk  THENTK
OKGOTO: lda     FACEXP
        bne     DOCOND
; False: ELSE is searched for in the same line, skipping the blocks. An IF found on the way
; takes the first ELSE that follows. BEND closes the block that contains the IF: execution
; resumes from there.
        stz     COUNT
@loop:  jsr     STEPTEXT
        bcs     @end
        cmp     #1
        bne     :+
        jsr     SKIPBLOCK
        bra     @loop
:       cmp     #2
        beq     RESUME
        cmp     #IFTK
        bne     :+
        inc     COUNT
        bra     @loop
:       cmp     #ELSETK
        bne     @loop
        dec     COUNT
        bpl     @loop
        bra     DOCOND
@end:   rts
DOCOND: jsr     CHRGOT                  ; a number means GOTO
        bcs     :+
        jmp     GOTO
RESUME:
        jsr     CHRGOT
:       jmp     GONE3

; Reached after the true part: the rest of the line is skipped, including a block that
; continues on the following lines, up to the BEND, if any, of the block that contains ELSE.
ELSE:   jsr     STEPTEXT
        bcs     :+
        cmp     #2
        beq     RESUME
        cmp     #1
        bne     ELSE
        jsr     SKIPBLOCK
        bra     ELSE
:       rts

; Two-byte token: BEGIN, BEND or a command of the cartridge. TXTPTR is on the second byte.
DUE:    cmp     #BEGITK
        beq     :+
        cmp     #BENDTK
        jne     COMMAND
:       jsr     CHRGET                  ; the colon after BEGIN and BEND is optional
        jmp     GONE3

; --- DO, LOOP, EXIT ---------------------------------------------------------------------
DO:     lda     #DOTK
        jsr     SAVEQ
REPEATDO:  jsr     CONDITION
        bcs     FINISHED
        lda     #DOTK                   ; condition not met: move past
        jsr     FINDQ
        jsr     POPQ
BEYOND: jsr     SKIPLOOP
        jmp     DATA                    ; also past the condition of LOOP
LOOP:   jsr     FINDDO
        ldwd    T2                      ; FORs left open inside end here
        stwd    RSTACK
        jsr     CONDITION
        bcc     @exit
        ldwd    RSTACK
        stwd    T2
        jsr     RETURNQ
        bra     REPEATDO
@exit:  ldwd    RSTACK
        stwd    T2
        jmp     POPQ
EXIT:   bne     FINISHED                ; it has no arguments
        jsr     FINDDO
        jsr     POPQ
        bra     BEYOND
FINISHED:  rts

FINDDO:
        lda     #DOTK
        jsr     FINDQ
        beq     FINISHED
        throw  ERRLD

; WHILE or UNTIL, if present. C = 1 if the loop must go on.
CONDITION:
        jsr     CHRGOT
        beq     @yes
        cmp     #WHILTK
        beq     @while
        cmp     #UNTITK
        beq     @until
        jmp     SNERR
@while: jsr     @evaluate
        beq     @no
@yes:   sec
        rts
@until: jsr     @evaluate
        beq     @yes
@no:    clc
        rts
@evaluate:
        jsr     CHRGET
        jsr     FRMNUM
        lda     FACEXP
        rts

; --- Hexadecimal numbers -------------------------------------------------------------------
; Constant in an expression. Without digits it is an error.
HEXCONST: jsr     FIN
        lda     COUNT
        jeq     SNERR
        rts

; From FIN: reads up to 6 digits after "$". COUNT is their number.
FINHEX: stz     COUNT
@loop:  jsr     CHRGET
        jsr     HEXDIGIT
        bcc     @end
        pha
        lda     COUNT
        cmp     #6
        jcs     OVERR
        inc     COUNT
        ldx     #4
:       asl     FACLO
        rol     FACMO
        rol     FACMOH
        dex
        bne     :-
        pla
        ora     FACLO
        sta     FACLO
        bra     @loop
@end:   lda     #0
        sta     FACHO
        ldx     #160
        sec
        jsr     FLOATB
        jmp     CHRGOT

; HEX$: 4 digits up to 65535, then 6.
HEXS:   jsr     CHKNUM
        lda     POKER+2                 ; like PEEK, it must not change POKER
        pha
        pshwd   POKER
        jsr     GETADR
        ldy     #0
        lda     POKER+2
        beq     :+
        jsr     @byte
:       lda     POKER+1
        jsr     @byte
        lda     POKER
        jsr     @byte
        lda     #0
        sta     LOFBUF,y
        pulwd   POKER
        pla
        sta     POKER+2
        ldwdi   LOFBUF
        jmp     STRLIT
@byte:  pha
        lsr
        lsr
        lsr
        lsr
        jsr     @digit
        pla
        and     #$0F
@digit: cmp     #10
        bcc     :+
        adc     #'A'-'0'-11
:       adc     #'0'
        sta     LOFBUF,y
        iny
        rts

; Functions with tokens beyond those of V2.
FUNZN:  cmp     #HEXTK
        beq     @hex
        cmp     #DUETK
        beq     FUNCTION
        jmp     SNERR
@hex:   jsr     CHRGET
        jsr     PARCHK
        jmp     HEXS

; --- Cartridge extensions ---------------------------------------------------------------------
; Table of a cartridge:
;   number of commands, number of functions (1 byte each)
;   address of each routine (3 bytes), commands first
;   names, with bit 7 set in the last letter, ended by a zero
; EXTEND: A (16 bits) = address, X = bank. The cartridge calls it at startup.
EXTEND: php
        rep     #$30
        .a16
        .i16
        sta     f:EXTTAB
        txa
        sep     #$20
        .a8
        sta     f:EXTTAB+2
        plp
        rtl
        .i8

; T1 = names of the keywords, without abbreviations. C = 1 if there is no cartridge.
EXTENSION:
        lda     f:EXTTAB+2
        beq     @no
        jsr     TABLE
        phx
        lda     [T1]                    ; 2 + 3 × (commands + functions)
        ldy     #1
        clc
        adc     [T1],y
        sta     T2
        rep     #$20
        .a16
        and     #$00FF
        sta     T3
        asl
        adc     T3
        adc     #2
        adc     T1
        sta     T1
        sep     #$20
        .a8
        plx
        lda     #$80
        sta     T1+3
        clc
        rts
@no:    sec
        rts
TABLE:
        lda     f:EXTTAB
        sta     T1
        lda     f:EXTTAB+1
        sta     T1+1
        lda     f:EXTTAB+2
        sta     T1+2
        rts

; Command: A is the second byte of the token. The routine starts with 8-bit registers, data
; bank $03 and direct page 0, which it must preserve, and with the character that follows in A
; as after CHRGET. It returns with RTL at the end of its arguments.
COMMAND:
        and     #$7F
        tax
        lda     f:EXTTAB+2
        beq     @no
        jsr     TABLE
        txa
        cmp     [T1]
        bcs     @no
        jsr     ROUTINE
        jsr     CHRGET
        bra     CALLEXT
@no:    jmp     SNERR

; Function: it reads the parentheses by itself too. The result is in FAC, or a string made
; with PUTSTR.
FUNCTION:
        jsr     CHRGET
        and     #$7F
        tax
        lda     f:EXTTAB+2
        beq     @no
        jsr     TABLE
        ldy     #1
        lda     [T1]
        clc
        adc     [T1],y
        sta     T2
        txa
        cmp     [T1]
        bcc     @no
        cmp     T2
        bcs     @no
        jsr     ROUTINE
        jsr     CHRGET
        bra     CALLEXT
@no:    jmp     SNERR

CALLEXT: phk
        pea     @go_back-1
        jml     [JUMP]
@go_back: rts

; JUMP = address of routine number A of table T1.
ROUTINE:
        wide
        and     #$00FF
        sta     T2
        asl
        adc     T2
        inc
        inc
        tay
        lda     [T1],y
        sta     JUMP
        iny
        lda     [T1],y
        sta     JUMP+1
        narrow
        rts

; Jump table entries for cartridges. The registers are those described for COMMAND.
x_chrget:                               ; CHRGET: next character in A
        jsr     CHRGET
        rtl
x_chrgot:                               ; CHRGOT: the current one again
        jsr     CHRGOT
        rtl
x_frmevl:                               ; FRMEVL: expression in FAC; A = 0 number, 255 string
        jsr     FRMEVL
        lda     VALTYP
        rtl
x_frmnum:                               ; FRMNUM: numeric expression in FAC
        jsr     FRMNUM
        rtl
x_getbyt:                               ; GETBYT: expression from 0 to 255 in X
        jsr     GETBYT
        rtl
x_getadr:                               ; GETADR: FAC as an integer, A low, Y middle, X high
        jsr     GETADR
        lda     POKER
        ldy     POKER+1
        ldx     POKER+2
        rtl
x_synchr:                               ; SYNCHR: requires character A and moves past it
        jsr     SYNCHR
        rtl
x_ptrget:                               ; PTRGET: variable, [Y,A] = address in bank $03
        jsr     PTRGET
        rtl
x_getstr:                               ; GETSTR: string of FAC, A = length, [Y,X] = address
        jsr     FRESTR
        rtl
x_putnum:                               ; PUTNUM: FAC = integer, A low, Y middle, X high
        sta     FACLO
        sty     FACMO
        stx     FACMOH
        stz     VALTYP
        stz     FACHO
        lda     #0
        ldx     #160
        sec
        jsr     FLOATB
        rtl
x_putstr:                               ; PUTSTR: string from [Y,A], bank $03, ended by zero
        ldx     #BVAR
        stx     LITPTR+2
        ldx     #0
        stx     CHARAC
        stx     ENDCHR
        jsr     STRCOP
        rtl
x_error:                                ; ERROR: error number X, does not return
        jmp     ERROR

; --- String garbage collection -------------------------------------------------------------------
; Copies the strings in use, one after the other, to the same place in the work bank, then
; brings the whole block back. The time grows with the characters in use and not with the
; square of the strings, as in V2.
GARBA2: php
        wide
        lda     #MEMSIZ
        sta     T4
        ldx     #.loword(TEMPST)                ; temporary ones
@temp:  txa
        sep     #$20
        .a8
        cmp     TEMPPT
        rep     #$20
        .a16
        beq     @simple
        jsr     MOVESTR
        inx
        inx
        inx
        bra     @temp
@simple:
        ldx     #VARTAB
@one:   cpx     ARYTAB
        beq     @arrays
        lda     a:0,x                   ; string: bit 7 only in the second character
        and     #$8080
        cmp     #$8000
        bne     :+
        inx
        inx
        jsr     MOVESTR
        dex
        dex
:       txa
        clc
        adc     #7
        tax
        bra     @one
@arrays:
        cpx     STREND
        beq     @bring_back
        txa
        clc
        adc     a:2,x
        sta     T5                      ; next array
        lda     a:0,x
        and     #$8080
        cmp     #$8000
        bne     @next
        lda     a:4,x                   ; the values follow the dimensions
        and     #$00FF
        asl
        adc     #5
        stx     T3
        adc     T3
        tax
:       cpx     T5
        beq     @next
        jsr     MOVESTR
        inx
        inx
        inx
        bra     :-
@next:
        ldx     T5
        bra     @arrays
@bring_back:
        lda     T4
        sta     FRETOP
        lda     #MEMSIZ
        sec
        sbc     T4
        beq     :+
        dec
        ldx     T4
        txy
        mvn     #BWRK, #BVAR
:       plp
        .a8
        .i8
        rts

; Copies the string of descriptor X to the work bank and updates its address.
MOVESTR: .a16
        .i16
        lda     a:0,x
        and     #$00FF
        beq     @empty
        sta     T2
        phx
        lda     T4
        sec
        sbc     T2
        sta     T4
        tay
        lda     a:1,x
        pha
        tya
        sta     a:1,x
        plx
        lda     T2
        dec
        phb
        mvn     #BVAR, #BWRK
        plb
        plx
@empty: rts
        .a8
        .i8

; --- RENUMBER ----------------------------------------------------------------------------------------
; RENUMBER start, step, from line. The new program is built in the work bank: if a
; reference does not exist, or something does not fit, the old one stays as it is.
;   T1 next number   T1+2 step   T2 first line to change   T4 line being read
;   T5 write position   VARPNT first new number   ARYPNT that of line T4
RENUMB: ldwdi   10
        stwd    T1
        stwd    T1+2
        wide
        stz     T2
        narrow
        jsr     CHRGOT
        beq     @all_ready
        cmp     #','
        beq     :+
        jsr     CHRGOT
        jsr     LINGET
        ldwd    LINNUM
        stwd    T1
:       jsr     @argument
        beq     @all_ready
        ldwd    LINNUM
        stwd    T1+2
        ora     LINNUM+1
        jeq     FCERR
        jsr     @argument
        beq     @all_ready
        ldwd    LINNUM
        stwd    T2
        jsr     CHRGOT
@all_ready:
        beq     :+
        jmp     SNERR
; An optional argument after a comma. Z = 1 if the line is over.
@argument:
        jsr     CHRGOT
        beq     @nothing
        jsr     CHKCOM
        jsr     LINGET
        lda     #1
@nothing:
        rts
:       wide
        lda     T1
        sta     VARPNT
        sta     ARYPNT
; The first new number must be greater than that of the line before; the last must stay
; below 64000.
        ldx     #TXTTAB
        stz     T3                      ; lines to change
@count: lda     f:BASE,x
        beq     @counted
        lda     f:BASE+2,x
        cmp     T2
        bcs     :+
        cmp     T1
        bcc     :++
        narrow
        jmp     FCERR
        .a16
        .i16
:       inc     T3
:       lda     f:BASE,x
        tax
        bra     @count
@counted:
        lda     T1
        ldy     T3
        beq     @write
@last:
        cmp     #64000
        bcs     @large
        dey
        beq     @write
        clc
        adc     T1+2
        bcc     @last
@large:
        narrow
        throw  ERRLN
        .a16
        .i16

@write:
        lda     #TXTTAB
        sta     T5
        ldx     #TXTTAB
@row:   stx     T4
        lda     f:BASE,x
        jeq     @done
        lda     f:BASE+2,x
        sta     CURLIN                  ; for a possible error
        lda     #$0101
        jsr     PUTTWO
        lda     CURLIN
        cmp     T2
        bcc     :+
        lda     ARYPNT
:       jsr     PUTTWO
        lda     T4
        clc
        adc     #4
        sta     TXTPTR
        narrow
@text:  lda     [TXTPTR]
        jsr     PUTONE
        jsr     FORWARD
        cmp     #0
        jeq     @finished
        cmp     #34
        beq     @string
        cmp     #REMTK
        beq     @rem
        cmp     #DATATK
        beq     @skipdata
        cmp     #DUETK
        beq     @double
        ldx     #N_JUMPTOKENS-1
:       cmp     f:JUMPTOKENS,x
        beq     @numbers
        dex
        bpl     :-
        cmp     #GOTK
        bne     @text
        jsr     COPYSPACES              ; GO TO
        cmp     #TOTK
        bne     @text
        jsr     COPYONE
@numbers:
        jsr     COPYSPACES
        jsr     QNUM
        bcs     @comma
        jsr     CHRGOT
        jsr     LINGET
:       jsr     BACKWARD                ; spaces after the number stay
        lda     [TXTPTR]
        cmp     #' '
        beq     :-
        jsr     FORWARD
        wide
        lda     LINNUM
        jsr     NEWNUM
        jsr     DECIMAL
        narrow
@comma:
        jsr     COPYSPACES
        cmp     #','
        bne     @text
        jsr     COPYONE
        bra     @numbers
@string:
        lda     [TXTPTR]
        beq     @text
        jsr     COPYONE
        cmp     #34
        bne     @string
        bra     @text
@rem:   lda     [TXTPTR]
        beq     @text
        jsr     COPYONE
        bra     @rem
@skipdata:  jsr     DATAN                  ; until the end of the statement
        tyx
        jeq     @text
:       jsr     COPYONE
        dex
        bne     :-
        jmp     @text
@double:
        jsr     COPYONE
        jmp     @text
@finished:
        wide
        lda     CURLIN
        cmp     T2
        bcc     :+
        lda     ARYPNT
        clc
        adc     T1+2
        sta     ARYPNT
:       ldx     T4
        lda     f:BASE,x
        tax
        jmp     @row

@done:  lda     #0
        jsr     PUTTWO
        lda     T5                      ; all good: it goes back to its place
        sec
        sbc     #TXTTAB+1
        ldx     #TXTTAB
        txy
        phb
        mvn     #BWRK, #BPRG
        plb
        narrow
        lda     #255
        sta     CURLIN+1
        jsr     LNKPRG
        jsr     RUNC
        jmp     READY

; Tokens followed by line numbers
JUMPTOKENS:  .byte   GOTOTK, GOSUTK, THENTK, ELSETK, RUNTK
N_JUMPTOKENS = * - JUMPTOKENS

; LINNUM = new number of the line that had number A. If the line comes after the one being
; read the search starts from there, otherwise from the beginning.
NEWNUM: .a16
        .i16
        sta     T3
        ldx     #TXTTAB
        ldy     VARPNT
        cmp     CURLIN
        bcc     :+
        ldx     T4
        ldy     ARYPNT
:       sty     T1
@search: lda     f:BASE,x
        beq     @missing
        lda     f:BASE+2,x
        cmp     T3
        beq     @found
        bcs     @missing
        cmp     T2
        bcc     :+                      ; it stays as it is
        lda     T1
        clc
        adc     T1+2
        sta     T1
:       lda     f:BASE,x
        tax
        bra     @search
@found:
        cmp     T2
        bcc     :+
        lda     T1
:       sta     LINNUM
        rts
@missing: narrow
        throw  ERRUS
        .a16
        .i16

; Writes LINNUM in digits.
DECIMAL:
        ldx     #0
        ldy     #0                      ; 1 after the first digit
@digit: lda     #'0'
        sta     T3
:       lda     LINNUM
        cmp     f:TENS,x
        bcc     :+
        sbc     f:TENS,x
        sta     LINNUM
        inc     T3
        bra     :-
:       cpx     #8                      ; the last one is always written
        beq     @write
        cpy     #0
        bne     @write
        lda     T3
        cmp     #'0'
        beq     @after
@write:
        ldy     #1
        phx
        phy
        sep     #$30
        .a8
        .i8
        lda     T3
        jsr     PUTONE
        rep     #$30
        .a16
        .i16
        ply
        plx
@after: inx
        inx
        cpx     #10
        bne     @digit
        rts
TENS:   .word   10000, 1000, 100, 10, 1

PUTTWO:
        ldx     T5
        sta     f:BWRK*$10000,x
        inx
        inx
        bra     :+
PUTONE:                                 ; 8-bit A; preserves A, X and Y
        .a8
        .i8
        phx
        rep     #$10
        .i16
        ldx     T5
        sta     f:BWRK*$10000,x
        inx
        stx     T5
        cpx     #TXTMAX
        bcs     @full
        sep     #$10
        .i8
        plx
        rts
@full:  narrow
        jmp     OMERR
        .a16
        .i16
:       stx     T5
        rts
        .a8
        .i8

COPYONE: lda     [TXTPTR]
        jsr     PUTONE
        jsr     FORWARD
        rts
COPYSPACES:                             ; on exit A is the first character that is not a space
        lda     [TXTPTR]
        cmp     #' '
        bne     :+
        jsr     COPYONE
        bra     COPYSPACES
:       rts
