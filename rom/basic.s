; C24 BASIC 2.5: the interpreter.
;
; It derives from m6502.asm, Microsoft's BASIC 1.1 for the 6502, under the MIT license
; (see LICENSE-Microsoft-BASIC.txt in this folder).
;   https://github.com/microsoft/BASIC-M6502, commit 7460af2c03ae19c0e60ff327489229d2005b9357
; The uppercase labels are those of the original, in the Commodore version: the behavior
; is that of V2. What changes:
;   - memory: program in bank $02, variables and strings in bank $03;
;   - FOR, GOSUB and DO, which use a separate stack and not that of the CPU;
;   - strings written in the program, always copied to the variable bank;
;   - input and output, which go through the C24 Kernal;
;   - program editing and searches, rewritten with 16 bits.
; The new keywords are in additions.s, the floating point numbers in floats.s.
;
; BASIC runs in bank $80 in native mode, with 8-bit registers, direct page 0 and data
; bank $03.

        .p816
        .smart  off
        .include "data/kernal.inc"
        .include "data/basic.inc"
        .import __TABLES_LOAD__, __TABLES_RUN__, __TABLES_SIZE__
        .import ROM_BASE                  ; defined in c24.cfg
        .export error_base, main_base, crunch_base, list_base, gone_base, eval_base, usr_base

.macro basic_entry name, routine
        .assert * = name, lderror, "entry out of place in the BASIC jump table"
        jml     routine
.endmacro
        .segment "BASIC"
; Jump table: 16 entries of 4 bytes. The first two are for the Kernal, the others for
; cartridges (see additions.s). They are called with JSL.
        basic_entry B_COLD, cold
        basic_entry B_WARM, warm
        basic_entry B_EXTEND, EXTEND
        basic_entry B_CHRGET, x_chrget
        basic_entry B_CHRGOT, x_chrgot
        basic_entry B_FRMEVL, x_frmevl
        basic_entry B_FRMNUM, x_frmnum
        basic_entry B_GETBYT, x_getbyt
        basic_entry B_GETADR, x_getadr
        basic_entry B_SYNCHR, x_synchr
        basic_entry B_PTRGET, x_ptrget
        basic_entry B_GETSTR, x_getstr
        basic_entry B_PUTNUM, x_putnum
        basic_entry B_PUTSTR, x_putstr
        basic_entry B_ERROR, x_error
        .res    (16 - N_BASIC_ENTRIES) * 4, $FF

        .include "basic-data.s"

; --- Startup ------------------------------------------------------------------
; The Kernal arrives here in native mode, with 16 bits.
cold:
        rep     #$38
        .a16
        .i16
        ldx     #STACK
        txs
        lda     #0
        tcd
        lda     #.loword(__TABLES_SIZE__ - 1)
        ldx     #.loword(__TABLES_LOAD__)
        ldy     #.loword(__TABLES_RUN__)
        mvn     #^__TABLES_LOAD__, #BVAR   ; the data bank becomes that of the variables
        narrow
        ldx     #<ZERO_END - 1
:       stz     0,x
        dex
        bpl     :-
        jsr     banks
        lda     #>TEMPST
        sta     LASTPT+1
        ldx     #4                      ; first number of RND, as in V2
:       lda     f:seed,x
        sta     a:RNDX,x
        dex
        bpl     :-
        jsr     SCRTCH
        write  TITLE
        lda     #>(TXTMAX - TXTTAB)
        ldx     #<(TXTMAX - TXTTAB)
        jsr     LINPRT
        write  FREE1
        lda     #>(MEMSIZ - VARTAB)
        ldx     #<(MEMSIZ - VARTAB)
        jsr     LINPRT
        write  FREE2
        jmp     READY

seed:   .byte   128, 79, 199, 82, 88

; After STOP + RESTORE or BRK: program and variables stay.
warm:
        rep     #$38
        .a16
        .i16
        ldx     #STACK
        txs
        lda     #0
        tcd
        narrow
        jsr     banks
        jsr     STKINI
        jmp     READY

; Restores the data bank and the banks of the 24-bit pointers.
banks:
        lda     #BVAR
        pha
        plb
        lda     #BPRG
        sta     TXTPTR+2
        sta     LOWTR+2
        sta     BUFDST+2
        ldwdi   BUF-5
        stwd    BUFDST
        rts

; --- Reading the text -----------------------------------------------------------
; CHRGET advances and reads, CHRGOT reads again. They skip spaces. C = 0 if it is a digit,
; Z = 1 if it is ":" or the end of the line.
CHRGET: inc     TXTPTR
        bne     CHRGOT
        inc     TXTPTR+1
CHRGOT: lda     [TXTPTR]
        cmp     #' '
        beq     CHRGET
QNUM:   cmp     #':'
        bcs     :+
        sec
        sbc     #'0'
        sec
        sbc     #256-'0'
:       rts

; --- Stack of FOR, GOSUB and DO ---------------------------------------------------
; The entries start with their token:
;   FOR    variable (2), step (5), sign (1), limit (5), line (2), text (2)
;   GOSUB  line (2), text (2)
;   DO     line (2), text (2)
; At the bottom there is a zero.

; Looks for the FOR of variable FORPNT, or the first one if its high byte is zero, and leaves
; the address in T2. Z = 1 if it is there. DOs found on the way are skipped.
FNDFOR: wide
        ldx     RSTACK
@entry: lda     a:0,x
        and     #$00FF
        cmp     #DOTK
        beq     @do
        cmp     #FORTK
        bne     @end
        lda     FORPNT
        and     #$FF00
        bne     :+
        lda     a:1,x
        sta     FORPNT
:       lda     a:1,x
        cmp     FORPNT
        beq     @end
        txa
        clc
        adc     #FORSIZ
        tax
        bra     @entry
@do:    txa
        clc
        adc     #GOSSIZ
        tax
        bra     @entry
@end:   stx     T2                       ; Z comes from the comparison
        narrow
        rts

; Makes room for an entry of A bytes. On exit X (16 bits) = RSTACK; 16-bit registers.
MAKEROOM:  .a8
        .i8
        wide
        and     #$00FF
        sta     T1
        lda     RSTACK
        sec
        sbc     T1
        cmp     #RBOTTOM
        bcc     @overflow
        sta     RSTACK
        tax
        rts
@overflow: narrow
        throw  ERROM

; Pushes GOSUB or DO (token in A), with the current position.
SAVEQ:  .a8
        .i8
        pha
        lda     #GOSSIZ
        jsr     MAKEROOM
        .a16
        .i16
        lda     CURLIN
        sta     a:1,x
        lda     TXTPTR
        sta     a:3,x
        sep     #$20
        .a8
        pla
        sta     a:0,x
        narrow
        rts

; Returns to the position saved in entry T2.
RETURNQ: wide
        ldx     T2
        lda     a:1,x
        sta     CURLIN
        lda     a:3,x
        sta     TXTPTR
        narrow
        rts

; Checks that the CPU stack is enough for another level of expression.
GETSTK: rep     #$20
        .a16
        tsc
        cmp     #STACKMIN
        sep     #$20
        .a8
        bcc     OMERR
        rts

; Checks that [Y,A] is below the strings, collecting garbage if needed.
REASON: cpy     FRETOP+1
        bcc     REARTS
        bne     TRYMOR
        cmp     FRETOP
        bcc     REARTS
TRYMOR: pha
        phy
        jsr     GARBA2
        ply
        pla
        cpy     FRETOP+1
        bcc     REARTS
        bne     OMERR
        cmp     FRETOP
        bcs     OMERR
REARTS: rts

; --- Errors and direct mode -------------------------------------------------------
OMERR:  ldx     #ERROM
ERROR:  jml     [V_ERROR]
error_base:
        narrow
        phx
        jsr     banks
        jsr     IORELE                  ; the message goes to the screen
        jsr     CRDO
        lda     #'?'
        jsr     OUTDO
        plx
        jsr     MESSAG
        jsr     STKINI
        write  ERR
ERRFIN: ldy     CURLIN+1
        iny
        beq     READY
        jsr     INPRT
READY:  wide
        ldx     #STACK
        txs
        narrow
        write  REDDY
MAIN:   jml     [V_MAIN]
main_base:
        jsr     INLIN
        stxy    TXTPTR
        jsr     CHRGET
        tax
        beq     MAIN
        ldx     #255
        stx     CURLIN+1
        bcc     MAIN1
        jsr     CRUNCH
        jmp     GONE
MAIN1:  jsr     LINGET
        jsr     CRUNCH
        sty     COUNT
        jsr     EDITLINE
        jmp     MAIN

; Writes message number X.
MESSAG: txa
        wide
        and     #$00FF
        tay
        ldx     #0
        sep     #$20
        .a8
@before: dey
        beq     @emit
:       lda     f:ERRTAB,x
        inx
        asl
        bcc     :-
        bra     @before
@emit:
        lda     f:ERRTAB,x
        pha
        and     #$7F
        jsr     OUTDO
        inx
        pla
        bpl     @emit
        narrow
        rts

; Inserts, replaces or removes line LINNUM. The text is in BUF, COUNT is the length of the
; line with link and number.
EDITLINE:   jsr     FNDLIN
        bcc     @insert
        wide                            ; removes the existing one
        lda     [LOWTR]                 ; start of the next one
        tax
        sta     T1
        lda     TXTEND
        sec
        sbc     T1
        dec
        ldy     LOWTR
        phb
        mvn     #BPRG, #BPRG
        plb
        sty     TXTEND
        narrow
@insert:
        lda     f:BUFL
        beq     @end
        wide
        lda     COUNT
        and     #$00FF
        sta     T1
        clc
        adc     TXTEND
        bcs     @full
        cmp     #TXTMAX
        bcs     @full
        sta     T2
        lda     TXTEND                  ; makes room
        tax
        dex
        sec
        sbc     LOWTR
        dec
        ldy     T2
        dey
        phb
        mvp     #BPRG, #BPRG
        plb
        lda     T2
        sta     TXTEND
        lda     LOWTR
        tax
        lda     #$0101                  ; temporary link, not zero
        sta     f:BASE,x
        lda     LINNUM
        sta     f:BASE+2,x
        txa
        clc
        adc     #4
        tay
        ldx     #BUF
        lda     T1
        sec
        sbc     #5
        phb
        mvn     #BPRG, #BPRG
        plb
        narrow
@end:   jsr     LNKPRG
        jmp     RUNC
@full:  narrow
        jmp     OMERR

; Rebuilds the links between lines, from which the end of the program is also found.
LNKPRG: wide
        ldx     #TXTTAB
@row:   stx     LOWTR
        lda     f:BASE,x
        and     #$FF00
        beq     @end
        inx
        inx
        inx
        inx
        sep     #$20
        .a8
:       lda     f:BASE,x
        beq     :+
        inx
        bra     :-
:       inx
        rep     #$20
        .a16
        txa
        sta     [LOWTR]
        bra     @row
@end:   inx
        inx
        stx     TXTEND
        narrow
        rts

; Reads a line into BUF. Returns [Y,X] = BUF - 1, to be given to TXTPTR.
INLIN:  ldx     #0
@loop:  jsl     K_CHRIN
        jcs     ERRFILE
        cmp     #13
        beq     @end
        cpx     #BUFLEN
        bcs     @long
        sta     f:BUFL,x
        inx
        bra     @loop
@long:  lda     CHANNL
        beq     @loop
        throw  ERRLS
@end:   lda     #0
        sta     f:BUFL,x
        ldxyi   BUF-1
        lda     CHANNL
        bne     CRRTS
CRDO:   lda     #13
        bit     CHANNL                  ; from 128 up also a line feed
        bpl     OUTDO
        jsr     OUTDO
        lda     #10
; Preserves all registers. In files an error stops the program.
OUTDO:  jsl     K_CHROUT
        php
        pha
        lda     CHANNL
        beq     :+
        lda     2,s
        lsr
        jcs     STOPPED
:       pla
        plp
CRRTS:  rts

; Looks for line LINNUM. C = 1 if it is there and LOWTR is its address; otherwise LOWTR is
; that of the first line with a larger number.
FNDLIN: wide
        ldx     #TXTTAB
FNDLNC: .a16
        .i16
@row:   stx     LOWTR
        lda     [LOWTR]
        beq     @no
        tax
        ldy     #2
        lda     [LOWTR],y
        cmp     LINNUM
        bcc     @row
        beq     @yes
@no:    narrow
        clc
        rts
@yes:   narrow
        sec
        rts

; NEW
SCRATH: bne     STKRTS
SCRTCH: wide
        lda     #0
        sta     f:BASE+TXTTAB-1
        sta     f:BASE+TXTTAB+1
        lda     #TXTTAB + 2
        sta     TXTEND
        narrow
RUNC:   ldwdi   TXTTAB-1
        stwd    TXTPTR
        lda     #0
; CLR
CLEAR:  bne     STKRTS
CLEARC: jsl     K_CLALL
        stz     CHANNL
        wide
        lda     #MEMSIZ
        sta     FRETOP
        lda     #VARTAB
        sta     ARYTAB
        sta     STREND
        narrow
        jsr     FORGET
        jsr     RESTOR
; Clears stacks and temporary descriptors. CONT is no longer possible.
STKINI: ldx     #<TEMPST
        stx     TEMPPT
        wide
        lda     #RTOP
        sta     RSTACK
        tax
        stz     a:0,x                   ; the zero at the bottom
        pla
        ldx     #STACK
        txs
        pha
        narrow
        stz     OLDTXT+1
        stz     SUBFLG
STKRTS: rts

FORGET: wide                            ; forgets the jump targets
        ldx     #252
:       stz     a:CACHE,x
        dex
        dex
        dex
        dex
        bpl     :-
        narrow
        rts

; --- LIST ---------------------------------------------------------------------------
LIST:   bcc     GOLST
        beq     GOLST
        cmp     #MINUTK
        bne     STKRTS
GOLST:  jsr     LINGET
        jsr     FNDLIN
        jsr     CHRGOT
        beq     LSTEND
        cmp     #MINUTK
        bne     STKRTS
        jsr     CHRGET
        jsr     LINGET
        bne     STKRTS
LSTEND: pla
        pla
        lda     LINNUM
        ora     LINNUM+1
        bne     LIST4
        lda     #255
        sta     LINNUM
        sta     LINNUM+1
LIST4:  ldy     #1
        sty     DORES
        lda     [LOWTR],y
        beq     GRODY
        jsr     ISCNTC
        jsr     CRDO
        iny
        lda     [LOWTR],y
        tax
        iny
        lda     [LOWTR],y
        cmp     LINNUM+1
        bne     TSTDUN
        cpx     LINNUM
        beq     TYPLIN
TSTDUN: bcs     GRODY
TYPLIN: sty     LSTPNT
        jsr     LINPRT
        lda     #' '
        ldy     LSTPNT
PLOOP:  jsr     OUTDO
        cmp     #34
        bne     PLOOP1
        com     DORES
PLOOP1: iny
        beq     GRODY
        lda     [LOWTR],y
        bne     QPLOP
        tay
        lda     [LOWTR],y
        tax
        iny
        lda     [LOWTR],y
        stx     LOWTR
        sta     LOWTR+1
        bne     LIST4
GRODY:  jmp     READY
QPLOP:  bpl     PLOOP
        cmp     #PI
        beq     PLOOP
        bit     DORES
        bmi     PLOOP
        sty     LSTPNT
        jsr     TOKEN
        ldy     LSTPNT
        bra     PLOOP1

; Writes the keyword of token A, which is at [LOWTR],LSTPNT.
TOKEN:  jml     [V_LIST]
list_base:
        cmp     #GOTK+1
        bcs     @new
        and     #$7F
        ldx     #0                      ; RESLST
        jmp     WORD
@new:   jmp     TOKENN

; Writes keyword number A of list X: 0 = RESLST, 1 = NEWWORDS.
WORD:   sta     T1
        stz     T1+1
        rep     #$10
        .i16
        cpx     #0
        beq     :+
        ldx     #NEWWORDS - RESLST
:       ldy     T1
        beq     @emit
:       lda     f:RESLST,x
        inx
        asl
        bcc     :-
        dey
        bne     :-
@emit:
        lda     f:RESLST,x
        pha
        and     #$7F
        jsr     OUTDO
        inx
        pla
        bpl     @emit
        sep     #$10
        .i8
        rts

; --- FOR ----------------------------------------------------------------------------
FOR:    lda     #128                    ; no subscripted or integer variables
        sta     SUBFLG
        jsr     LET
        jsr     FNDFOR
        bne     :+
        wide                            ; same loop: it is removed, with the inner ones
        lda     T2
        clc
        adc     #FORSIZ
        sta     RSTACK
        narrow
:       jsr     DATAN                   ; end of the statement
        phy
        lda     #FORSIZ
        jsr     MAKEROOM
        .a16
        .i16
        lda     FORPNT
        sta     a:1,x
        lda     CURLIN
        sta     a:14,x
        sep     #$20
        .a8
        lda     #0                      ; incomplete until the limit is there
        sta     a:0,x
        pla
        rep     #$20
        .a16
        and     #$00FF
        clc
        adc     TXTPTR
        sta     a:16,x
        narrow
        synchk  TOTK
        jsr     CHKNUM
        jsr     FRMNUM
        lda     #9
        jsr     ENTRYFP                 ; limit
        ldwdi   FONE
        jsr     MOVFM
        jsr     CHRGOT
        cmp     #STEPTK
        bne     ONEON
        jsr     CHRGET
        jsr     FRMNUM
ONEON:  jsr     SIGN
        ldy     #8
        sta     (RSTACK),y
        lda     #3                      ; step
        jsr     ENTRYFP
        lda     #FORTK
        ldy     #0
        sta     (RSTACK),y
        rts

; Writes FAC into the top entry of the stack, at distance A.
ENTRYFP: jsr     ENTRYA
        tax
        jmp     MOVMF
; [Y,A] = address at distance A in the top entry of the stack.
ENTRYA: ldy     RSTACK+1
        clc
        adc     RSTACK
        bcc     :+
        iny
:       rts

; --- Main loop ------------------------------------------------------------------------
NEWSTT: jsr     ISCNTC
        ldwd    TXTPTR
        cpy     #BUFPAG
        beq     DIRCON
        stwd    OLDTXT
DIRCON: ldy     #0
        lda     [TXTPTR],y
        bne     MORSTS
        ldy     #2
        lda     [TXTPTR],y
        clc
        jeq     ENDCON
        iny
        lda     [TXTPTR],y
        sta     CURLIN
        iny
        lda     [TXTPTR],y
        sta     CURLIN+1
        tya
        adc     TXTPTR
        sta     TXTPTR
        bcc     GONE
        inc     TXTPTR+1
GONE:   jml     [V_GONE]
gone_base:
        jsr     CHRGET
        jsr     GONE3
        jmp     NEWSTT
MORSTS: cmp     #':'
        beq     GONE
SNERR1: jmp     SNERR

; Executes the statement that starts with A.
GONE3:  beq     ISCRTS
GONE2:  sbc     #ENDTK
        bcc     GLET
        cmp     #SCRATK-ENDTK+1
        bcs     ISTRN
        asl
        tax
        lda     f:STMDSP+1,x
        pha
        lda     f:STMDSP,x
        pha
        jmp     CHRGET
GLET:   jmp     LET
ISTRN:  cmp     #GOTK-ENDTK
        bne     @new
        jsr     CHRGET                  ; "GO TO"
        synchk  TOTK
        jmp     GOTO
@new:   clc
        adc     #ENDTK
        ldx     #N_STMT-1
:       cmp     f:ISTRTK,x
        beq     :+
        dex
        bpl     :-
        bmi     SNERR1
:       txa
        asl
        tax
        lda     f:ISTRDS+1,x
        pha
        lda     f:ISTRDS,x
        pha
        jmp     CHRGET

; --- RESTORE, STOP, END, CONT, RUN ------------------------------------------------------
RESTOR: ldwdi   TXTTAB-1
RESFIN: stwd    DATPTR
ISCRTS: rts

; RUN/STOP stops the program as STOP would.
ISCNTC: lda     f:K_STKEY
        bpl     ISCRTS
        jsl     K_STOP                  ; confirms, and empties the keyboard buffer
        bne     ISCRTS
        lda     #0
        sec
        bra     STOPC
STOP:   bcs     STOPC
END:    clc
STOPC:  bne     ISCRTS
        ldwd    TXTPTR
        ldx     CURLIN+1
        inx
        beq     ENDCON
        stwd    OLDTXT
        ldwd    CURLIN
        stwd    OLDLIN
ENDCON: bcc     GORDY
        write  BRKTXT
        jmp     ERRFIN
GORDY:  jmp     READY
CONT:   bne     ISCRTS
        ldy     OLDTXT+1
        bne     :+
        throw  ERRCN
:       lda     OLDTXT
        stwd    TXTPTR
        ldwd    OLDLIN
        stwd    CURLIN
        rts

RUN:    jeq     RUNC
        jsr     CLEARC
        jsr     GOTO
        jmp     NEWSTT                  ; CLEARC has emptied the stack

; --- GOSUB, GOTO, RETURN ----------------------------------------------------------------
GOSUB:  lda     #GOSUTK
        jsr     SAVEQ
; Targets already found are remembered in a table, whose key is the position of the number
; in the program.
GOTO:   ldy     TXTPTR+1
        cpy     #BUFPAG
        beq     @search
        wide
        lda     TXTPTR
        and     #$003F
        asl
        asl
        tax
        lda     a:CACHE,x
        cmp     TXTPTR
        bne     @new
        lda     a:CACHE+2,x
        sta     TXTPTR
        narrow
        rts
@new:   lda     TXTPTR
        pha
        phx
        narrow
        jsr     @search
        wide
        plx
        pla
        sta     a:CACHE,x
        lda     TXTPTR
        sta     a:CACHE+2,x
        narrow
        rts
@search: jsr     CHRGOT
        jsr     LINGET
        jsr     REMN
        lda     CURLIN+1                ; further on or from the start?
        cmp     LINNUM+1
        bcs     @newline
        rep     #$20
        .a16
        tya
        and     #$00FF
        sec
        adc     TXTPTR
        rep     #$10
        .i16
        tax
        jsr     FNDLNC
        bra     :+
@newline:  .a8
        .i8
        jsr     FNDLIN
:       bcc     USERR
        lda     LOWTR
        sbc     #1
        sta     TXTPTR
        lda     LOWTR+1
        sbc     #0
        sta     TXTPTR+1
GORTS:  rts
USERR:  throw  ERRUS

RETURN: bne     GORTS
        lda     #GOSUTK
        jsr     FINDQ
        beq     :+
        throw  ERRRG
:       jsr     RETURNQ
        jsr     POPQ
; Skips to the end of the statement.
DATA:   jsr     DATAN
ADDON:  tya
        clc
        adc     TXTPTR
        sta     TXTPTR
        bcc     REMRTS
        inc     TXTPTR+1
REMRTS: rts
; Y = distance from the end of the statement (DATAN) or of the line (REMN).
DATAN:  ldx     #':'
        bra     :+
REMN:   ldx     #0
:       stx     CHARAC
        ldy     #0
        sty     ENDCHR
EXCHQT: lda     ENDCHR
        ldx     CHARAC
        sta     CHARAC
        stx     ENDCHR
REMER:  lda     [TXTPTR],y
        beq     REMRTS
        cmp     ENDCHR
        beq     REMRTS
        iny
        cmp     #34
        bne     REMER
        beq     EXCHQT

; Searches the stack for the first GOSUB or DO entry (token in A) and leaves its address in
; T2. Z = 1 if it is there. When looking for a DO it stops at the first GOSUB.
FINDQ:  wide
        and     #$00FF
        sta     T3
        ldx     RSTACK
@entry: lda     a:0,x
        and     #$00FF
        beq     @no
        cmp     T3
        beq     @yes
        cmp     #GOSUTK
        beq     @no
        cmp     #FORTK
        beq     @for
        txa
        clc
        adc     #GOSSIZ
        bra     :+
@for:   txa
        clc
        adc     #FORSIZ
:       tax
        bra     @entry
@yes:   stx     T2
        narrow
        lda     #0
        rts
@no:    narrow
        lda     #1
        rts
; Pops entry T2, GOSUB or DO, and those above it.
POPQ:   wide
        lda     T2
        clc
        adc     #GOSSIZ
        sta     RSTACK
        narrow
        rts

; --- ON ... GOTO ----------------------------------------------------------------------
REM:    jsr     REMN
        bra     ADDON
ONGOTO: jsr     GETBYT
        pha
        cmp     #GOSUTK
        beq     ONGLOP
        cmp     #GOTOTK
        jne     SNERR
ONGLOP: dec     FACLO
        bne     ONGLP1
        pla
        sec
        jmp     GONE2
ONGLP1: jsr     CHRGET
        jsr     LINGET
        cmp     #','
        beq     ONGLOP
        pla
ONGRTS: rts

; Reads a line number into LINNUM. On exit A is the character that follows.
LINGET: ldx     #0
        stx     LINNUM
        stx     LINNUM+1
MORLIN: bcs     ONGRTS
        sbc     #'0'-1
        sta     CHARAC
        lda     LINNUM+1
        sta     INDEX
        cmp     #25                     ; up to 63999
        jcs     SNERR
        lda     LINNUM
        asl
        rol     INDEX
        asl
        rol     INDEX
        adc     LINNUM
        sta     LINNUM
        lda     INDEX
        adc     LINNUM+1
        sta     LINNUM+1
        asl     LINNUM
        rol     LINNUM+1
        lda     LINNUM
        adc     CHARAC
        sta     LINNUM
        bcc     NXTLGC
        inc     LINNUM+1
NXTLGC: jsr     CHRGET
        jmp     MORLIN

; --- LET ------------------------------------------------------------------------------
LET:    jsr     PTRGET
        stwd    FORPNT
        synchk  EQULTK
        lda     INTFLG
        pha
        lda     VALTYP
        pha
        jsr     FRMEVL
        pla
        rol
        jsr     CHKVAL
        bne     COPSTR
        pla
QINTGR: bpl     COPFLT
        jsr     ROUND
        jsr     AYINT
        ldy     #0
        lda     FACMO
        sta     (FORPNT),y
        iny
        lda     FACLO
        sta     (FORPNT),y
        rts
COPFLT: jmp     MOVVF
COPSTR: pla
INPCOM: ldwd    FORPNT                  ; TI$ does not exist: it is the constant ZERO
        cpy     #>ZERO
        bne     GETSPT
        cmp     #<ZERO
        bne     GETSPT
        jsr     FREFAC
        cmp     #6
        bne     FCERR2
        ldy     #0
        sty     FACEXP
        sty     FACSGN
TIMELP: sty     FBUFPT                  ; HHMMSS becomes a number of sixtieths
        jsr     TIMNUM
        jsr     MUL10
        inc     FBUFPT
        ldy     FBUFPT
        jsr     TIMNUM
        jsr     MOVAF
        tax
        beq     NOML6
        inx
        txa
        jsr     FINML6
NOML6:  ldy     FBUFPT
        iny
        cpy     #6
        bne     TIMELP
        jsr     MUL10
        jsr     QINT
        ldx     FACMOH
        rep     #$20
        .a16
        lda     FACMO
        xba
        jsl     K_SETTIM
        sep     #$20
        .a8
        rts
TIMNUM: lda     (INDEX),y
        jsr     QNUM
        bcc     GOTNUM
FCERR2: jmp     FCERR
GOTNUM: sbc     #'0'-1
        jmp     FINLOG
; A temporary result moves to the variable, another variable is copied.
GETSPT: lda     FACLO
        cmp     #>TEMPST
        bne     COPY
        ldwd    FACMO
        stwd    DSCPNT
        jsr     FRETMS
        ldy     #2
:       lda     (DSCPNT),y
        sta     (FORPNT),y
        dey
        bpl     :-
        rts
COPY:   ldy     #0
        lda     (FACMO),y
        jsr     STRINI
        ldwd    DSCPNT
        stwd    STRNG1
        jsr     MOVINS
        ldy     #0
        lda     DSCTMP
        sta     (FORPNT),y
        iny
        lda     DSCTMP+1
        sta     (FORPNT),y
        iny
        lda     DSCTMP+2
        sta     (FORPNT),y
        rts

; --- PRINT ------------------------------------------------------------------------------
STRDON: jsr     STRPRT
NEWCHR: jsr     CHRGOT
PRINT:  bne     PRINTC
        jmp     CRDO
PRINTC: beq     PRTRTS
        cmp     #TABTK
        beq     TABER
        cmp     #SPCTK
        clc
        beq     TABER
        cmp     #','
        beq     COMPRT
        cmp     #';'
        beq     NOTABR
        jsr     FRMEVL
        bit     VALTYP
        bmi     STRDON
        jsr     FOUT
        jsr     STRLIT
        jsr     STRPRT
        jsr     OUTSPC
        bra     NEWCHR
PRTRTS: rts
COMPRT: jsr     COLUMN                  ; to the next zone of 10 columns
        sec
MORCO1: sbc     #CLMWID
        bcs     MORCO1
        eor     #255
        adc     #1
        bra     ASPAC
TABER:  php
        jsr     GTBYTC
        cmp     #')'
        beq     :+
        jmp     SNERR
:       plp
        bcc     XSPAC
        jsr     COLUMN
        sta     T1
        txa
        sec
        sbc     T1
        bcc     NOTABR
ASPAC:  tax
XSPAC:  inx
XSPAC2: dex
        bne     XSPAC1
NOTABR: jsr     CHRGET
        jmp     PRINTC
XSPAC1: jsr     OUTSPC
        bra     XSPAC2

; A = cursor column. Preserves X and Y.
COLUMN:
        phx
        phy
        sec
        jsl     K_PLOT
        tya
        ply
        plx
        rts

; As in V2, after a number the cursor moves one place forward without erasing it. In files a
; space goes there.
OUTSPC: lda     CHANNL
        beq     :+
        lda     #' '
        jmp     OUTDO
:       lda     #29
        jmp     OUTDO

; Writes the text at [Y,A] of the variable bank, ended by a zero.
STROUT: phy
        pha
        rep     #$30
        .a16
        .i16
        pla
        ldx     #BVAR
        jsl     K_STROUT
        narrow
        rts

; Writes the string of the descriptor in FACMO.
STRPRT: jsr     FREFAC
        tax
        ldy     #0
        inx
STRPR2: dex
        beq     PRTRTS
        lda     (INDEX),y
        jsr     OUTDO
        iny
        bra     STRPR2

; --- INPUT, GET, READ -------------------------------------------------------------------
TRMNOK: lda     INPFLG
        beq     DOAGIN
        bmi     GETDTL
        ldy     #255
        bra     STCURL
GETDTL: ldwd    DATLIN                  ; the error is in the line of the DATA
STCURL: stwd    CURLIN
        jmp     SNERR
DOAGIN: lda     CHANNL
        beq     :+
        throw  ERRBD
:       write  TRYAGN
        ldwd    OLDTXT
        stwd    TXTPTR
        rts

GET:    jsr     ERRDIR
        cmp     #'#'
        bne     :+
        jsr     CHRGET
        jsr     INCHANNEL
:       lda     #0
        sta     f:BUFL+1
        ldxyi   BUF+1
        lda     #64
        jsr     INPCO1
        bra     IODONE

INPUTN: jsr     INCHANNEL
        jsr     NOTQTI
IODONE: lda     CHANNL
        beq     IORTS
IORELE: jsl     K_CLRCHN                ; back to keyboard and screen
        stz     CHANNL
IORTS:  rts

INPUT:  cmp     #34
        bne     NOTQTI
        jsr     STRTXT
        synchk  ';'
        jsr     STRPRT
NOTQTI: jsr     ERRDIR
        lda     #','
        sta     f:BUFL-1
GETAGN: jsr     QINLIN
        lda     f:BUFL
        bne     INPCON
        lda     CHANNL
        jeq     DATA                    ; only RETURN: the variables do not change
        jsl     K_READST                ; an empty line of a file is skipped
        and     #64
        beq     GETAGN
        ldxyi   BUF-1
        bra     INPCON
QINLIN: lda     CHANNL
        jne     INLIN
        lda     #'?'
        jsr     OUTDO
        jsr     OUTSPC
        jmp     INLIN

READ:   ldxy    DATPTR
        lda     #$98                    ; bit 7 at 1, bit 6 at 0
        bra     INPCO1
INPCON: lda     #0
INPCO1: sta     INPFLG
        stxy    INPPTR
INLOOP: jsr     PTRGET
        stwd    FORPNT
        ldwd    TXTPTR
        stwd    VARTXT
        ldxy    INPPTR
        stxy    TXTPTR
        jsr     CHRGOT
        bne     DATBK1
        bit     INPFLG
        bvc     QDATA
        ldx     CHANNL
        clc
        jsl     K_GETIN
        bcc     :+
        cpx     #0
        jne     ERRFILE
:       sta     f:BUFL
        ldxyi   BUF-1
        bra     DATBK
QDATA:  bmi     DATLOP
        lda     CHANNL
        bne     :+
        lda     #'?'
        jsr     OUTDO
:       jsr     QINLIN
DATBK:  stxy    TXTPTR
DATBK1: jsr     CHRGET
        bit     VALTYP
        bpl     NUMINS
        bit     INPFLG
        bvc     SETQUT
        ldxyi   BUF                     ; GET takes spaces too
        stxy    TXTPTR
        lda     #0
        sta     CHARAC
        bra     RESETC
SETQUT: sta     CHARAC
        cmp     #34
        beq     NOWGET
        lda     #':'
        sta     CHARAC
        lda     #','
RESETC: clc
NOWGET: sta     ENDCHR
        ldwd    TXTPTR
        adc     #0
        bcc     NOWGE1
        iny
NOWGE1: jsr     STRLT2
        jsr     ST2TXT
        jsr     INPCOM
        bra     STRDN2
NUMINS: jsr     FIN
        lda     INTFLG
        jsr     QINTGR
STRDN2: jsr     CHRGOT
        beq     TRMOK
        cmp     #','
        jne     TRMNOK
TRMOK:  ldwd    TXTPTR
        stwd    INPPTR
        ldwd    VARTXT
        stwd    TXTPTR
        jsr     CHRGOT
        beq     VAREND
        jsr     CHKCOM
        jmp     INLOOP
; Looks for the next DATA.
DATLOP: jsr     DATAN
        iny
        tax
        bne     NOWLIN
        iny
        lda     [TXTPTR],y
        bne     :+
        throw  ERROD
:       iny
        lda     [TXTPTR],y
        sta     DATLIN
        iny
        lda     [TXTPTR],y
        iny
        sta     DATLIN+1
NOWLIN: lda     [TXTPTR],y
        iny
        cmp     #' '
        beq     NOWLIN
        dey
        tax
        jsr     ADDON
        cpx     #DATATK
        bne     DATLOP
        jmp     DATBK1
VAREND: ldwd    INPPTR
        ldx     INPFLG
        bpl     VARY0
        jmp     RESFIN
VARY0:  tax                             ; is there something left that no one asked for?
        lda     f:BUFL,x
        beq     INPRTS
        lda     CHANNL
        bne     INPRTS
        write  EXIGNT
INPRTS: rts

; --- NEXT -------------------------------------------------------------------------------
NEXT:   bne     GETFOR
        ldy     #0
        beq     STXFOR
GETFOR: jsr     PTRGET
STXFOR: stwd    FORPNT
        jsr     FNDFOR
        beq     HAVFOR
        throw  ERRNF
HAVFOR: ldwd    T2                      ; inner loops end here
        stwd    RSTACK
        lda     #3
        jsr     ENTRYA
        jsr     MOVFM
        ldy     #8
        lda     (RSTACK),y
        sta     FACSGN
        ldwd    FORPNT
        jsr     FADD
        jsr     MOVVF
        lda     #9
        jsr     ENTRYA
        jsr     FCOMP
        ldy     #8
        sec
        sbc     (RSTACK),y
        beq     LOOPDN
        wide
        ldx     RSTACK
        lda     a:14,x
        sta     CURLIN
        lda     a:16,x
        sta     TXTPTR
        narrow
        rts
LOOPDN: wide
        lda     RSTACK
        clc
        adc     #FORSIZ
        sta     RSTACK
        narrow
        jsr     CHRGOT
        cmp     #','
        bne     INPRTS
        jsr     CHRGET
        jmp     GETFOR

; --- Expressions ------------------------------------------------------------------------
FRMNUM: jsr     FRMEVL
CHKNUM: clc
        bra     CHKVAL
CHKSTR: sec
CHKVAL: bit     VALTYP
        bmi     DOCSTR
        bcs     CHKERR
CHKOK:  rts
DOCSTR: bcs     CHKOK
CHKERR: throw  ERRTM

FRMEVL: ldx     TXTPTR
        bne     FRMEV1
        dec     TXTPTR+1
FRMEV1: dec     TXTPTR
        ldx     #0
        bra     :+
LPOPER: pha
:       txa
        pha
        jsr     GETSTK
        jsr     EVAL
        clr     OPMASK
TSTOP:  jsr     CHRGOT
LOPREL: sec
        sbc     #GREATK
        bcc     ENDREL
        cmp     #LESSTK-GREATK+1
        bcs     ENDREL
        cmp     #1
        rol
        eor     #1
        eor     OPMASK
        cmp     OPMASK
        bcc     SNERR5
        sta     OPMASK
        jsr     CHRGET
        jmp     LOPREL
ENDREL: ldx     OPMASK
        bne     FINREL
        bcs     QOP
        adc     #GREATK-PLUSTK
        bcc     QOP
        adc     VALTYP
        jeq     CAT
        adc     #255
        sta     INDEX1
        asl
        adc     INDEX1
        tay
QPREC:  pla
        cmp     OPTAB,y
        bcs     QCHNUM
        jsr     CHKNUM
DOPREC: pha
NEGPRC: jsr     DOPRE1
        pla
        ldy     OPPTR
        bpl     QPREC1
        tax
        beq     QOPGO
        bne     PULSTK
FINREL: lsr     VALTYP
        txa
        rol
        ldx     TXTPTR
        bne     FINRE2
        dec     TXTPTR+1
FINRE2: dec     TXTPTR
        ldy     #PTDORL-OPTAB
        sta     OPMASK
        bne     QPREC
QPREC1: cmp     OPTAB,y
        bcs     PULSTK
        bcc     DOPREC
DOPRE1: lda     OPTAB+2,y
        pha
        lda     OPTAB+1,y
        pha
        jsr     PUSHF1
        lda     OPMASK
        jmp     LPOPER
SNERR5: jmp     SNERR
PUSHF1: lda     FACSGN
        ldx     OPTAB,y
        tay
        pla
        sta     INDEX1
        pla
        sta     INDEX1+1
        inc     INDEX1
        bne     :+
        inc     INDEX1+1
:       tya
        pha
        jsr     ROUND
        lda     FACLO
        pha
        lda     FACMO
        pha
        lda     FACMOH
        pha
        lda     FACHO
        pha
        lda     FACEXP
        pha
        jmp     (INDEX1)
QOP:    ldy     #255
        pla
QOPGO:  beq     QOPRTS
QCHNUM: cmp     #100
        beq     UNPSTK
        jsr     CHKNUM
UNPSTK: sty     OPPTR
PULSTK: pla
        lsr
        sta     DOMASK
        pla
        sta     ARGEXP
        pla
        sta     ARGHO
        pla
        sta     ARGMOH
        pla
        sta     ARGMO
        pla
        sta     ARGLO
        pla
        sta     ARGSGN
        eor     FACSGN
        sta     ARISGN
QOPRTS: lda     FACEXP
        rts

; A term: number, variable, function, parentheses.
EVAL:   jml     [V_EVAL]
eval_base:
        clr     VALTYP
EVAL0:  jsr     CHRGET
        bcs     EVAL2
EVAL1:  jmp     FIN
EVAL2:  jsr     ISLETC
        jcs     ISVAR
        cmp     #PI
        bne     QDOT
        ldwdi   PIVAL
        jsr     MOVFM
        jmp     CHRGET
QDOT:   cmp     #'.'
        beq     EVAL1
        cmp     #'$'
        jeq     HEXCONST
        cmp     #MINUTK
        beq     DOMIN
        cmp     #PLUSTK
        beq     EVAL0
        cmp     #34
        bne     EVAL3
STRTXT: ldwd    TXTPTR
        sec
        adc     #0
        bcc     STRTX2
        iny
STRTX2: jsr     STRTXL
        jmp     ST2TXT
EVAL3:  cmp     #NOTTK
        bne     EVAL4
        ldy     #NOTTAB-OPTAB
        bne     GONPRC
NOTOP:  jsr     AYINT
        lda     FACLO
        eor     #255
        tay
        lda     FACMO
        eor     #255
        jmp     GIVAYF
EVAL4:  cmp     #FNTK
        jeq     FNDOER
        cmp     #ONEFUN
        bcc     PARCHK
        jmp     ISFUN
PARCHK: jsr     CHKOPN
        jsr     FRMEVL
CHKCLS: lda     #')'
        bra     SYNCHR
CHKOPN: lda     #'('
        bra     SYNCHR
CHKCOM: lda     #','
; The current character must be A; moves to the next one.
SYNCHR: cmp     [TXTPTR]
        bne     SNERR
        jmp     CHRGET
SNERR:  throw  ERRSN
DOMIN:  ldy     #NEGTAB-OPTAB
GONPRC: pla
        pla
        jmp     NEGPRC

ISVAR:  jsr     PTRGET
ISVRET: stwd    FACMO
        ldx     VALTYP
        beq     GOOO
        ldx     #0
        stx     FACOV
        jsr     ISSPECIAL
        bne     STRRTS
        lda     VARNAM                  ; TI$
        cmp     #'T'
        bne     STRRTS
        lda     VARNAM+1
        cmp     #'I'+128
        bne     STRRTS
        jsr     GETTIM
        sty     TENEXP
        dey
        sty     FBUFPT
        ldy     #6
        sty     DECCNT
        ldy     #FDCEND-FOUTBL
        jsr     FOUTIM
        jmp     TIMSTR
STRRTS: rts
GOOO:   ldx     INTFLG
        bpl     GOOOOO
        ldy     #0
        lda     (FACMO),y
        tax
        iny
        lda     (FACMO),y
        tay
        txa
        jmp     GIVAYF
GOOOOO: jsr     ISSPECIAL
        bne     GOMOVF
        ldwd    VARNAM
        cmp     #'T'
        bne     QSTATV
        cpy     #'I'
        bne     GOMOVF
        jsr     GETTIM
        tya
        ldx     #160
        sec
        jmp     FLOATB
QSTATV: cmp     #'S'                    ; ST, the status of the last read or write
        bne     GOMOVF
        cpy     #'T'
        bne     GOMOVF
        jsl     K_READST
        jmp     FLOAT
GOMOVF: ldwd    FACMO
        jmp     MOVFM
; Z = 1 if the variable just looked up does not exist, like TI, TI$ and ST.
ISSPECIAL:
        lda     FACMO
        cmp     #<ZERO
        bne     :+
        lda     FACLO
        cmp     #>ZERO
:       rts
; Clock in FAC, from FACHO to FACLO. Y = 0.
GETTIM: jsl     K_RDTIM
        stx     FACMOH
        sta     FACLO
        xba
        sta     FACMO
        ldy     #0
        sty     FACHO
        rts

; Functions. The first ones have one argument, LEFT$, RIGHT$ and MID$ more.
ISFUN:  cmp     #GOTK
        jcs     FUNZN
        sec
        sbc     #ONEFUN
        asl
        pha
        tax
        jsr     CHRGET
        cpx     #2*(LASNUM-ONEFUN)+1
        bcc     OKNORM
        jsr     CHKOPN
        jsr     FRMEVL
        jsr     CHKCOM
        jsr     CHKSTR
        pla
        tax
        pshwd   FACMO
        txa
        pha
        jsr     GETBYT
        pla
        tay
        txa
        pha
        tyx
        bra     FINGO
OKNORM: jsr     PARCHK
        plx
FINGO:  jsr     (FUNDSP-ROM_BASE,x)    ; offset within bank $80, see ROM_BASE in c24.cfg
        jmp     CHKNUM                  ; functions that give strings do not return here

OROP:   ldy     #255
        bra     :+
ANDOP:  ldy     #0
:       sty     COUNT
        jsr     AYINT
        lda     FACMO
        eor     COUNT
        sta     INTEGR
        lda     FACLO
        eor     COUNT
        sta     INTEGR+1
        jsr     MOVFA
        jsr     AYINT
        lda     FACLO
        eor     COUNT
        and     INTEGR+1
        eor     COUNT
        tay
        lda     FACMO
        eor     COUNT
        and     INTEGR
        eor     COUNT
        jmp     GIVAYF

DOREL:  jsr     CHKVAL
        bcs     STRCMP
        lda     ARGSGN
        ora     #127
        and     ARGHO
        sta     ARGHO
        ; FCOMP reads from the variable bank: the operand must be copied there
        ldx     #4
:       lda     ARGEXP,x
        sta     a:TEMPF1,x
        dex
        bpl     :-
        ldwdi   TEMPF1
        jsr     FCOMP
        tax
        jmp     QCOMP
STRCMP: clr     VALTYP
        dec     OPMASK
        jsr     FREFAC
        sta     DSCTMP
        stxy    DSCTMP+1
        ldwd    ARGMO
        jsr     FRETMP
        stxy    ARGMO
        tax
        sec
        sbc     DSCTMP
        beq     STASGN
        lda     #1
        bcc     STASGN
        ldx     DSCTMP
        lda     #255
STASGN: sta     FACSGN
        ldy     #255
        inx
NXTCMP: iny
        dex
        bne     GETCMP
        ldx     FACSGN
QCOMP:  bmi     DOCMP
        clc
        bcc     DOCMP
GETCMP: lda     (ARGMO),y
        cmp     (DSCTMP+1),y
        beq     NXTCMP
        ldx     #255
        bcs     DOCMP
        ldx     #1
DOCMP:  inx
        txa
        rol
        and     DOMASK
        beq     GOFLOT
        lda     #255
GOFLOT: jmp     FLOAT

; --- DIM and variable lookup --------------------------------------------------------------
DIM3:   jsr     CHKCOM
DIM:    tax
        jsr     PTRGT1
        jsr     CHRGOT
        bne     DIM3
        rts

; Reads the name of a variable and finds or creates its place: [Y,A] = VARPNT.
PTRGET: ldx     #0
        jsr     CHRGOT
PTRGT1: stx     DIMFLG
PTRGT2: sta     VARNAM
        jsr     CHRGOT
        jsr     ISLETC
        bcs     PTRGT3
INTERR: jmp     SNERR
PTRGT3: ldx     #0
        stx     VALTYP
        stx     INTFLG
        jsr     CHRGET
        bcc     ISSEC
        jsr     ISLETC
        bcc     NOSEC
ISSEC:  tax
EATEM:  jsr     CHRGET
        bcc     EATEM
        jsr     ISLETC
        bcs     EATEM
NOSEC:  cmp     #'$'
        bne     NOTSTR
        lda     #255
        sta     VALTYP
        bne     TURNON
NOTSTR: cmp     #'%'
        bne     STRNAM
        lda     SUBFLG
        bne     INTERR
        lda     #128
        sta     INTFLG
        ora     VARNAM
        sta     VARNAM
TURNON: txa
        ora     #128
        tax
        jsr     CHRGET
STRNAM: stx     VARNAM+1
        sec
        ora     SUBFLG
        sbc     #'('
        jeq     ISARY
        stz     SUBFLG
        wide
        ldx     #VARTAB
        lda     VARNAM
:       cpx     ARYTAB
        beq     NOTFNS
        cmp     a:0,x
        beq     FINPTR
        inx
        inx
        inx
        inx
        inx
        inx
        inx
        bra     :-
FINPTR: inx
        inx
        stx     VARPNT
        narrow
        ldwd    VARPNT
        rts

; C = 1 if A is a letter.
ISLETC: cmp     #'A'
        bcc     ISLRTS
        sbc     #'Z'+1
        sec
        sbc     #256-'Z'-1
ISLRTS: rts

; The variable is not there. In an expression it is zero, without creating it.
NOTFNS: .a16
        .i16
        lda     1,s                     ; who called?
        cmp     #.loword(ISVRET-1)
        narrow
        bne     NOTEVL
LDZR:   ldwdi   ZERO
        rts
NOTEVL: ldwd    VARNAM
        cmp     #'T'
        bne     QSTAVR
        cpy     #'I'+128
        beq     LDZR
        cpy     #'I'
        bne     VAROK
GOBADV: jmp     SNERR
QSTAVR: cmp     #'S'
        bne     VAROK
        cpy     #'T'
        beq     GOBADV
VAROK:  wide                            ; 7 more bytes, moving the arrays
        lda     STREND
        clc
        adc     #7
        narrow
        jcs     OMERR
        pha
        xba
        tay
        pla
        jsr     REASON
        wide
        lda     STREND
        sec
        sbc     ARYTAB
        beq     :+
        dec
        ldx     STREND
        dex
        pha
        txa
        clc
        adc     #7
        tay
        pla
        mvp     #BVAR, #BVAR
:       lda     STREND
        clc
        adc     #7
        sta     STREND
        ldx     ARYTAB
        txa
        clc
        adc     #7
        sta     ARYTAB
        lda     VARNAM
        sta     a:0,x
        stz     a:2,x
        stz     a:4,x
        stz     a:5,x
        jmp     FINPTR
        .a8
        .i8

; --- Arrays ---------------------------------------------------------------------------
; Name (2), length (2), number of dimensions (1), dimensions (2 each, high byte
; first), values.
FMAPTR: lda     COUNT
        asl
        adc     #5
        adc     LOWTR
        ldy     LOWTR+1
        bcc     JSRGM
        iny
JSRGM:  stwd    ARYPNT
        rts

INTIDX: jsr     CHRGET
        jsr     FRMEVL
POSINT: jsr     CHKNUM
        lda     FACSGN
        bmi     NONONO
AYINT:  lda     FACEXP
        cmp     #144
        bcc     QINTGO
        ldwdi   N32768
        jsr     FCOMP
NONONO: jne     FCERR
QINTGO: jmp     QINT

ISARY:  lda     DIMFLG
        ora     INTFLG
        pha
        lda     VALTYP
        pha
        ldy     #0
INDLOP: tya
        pha
        pshwd   VARNAM
        jsr     INTIDX
        pulwd   VARNAM
        pla
        tay
        lda     2,s                     ; the subscript goes below DIMFLG and VALTYP
        pha
        lda     2,s
        pha
        lda     INDEX_
        sta     4,s
        lda     INDEX_+1
        sta     3,s
        iny
        jsr     CHRGOT
        cmp     #','
        beq     INDLOP
        sty     COUNT
        jsr     CHKCLS
        pla
        sta     VALTYP
        pla
        sta     INTFLG
        and     #127
        sta     DIMFLG
        ldx     ARYTAB
        lda     ARYTAB+1
LOPFDA: stx     LOWTR
        sta     LOWTR+1
        cmp     STREND+1
        bne     LOPFDV
        cpx     STREND
        beq     NOTFDD
LOPFDV: ldy     #0
        lda     (LOWTR),y
        iny
        cmp     VARNAM
        bne     NMARY1
        lda     VARNAM+1
        cmp     (LOWTR),y
        beq     GOTARY
NMARY1: iny
        lda     (LOWTR),y
        clc
        adc     LOWTR
        tax
        iny
        lda     (LOWTR),y
        adc     LOWTR+1
        bcc     LOPFDA
BSERR:  throw  ERRBS
FCERR:  throw  ERRFC
GOTARY: ldx     #ERRDD
        lda     DIMFLG
        beq     :+
        jmp     ERROR
:       jsr     FMAPTR
        lda     COUNT
        ldy     #4
        cmp     (LOWTR),y
        bne     BSERR
        jmp     GETDEF
NOTFDD: jsr     FMAPTR
        jsr     REASON
        lda     #0
        tay
        sta     CURTOL+1
        ldx     #5
        lda     VARNAM
        sta     (LOWTR),y
        bpl     NOTFLT
        dex
NOTFLT: iny
        lda     VARNAM+1
        sta     (LOWTR),y
        bpl     STOMLT
        dex
        dex
STOMLT: stx     CURTOL
        lda     COUNT
        iny
        iny
        iny
        sta     (LOWTR),y
LOPPTA: ldx     #11
        lda     #0
        bit     DIMFLG
        bvc     NOTDIM
        pla
        clc
        adc     #1
        tax
        pla
        adc     #0
NOTDIM: iny
        sta     (LOWTR),y
        iny
        txa
        sta     (LOWTR),y
        jsr     UMULT
        stx     CURTOL
        sta     CURTOL+1
        ldy     INDEX
        dec     COUNT
        bne     LOPPTA
        adc     ARYPNT+1
        jcs     OMERR
        sta     ARYPNT+1
        tay
        txa
        adc     ARYPNT
        bcc     GREASE
        iny
        jeq     OMERR
GREASE: jsr     REASON
        stwd    STREND
        lda     #0
        inc     CURTOL+1
        ldy     CURTOL
        beq     DECCUR
ZERITA: dey
        sta     (ARYPNT),y
        bne     ZERITA
DECCUR: dec     ARYPNT+1
        dec     CURTOL+1
        bne     ZERITA
        inc     ARYPNT+1
        sec
        lda     STREND
        sbc     LOWTR
        ldy     #2
        sta     (LOWTR),y
        lda     STREND+1
        iny
        sbc     LOWTR+1
        sta     (LOWTR),y
        lda     DIMFLG
        bne     DIMRTS
        iny
GETDEF: lda     (LOWTR),y
        sta     COUNT
        lda     #0
        sta     CURTOL
INLPNM: sta     CURTOL+1
        iny
        pla
        tax
        sta     INDEX_
        pla
        sta     INDEX_+1
        cmp     (LOWTR),y
        bcc     INLPN2
        bne     BSERR7
        iny
        txa
        cmp     (LOWTR),y
        bcc     INLPN1
BSERR7: jmp     BSERR
INLPN2: iny
INLPN1: lda     CURTOL+1
        ora     CURTOL
        clc
        beq     ADDIND
        jsr     UMULT
        txa
        adc     INDEX_
        tax
        tya
        ldy     INDEX1
ADDIND: adc     INDEX_+1
        stx     CURTOL
        dec     COUNT
        bne     INLPNM
        sta     CURTOL+1
        ldx     #5
        lda     VARNAM
        bpl     NOTFL1
        dex
NOTFL1: lda     VARNAM+1
        bpl     STOML1
        dex
        dex
STOML1: stx     ADDEND
        lda     #0
        jsr     UMULTD
        txa
        adc     ARYPNT
        sta     VARPNT
        tya
        adc     ARYPNT+1
        sta     VARPNT+1
        tay
        lda     VARPNT
DIMRTS: rts

; [X,A] = [X,Y] = CURTOL * (LOWTR),Y with 16 bits, unsigned. On exit C = 0.
UMULT:  sty     INDEX
        lda     (LOWTR),y
        sta     ADDEND
        dey
        lda     (LOWTR),y
UMULTD: sta     ADDEND+1
        wide
        lda     #0
        bra     @bit
@loop:  asl     ADDEND
        bcs     @too_much
@bit:   lsr     CURTOL
        bcc     :+
        clc
        adc     ADDEND
        bcs     @too_much
:       ldx     CURTOL
        bne     @loop
        narrow
        tax
        xba
        tay
        clc
        rts
@too_much:
        narrow
        jmp     OMERR

; --- FRE, POS, integers --------------------------------------------------------------------
; Unlike V2, FRE never gives a negative number.
FRE:    lda     VALTYP
        beq     NOFREF
        jsr     FREFAC
NOFREF: jsr     GARBA2
        sec
        lda     FRETOP
        sbc     STREND
        tay
        lda     FRETOP+1
        sbc     STREND+1
        ldx     #0
        stx     VALTYP
        stwd    FACHO
        ldx     #144
        sec
        jmp     FLOATC
GIVAYF: ldx     #0
        stx     VALTYP
        stwd    FACHO
        ldx     #144
        jmp     FLOATS
POS:    jsr     COLUMN
        tay
SNGFLT: lda     #0
        beq     GIVAYF

; --- DEF FN ---------------------------------------------------------------------------------
ERRDIR: ldx     CURLIN+1
        inx
        bne     DIMRTS
        throw  ERRID
ERRGUF: throw  ERRUF
DEF:    jsr     GETFNM
        jsr     ERRDIR
        jsr     CHKOPN
        lda     #128
        sta     SUBFLG
        jsr     PTRGET
        jsr     CHKNUM
        jsr     CHKCLS
        synchk  EQULTK
        pha
        pshwd   VARPNT
        pshwd   TXTPTR
        jsr     DATA
        jmp     DEFFIN
GETFNM: synchk  FNTK
        ora     #128
        sta     SUBFLG
        jsr     PTRGT2
        stwd    DEFPNT
        jmp     CHKNUM
FNDOER: jsr     GETFNM
        pshwd   DEFPNT
        jsr     PARCHK
        jsr     CHKNUM
        pulwd   DEFPNT
        ldy     #2
        lda     (DEFPNT),y
        sta     VARPNT
        tax
        iny
        lda     (DEFPNT),y
        beq     ERRGUF
        sta     VARPNT+1
        iny
DEFSTF: lda     (VARPNT),y
        pha
        dey
        bpl     DEFSTF
        ldy     VARPNT+1
        jsr     MOVMF
        pshwd   TXTPTR
        lda     (DEFPNT),y
        sta     TXTPTR
        iny
        lda     (DEFPNT),y
        sta     TXTPTR+1
        pshwd   VARPNT
        jsr     FRMNUM
        pulwd   DEFPNT
        jsr     CHRGOT
        jne     SNERR
        pulwd   TXTPTR
DEFFIN: ldy     #0
:       pla
        sta     (DEFPNT),y
        iny
        cpy     #5
        bne     :-
        rts

; --- Strings ----------------------------------------------------------------------------------
STR:    jsr     CHKNUM
        ldy     #0
        jsr     FOUTC
        pla
        pla
TIMSTR: ldwdi   LOFBUF
; Makes a string from the text at [Y,A]. STRLIT reads it from the variable bank and is for
; converted numbers; STRTXL and STRLT2 read it from the program. The text ends with a zero
; or with CHARAC or ENDCHR. STRNG2 points to what follows.
STRLIT: ldx     #BVAR
        bra     :+
STRTXL: ldx     #BPRG
:       stx     LITPTR+2
        ldx     #34
        stx     CHARAC
        stx     ENDCHR
        bra     :+
STRLT2: ldx     #BPRG
        stx     LITPTR+2
:
STRCOP: stwd    LITPTR
        ldy     #255
STRGET: iny
        lda     [LITPTR],y
        beq     STRFI1
        cmp     CHARAC
        beq     STRFIN
        cmp     ENDCHR
        bne     STRGET
STRFIN: cmp     #34
        beq     STRFI2
STRFI1: clc
STRFI2: phy
        tya
        adc     LITPTR
        sta     STRNG2
        ldx     LITPTR+1
        bcc     :+
        inx
:       stx     STRNG2+1
        pla
        jsr     STRSPA
        tay
        beq     PUTNEW
:       dey
        lda     [LITPTR],y
        sta     (FRESPC),y
        tya
        bne     :-
; Puts DSCTMP among the temporary descriptors: it is the result, of string type.
PUTNEW: ldx     TEMPPT
        cpx     #<(TEMPST+STRSIZ*NUMTMP)
        bne     PUTNW1
        throw  ERRST
PUTNW1: lda     DSCTMP
        sta     a:PAGTMP,x
        lda     DSCTMP+1
        sta     a:PAGTMP+1,x
        lda     DSCTMP+2
        sta     a:PAGTMP+2,x
        ldy     #>TEMPST
        stxy    FACMO
        ldy     #0
        sty     FACOV
        dey
        sty     VALTYP
        stx     LASTPT
        inx
        inx
        inx
        stx     TEMPPT
        rts

STRINI: ldxy    FACMO
        stxy    DSCPNT
STRSPA: jsr     GETSPA
        stxy    DSCTMP+1
        sta     DSCTMP
        rts

; Room for A characters: [Y,X] = FRESPC. Preserves A.
GETSPA: lsr     GARBFL
TRYAG2: pha
        eor     #255
        sec
        adc     FRETOP
        ldy     FRETOP+1
        bcs     TRYAG3
        dey
TRYAG3: cpy     STREND+1
        bcc     GARBAG
        bne     STRFRE
        cmp     STREND
        bcc     GARBAG
STRFRE: stwd    FRETOP
        stwd    FRESPC
        tax
        pla
        rts
GARBAG: lda     GARBFL
        jmi     OMERR
        jsr     GARBA2
        lda     #128
        sta     GARBFL
        pla
        bra     TRYAG2

CAT:    lda     FACLO
        pha
        lda     FACMO
        pha
        jsr     EVAL
        jsr     CHKSTR
        pla
        sta     STRNG1
        pla
        sta     STRNG1+1
        ldy     #0
        lda     (STRNG1),y
        clc
        adc     (FACMO),y
        bcc     SIZEOK
        throw  ERRLS
SIZEOK: jsr     STRINI
        jsr     MOVINS
        ldwd    DSCPNT
        jsr     FRETMP
        jsr     MOVDO
        ldwd    STRNG1
        jsr     FRETMP
        jsr     PUTNEW
        jmp     TSTOP
MOVINS: ldy     #0
        lda     (STRNG1),y
        pha
        iny
        lda     (STRNG1),y
        tax
        iny
        lda     (STRNG1),y
        tay
        pla
        stxy    INDEX
MOVDO:  tay
        beq     MVDONE
        pha
MOVLP:  dey
        lda     (INDEX),y
        sta     (FRESPC),y
        tya
        bne     MOVLP
        pla
MVDONE: clc
        adc     FRESPC
        sta     FRESPC
        bcc     :+
        inc     FRESPC+1
:       rts

; Frees the string of the descriptor: A = length, [Y,X] = INDEX = address.
FRESTR: jsr     CHKSTR
FREFAC: ldwd    FACMO
FRETMP: stwd    INDEX
        jsr     FRETMS
        php
        ldy     #0
        lda     (INDEX),y
        pha
        iny
        lda     (INDEX),y
        tax
        iny
        lda     (INDEX),y
        tay
        pla
        plp
        bne     FRETRT
        cpy     FRETOP+1
        bne     FRETRT
        cpx     FRETOP
        bne     FRETRT
        pha
        clc
        adc     FRETOP
        sta     FRETOP
        bcc     FREPLA
        inc     FRETOP+1
FREPLA: pla
FRETRT: stxy    INDEX
        rts
FRETMS: cpy     LASTPT+1
        bne     FRERTS
        cmp     LASTPT
        bne     FRERTS
        sta     TEMPPT
        sbc     #STRSIZ
        sta     LASTPT
        ldy     #0
FRERTS: rts

CHR:    jsr     CONINT
        txa
        pha
        lda     #1
        jsr     STRSPA
        pla
        ldy     #0
        sta     (DSCTMP+1),y
        pla
        pla
        jmp     PUTNEW
LEFT:   jsr     PREAM
        cmp     (DSCPNT),y
        tya
RLEFT:  bcc     RLEFT1
        lda     (DSCPNT),y
        tax
        tya
RLEFT1: pha
RLEFT2: txa
RLEFT3: pha
        jsr     STRSPA
        ldwd    DSCPNT
        jsr     FRETMP
        pla
        tay
        pla
        clc
        adc     INDEX
        sta     INDEX
        bcc     :+
        inc     INDEX+1
:       tya
        jsr     MOVDO
        jmp     PUTNEW
RIGHT:  jsr     PREAM
        clc
        sbc     (DSCPNT),y
        eor     #255
        jmp     RLEFT
MID:    lda     #255
        sta     FACLO
        jsr     CHRGOT
        cmp     #')'
        beq     MID2
        jsr     CHKCOM
        jsr     GETBYT
MID2:   jsr     PREAM
        beq     GOFUC
        dex
        txa
        pha
        clc
        ldx     #0
        sbc     (DSCPNT),y
        bcs     RLEFT2
        eor     #255
        cmp     FACLO
        bcc     RLEFT3
        lda     FACLO
        bcs     RLEFT3
; Parameters shared by LEFT$, RIGHT$ and MID$.
PREAM:  jsr     CHKCLS
        pla
        tay
        pla
        sta     TMPRET
        pla
        pla
        pla
        tax
        pulwd   DSCPNT
        lda     TMPRET
        pha
        phy
        ldy     #0
        txa
        rts
LEN:    jsr     LEN1
        jmp     SNGFLT
LEN1:   jsr     FRESTR
        ldx     #0
        stx     VALTYP
        tay
        rts
ASC:    jsr     LEN1
        beq     GOFUC
        ldy     #0
        lda     (INDEX1),y
        tay
        jmp     SNGFLT
GOFUC:  jmp     FCERR
GTBYTC: jsr     CHRGET
GETBYT: jsr     FRMNUM
CONINT: jsr     POSINT
        ldx     FACMO
        bne     GOFUC
        ldx     FACLO
        jmp     CHRGOT
; VAL reads the string as if it were program text, in its own bank.
VAL:    jsr     LEN1
        jeq     ZEROFC
        ldxy    TXTPTR
        stxy    STRNG2
        ldx     INDEX1
        stx     TXTPTR
        clc
        adc     INDEX1
        sta     INDEX2
        ldx     INDEX1+1
        stx     TXTPTR+1
        bcc     :+
        inx
:       stx     INDEX2+1
        ldy     #0
        lda     (INDEX2),y
        pha
        lda     #0
        sta     (INDEX2),y
        lda     #BVAR
        sta     TXTPTR+2
        jsr     CHRGOT
        jsr     FIN
        lda     #BPRG
        sta     TXTPTR+2
        pla
        ldy     #0
        sta     (INDEX2),y
ST2TXT: ldxy    STRNG2
        stxy    TXTPTR
        rts

; --- PEEK, POKE, WAIT, SYS, USR -----------------------------------------------------------------
GETNUM: jsr     FRMNUM
        jsr     GETADR
COMBYT: jsr     CHKCOM
        jmp     GETBYT
; FAC in POKER, from 0 to 16777215.
GETADR: lda     FACSGN
        jmi     FCERR
        lda     FACEXP
        cmp     #$99
        jcs     FCERR
        jsr     QINT
        lda     FACLO
        sta     POKER
        lda     FACMO
        sta     POKER+1
        lda     FACMOH
        sta     POKER+2
        rts
PEEK:   lda     POKER+2
        pha
        pshwd   POKER
        jsr     GETADR
        lda     [POKER]
        tay
        pulwd   POKER
        pla
        sta     POKER+2
        jmp     SNGFLT
POKE:   jsr     GETNUM
        txa
        sta     [POKER]
        rts
FNWAIT: jsr     GETNUM
        stx     ANDMSK
        ldx     #0
        jsr     CHRGOT
        beq     :+
        jsr     COMBYT
:       stx     EORMSK
WAITER: lda     [POKER]
        eor     EORMSK
        and     ANDMSK
        beq     WAITER
        rts
; The machine language program starts in native mode, with 16 bits, with direct page and data
; bank 0. It returns with RTL.
SYS:    jsr     FRMNUM
        jsr     GETADR
        lda     #0
        pha
        plb
        phk
        pea     @go_back-1
        wide
        lda     #0
        jml     [POKER]
@go_back: rep     #$38
        .a16
        .i16
        lda     #0
        tcd
        narrow
        lda     #BVAR
        pha
        plb
        rts
; USR goes through its vector, with the argument in FAC. It returns with RTL.
USR:    phk
        pea     @go_back-1
        jml     [V_USR]
@go_back: rts
usr_base:
        jmp     FCERR

        .include "additions.s"
        .include "floats.s"
