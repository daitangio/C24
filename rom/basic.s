; BASIC 2.5 del C24: l'interprete.
;
; Deriva da m6502.asm, il BASIC 1.1 per 6502 di Microsoft, con licenza MIT (vedi
; LICENZA-Microsoft-BASIC.txt in questa cartella).
;   https://github.com/microsoft/BASIC-M6502, commit 7460af2c03ae19c0e60ff327489229d2005b9357
; Le etichette in maiuscolo sono quelle dell'originale, nella versione Commodore:
; il comportamento è quello del V2. Cambiano:
;   - la memoria: programma nel banco $02, variabili e stringhe nel banco $03;
;   - FOR, GOSUB e DO, che usano una pila a parte e non lo stack della CPU;
;   - le stringhe scritte nel programma, sempre copiate nel banco delle variabili;
;   - ingresso e uscita, che passano dal Kernal del C24;
;   - la modifica del programma e le ricerche, riscritte a 16 bit.
; Le parole nuove sono in nuove.s, i numeri reali in reali.s.
;
; Il BASIC gira nel banco $80 in modo nativo, con registri a 8 bit, pagina
; diretta 0 e banco dati $03.

        .p816
        .smart  off
        .include "dati/kernal.inc"
        .include "dati/basic.inc"
        .import __TABELLE_LOAD__, __TABELLE_RUN__, __TABELLE_SIZE__
        .export error_base, main_base, crunch_base, lista_base, gone_base, eval_base, usr_base

.macro voce_basic nome, routine
        .assert * = nome, lderror, "voce fuori posto nella jump table del BASIC"
        jml     routine
.endmacro
        .segment "BASIC"
; Jump table: 16 voci da 4 byte. Le prime due servono al Kernal, le altre alle
; cartucce (vedi nuove.s). Si chiamano con JSL.
        voce_basic B_COLD, freddo
        voce_basic B_WARM, caldo
        voce_basic B_EXTEND, EXTEND
        voce_basic B_CHRGET, x_chrget
        voce_basic B_CHRGOT, x_chrgot
        voce_basic B_FRMEVL, x_frmevl
        voce_basic B_FRMNUM, x_frmnum
        voce_basic B_GETBYT, x_getbyt
        voce_basic B_GETADR, x_getadr
        voce_basic B_SYNCHR, x_synchr
        voce_basic B_PTRGET, x_ptrget
        voce_basic B_GETSTR, x_getstr
        voce_basic B_PUTNUM, x_putnum
        voce_basic B_PUTSTR, x_putstr
        voce_basic B_ERROR, x_error
        .res    (16 - N_VOCI_BASIC) * 4, $FF

        .include "basic-dati.s"

; --- Avvio --------------------------------------------------------------------
; Il Kernal arriva qui in modo nativo, a 16 bit.
freddo:
        rep     #$38
        .a16
        .i16
        ldx     #PILA
        txs
        lda     #0
        tcd
        lda     #.loword(__TABELLE_SIZE__ - 1)
        ldx     #.loword(__TABELLE_LOAD__)
        ldy     #.loword(__TABELLE_RUN__)
        mvn     #^__TABELLE_LOAD__, #BVAR  ; il banco dati diventa quello delle variabili
        stretto
        ldx     #<FINE_ZERO - 1
:       stz     0,x
        dex
        bpl     :-
        jsr     banchi
        lda     #>TEMPST
        sta     LASTPT+1
        ldx     #4                      ; primo numero di RND, come nel V2
:       lda     f:seme,x
        sta     a:RNDX,x
        dex
        bpl     :-
        jsr     SCRTCH
        scrivi  TITOLO
        lda     #>(TXTMAX - TXTTAB)
        ldx     #<(TXTMAX - TXTTAB)
        jsr     LINPRT
        scrivi  LIBERI
        lda     #>(MEMSIZ - VARTAB)
        ldx     #<(MEMSIZ - VARTAB)
        jsr     LINPRT
        scrivi  LIBER2
        jmp     READY

seme:   .byte   128, 79, 199, 82, 88

; Dopo STOP + RESTORE o BRK: programma e variabili restano.
caldo:
        rep     #$38
        .a16
        .i16
        ldx     #PILA
        txs
        lda     #0
        tcd
        stretto
        jsr     banchi
        jsr     STKINI
        jmp     READY

; Rimette banco dati e banchi dei puntatori a 24 bit.
banchi:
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

; --- Lettura del testo ----------------------------------------------------------
; CHRGET avanza e legge, CHRGOT rilegge. Saltano gli spazi. C = 0 se è una cifra,
; Z = 1 se è ":" o la fine della riga.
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

; --- Pila di FOR, GOSUB e DO ------------------------------------------------------
; Le voci cominciano con il loro token:
;   FOR    variabile (2), passo (5), segno (1), limite (5), riga (2), testo (2)
;   GOSUB  riga (2), testo (2)
;   DO     riga (2), testo (2)
; In fondo c'è uno zero.

; Cerca il FOR della variabile FORPNT, o il primo se il suo byte alto è zero, e
; lascia l'indirizzo in T2. Z = 1 se c'è. I DO incontrati si saltano.
FNDFOR: largo
        ldx     RPILA
@voce:  lda     a:0,x
        and     #$00FF
        cmp     #DOTK
        beq     @do
        cmp     #FORTK
        bne     @fine
        lda     FORPNT
        and     #$FF00
        bne     :+
        lda     a:1,x
        sta     FORPNT
:       lda     a:1,x
        cmp     FORPNT
        beq     @fine
        txa
        clc
        adc     #FORSIZ
        tax
        bra     @voce
@do:    txa
        clc
        adc     #GOSSIZ
        tax
        bra     @voce
@fine:  stx     T2                      ; Z viene dal confronto
        stretto
        rts

; Fa posto a una voce di A byte. In uscita X (16 bit) = RPILA; registri a 16 bit.
POSTO:  .a8
        .i8
        largo
        and     #$00FF
        sta     T1
        lda     RPILA
        sec
        sbc     T1
        cmp     #RFONDO
        bcc     @pieno
        sta     RPILA
        tax
        rts
@pieno: stretto
        errore  ERROM

; Mette sulla pila GOSUB o DO (token in A), con la posizione attuale.
SALVAQ: .a8
        .i8
        pha
        lda     #GOSSIZ
        jsr     POSTO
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
        stretto
        rts

; Torna alla posizione salvata nella voce T2.
TORNAQ: largo
        ldx     T2
        lda     a:1,x
        sta     CURLIN
        lda     a:3,x
        sta     TXTPTR
        stretto
        rts

; Controlla che lo stack della CPU basti per un altro livello di espressione.
GETSTK: rep     #$20
        .a16
        tsc
        cmp     #PILAMIN
        sep     #$20
        .a8
        bcc     OMERR
        rts

; Controlla che [Y,A] stia sotto le stringhe, facendo pulizia se serve.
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

; --- Errori e modo diretto --------------------------------------------------------
OMERR:  ldx     #ERROM
ERROR:  jml     [V_ERROR]
error_base:
        stretto
        phx
        jsr     banchi
        jsr     IORELE                  ; il messaggio va sullo schermo
        jsr     CRDO
        lda     #'?'
        jsr     OUTDO
        plx
        jsr     MESSAG
        jsr     STKINI
        scrivi  ERR
ERRFIN: ldy     CURLIN+1
        iny
        beq     READY
        jsr     INPRT
READY:  largo
        ldx     #PILA
        txs
        stretto
        scrivi  REDDY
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
        jsr     RIGA
        jmp     MAIN

; Scrive il messaggio numero X.
MESSAG: txa
        largo
        and     #$00FF
        tay
        ldx     #0
        sep     #$20
        .a8
@prima: dey
        beq     @questo
:       lda     f:ERRTAB,x
        inx
        asl
        bcc     :-
        bra     @prima
@questo:
        lda     f:ERRTAB,x
        pha
        and     #$7F
        jsr     OUTDO
        inx
        pla
        bpl     @questo
        stretto
        rts

; Inserisce, sostituisce o toglie la riga LINNUM. Il testo è in BUF, COUNT è la
; lunghezza della riga con collegamento e numero.
RIGA:   jsr     FNDLIN
        bcc     @inserisci
        largo                           ; toglie quella che c'è
        lda     [LOWTR]                 ; inizio della successiva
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
        stretto
@inserisci:
        lda     f:BUFL
        beq     @fine
        largo
        lda     COUNT
        and     #$00FF
        sta     T1
        clc
        adc     TXTEND
        bcs     @piena
        cmp     #TXTMAX
        bcs     @piena
        sta     T2
        lda     TXTEND                  ; apre il posto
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
        lda     #$0101                  ; collegamento provvisorio, non zero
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
        stretto
@fine:  jsr     LNKPRG
        jmp     RUNC
@piena: stretto
        jmp     OMERR

; Rifà i collegamenti tra le righe, da cui si ricava anche la fine.
LNKPRG: largo
        ldx     #TXTTAB
@riga:  stx     LOWTR
        lda     f:BASE,x
        and     #$FF00
        beq     @fine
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
        bra     @riga
@fine:  inx
        inx
        stx     TXTEND
        stretto
        rts

; Legge una riga in BUF. Rende [Y,X] = BUF - 1, da dare a TXTPTR.
INLIN:  ldx     #0
@uno:   jsl     K_CHRIN
        jcs     ERRFILE
        cmp     #13
        beq     @fine
        cpx     #BUFLEN
        bcs     @lunga
        sta     f:BUFL,x
        inx
        bra     @uno
@lunga: lda     CHANNL
        beq     @uno
        errore  ERRLS
@fine:  lda     #0
        sta     f:BUFL,x
        ldxyi   BUF-1
        lda     CHANNL
        bne     CRRTS
CRDO:   lda     #13
        bit     CHANNL                  ; da 128 in su anche un avanzamento di riga
        bpl     OUTDO
        jsr     OUTDO
        lda     #10
; Conserva tutti i registri. Nei file un errore ferma il programma.
OUTDO:  jsl     K_CHROUT
        php
        pha
        lda     CHANNL
        beq     :+
        lda     2,s
        lsr
        jcs     FERMATO
:       pla
        plp
CRRTS:  rts

; Cerca la riga LINNUM. C = 1 se c'è e LOWTR ne è l'indirizzo; altrimenti LOWTR è
; quello della prima riga con numero più grande.
FNDLIN: largo
        ldx     #TXTTAB
FNDLNC: .a16
        .i16
@riga:  stx     LOWTR
        lda     [LOWTR]
        beq     @no
        tax
        ldy     #2
        lda     [LOWTR],y
        cmp     LINNUM
        bcc     @riga
        beq     @si
@no:    stretto
        clc
        rts
@si:    stretto
        sec
        rts

; NEW
SCRATH: bne     STKRTS
SCRTCH: largo
        lda     #0
        sta     f:BASE+TXTTAB-1
        sta     f:BASE+TXTTAB+1
        lda     #TXTTAB + 2
        sta     TXTEND
        stretto
RUNC:   ldwdi   TXTTAB-1
        stwd    TXTPTR
        lda     #0
; CLR
CLEAR:  bne     STKRTS
CLEARC: jsl     K_CLALL
        stz     CHANNL
        largo
        lda     #MEMSIZ
        sta     FRETOP
        lda     #VARTAB
        sta     ARYTAB
        sta     STREND
        stretto
        jsr     SCORDA
        jsr     RESTOR
; Azzera pile e descrittori temporanei. CONT non è più possibile.
STKINI: ldx     #<TEMPST
        stx     TEMPPT
        largo
        lda     #RCIMA
        sta     RPILA
        tax
        stz     a:0,x                   ; lo zero in fondo
        pla
        ldx     #PILA
        txs
        pha
        stretto
        stz     OLDTXT+1
        stz     SUBFLG
STKRTS: rts

SCORDA: largo                           ; dimentica le destinazioni dei salti
        ldx     #252
:       stz     a:CACHE,x
        dex
        dex
        dex
        dex
        bpl     :-
        stretto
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

; Scrive la parola del token A, che sta in [LOWTR],LSTPNT.
TOKEN:  jml     [V_LIST]
lista_base:
        cmp     #GOTK+1
        bcs     @nuova
        and     #$7F
        ldx     #0                      ; RESLST
        jmp     PAROLA
@nuova: jmp     TOKENN

; Scrive la parola numero A della lista X: 0 = RESLST, 1 = NUOVE.
PAROLA: sta     T1
        stz     T1+1
        rep     #$10
        .i16
        cpx     #0
        beq     :+
        ldx     #NUOVE - RESLST
:       ldy     T1
        beq     @questa
:       lda     f:RESLST,x
        inx
        asl
        bcc     :-
        dey
        bne     :-
@questa:
        lda     f:RESLST,x
        pha
        and     #$7F
        jsr     OUTDO
        inx
        pla
        bpl     @questa
        sep     #$10
        .i8
        rts

; --- FOR ----------------------------------------------------------------------------
FOR:    lda     #128                    ; niente variabili con indice o intere
        sta     SUBFLG
        jsr     LET
        jsr     FNDFOR
        bne     :+
        largo                           ; stesso ciclo: si toglie, con quelli interni
        lda     T2
        clc
        adc     #FORSIZ
        sta     RPILA
        stretto
:       jsr     DATAN                   ; fine dell'istruzione
        phy
        lda     #FORSIZ
        jsr     POSTO
        .a16
        .i16
        lda     FORPNT
        sta     a:1,x
        lda     CURLIN
        sta     a:14,x
        sep     #$20
        .a8
        lda     #0                      ; incompleta finché non c'è il limite
        sta     a:0,x
        pla
        rep     #$20
        .a16
        and     #$00FF
        clc
        adc     TXTPTR
        sta     a:16,x
        stretto
        synchk  TOTK
        jsr     CHKNUM
        jsr     FRMNUM
        lda     #9
        jsr     VOCEFP                  ; limite
        ldwdi   FONE
        jsr     MOVFM
        jsr     CHRGOT
        cmp     #STEPTK
        bne     ONEON
        jsr     CHRGET
        jsr     FRMNUM
ONEON:  jsr     SIGN
        ldy     #8
        sta     (RPILA),y
        lda     #3                      ; passo
        jsr     VOCEFP
        lda     #FORTK
        ldy     #0
        sta     (RPILA),y
        rts

; Scrive FAC nella voce in cima alla pila, a distanza A.
VOCEFP: jsr     VOCEA
        tax
        jmp     MOVMF
; [Y,A] = indirizzo a distanza A nella voce in cima alla pila.
VOCEA:  ldy     RPILA+1
        clc
        adc     RPILA
        bcc     :+
        iny
:       rts

; --- Ciclo principale -----------------------------------------------------------------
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

; Esegue l'istruzione che comincia con A.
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
        bne     @nuova
        jsr     CHRGET                  ; "GO TO"
        synchk  TOTK
        jmp     GOTO
@nuova: clc
        adc     #ENDTK
        ldx     #N_ISTR-1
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

; RUN/STOP ferma il programma come farebbe STOP.
ISCNTC: lda     f:K_STKEY
        bpl     ISCRTS
        jsl     K_STOP                  ; conferma, e svuota il buffer di tastiera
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
        scrivi  BRKTXT
        jmp     ERRFIN
GORDY:  jmp     READY
CONT:   bne     ISCRTS
        ldy     OLDTXT+1
        bne     :+
        errore  ERRCN
:       lda     OLDTXT
        stwd    TXTPTR
        ldwd    OLDLIN
        stwd    CURLIN
        rts

RUN:    jeq     RUNC
        jsr     CLEARC
        jsr     GOTO
        jmp     NEWSTT                  ; CLEARC ha svuotato lo stack

; --- GOSUB, GOTO, RETURN ----------------------------------------------------------------
GOSUB:  lda     #GOSUTK
        jsr     SALVAQ
; Le destinazioni già trovate si ricordano in una tabella, con chiave la
; posizione del numero nel programma.
GOTO:   ldy     TXTPTR+1
        cpy     #BUFPAG
        beq     @cerca
        largo
        lda     TXTPTR
        and     #$003F
        asl
        asl
        tax
        lda     a:CACHE,x
        cmp     TXTPTR
        bne     @nuova
        lda     a:CACHE+2,x
        sta     TXTPTR
        stretto
        rts
@nuova: lda     TXTPTR
        pha
        phx
        stretto
        jsr     @cerca
        largo
        plx
        pla
        sta     a:CACHE,x
        lda     TXTPTR
        sta     a:CACHE+2,x
        stretto
        rts
@cerca: jsr     CHRGOT
        jsr     LINGET
        jsr     REMN
        lda     CURLIN+1                ; più avanti o da capo?
        cmp     LINNUM+1
        bcs     @capo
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
@capo:  .a8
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
USERR:  errore  ERRUS

RETURN: bne     GORTS
        lda     #GOSUTK
        jsr     TROVAQ
        beq     :+
        errore  ERRRG
:       jsr     TORNAQ
        jsr     TOGLIQ
; Salta alla fine dell'istruzione.
DATA:   jsr     DATAN
ADDON:  tya
        clc
        adc     TXTPTR
        sta     TXTPTR
        bcc     REMRTS
        inc     TXTPTR+1
REMRTS: rts
; Y = distanza dalla fine dell'istruzione (DATAN) o della riga (REMN).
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

; Cerca sulla pila la prima voce GOSUB o DO (token in A) e ne lascia l'indirizzo
; in T2. Z = 1 se c'è. Cercando un DO ci si ferma al primo GOSUB.
TROVAQ: largo
        and     #$00FF
        sta     T3
        ldx     RPILA
@voce:  lda     a:0,x
        and     #$00FF
        beq     @no
        cmp     T3
        beq     @si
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
        bra     @voce
@si:    stx     T2
        stretto
        lda     #0
        rts
@no:    stretto
        lda     #1
        rts
; Toglie dalla pila la voce T2, GOSUB o DO, e quelle sopra.
TOGLIQ: largo
        lda     T2
        clc
        adc     #GOSSIZ
        sta     RPILA
        stretto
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

; Legge un numero di riga in LINNUM. In uscita A è il carattere che segue.
LINGET: ldx     #0
        stx     LINNUM
        stx     LINNUM+1
MORLIN: bcs     ONGRTS
        sbc     #'0'-1
        sta     CHARAC
        lda     LINNUM+1
        sta     INDEX
        cmp     #25                     ; fino a 63999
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
INPCOM: ldwd    FORPNT                  ; TI$ non esiste: vale la costante ZERO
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
TIMELP: sty     FBUFPT                  ; HHMMSS diventa un numero di sessantesimi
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
; Un risultato temporaneo passa alla variabile, un'altra variabile si copia.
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
COMPRT: jsr     COLONNA                 ; alla prossima zona di 10 colonne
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
        jsr     COLONNA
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

; A = colonna del cursore. Conserva X e Y.
COLONNA:
        phx
        phy
        sec
        jsl     K_PLOT
        tya
        ply
        plx
        rts

; Come nel V2, dopo un numero si va avanti di un posto senza cancellarlo. Nei file va
; uno spazio.
OUTSPC: lda     CHANNL
        beq     :+
        lda     #' '
        jmp     OUTDO
:       lda     #29
        jmp     OUTDO

; Scrive il testo in [Y,A] del banco delle variabili, chiuso da uno zero.
STROUT: phy
        pha
        rep     #$30
        .a16
        .i16
        pla
        ldx     #BVAR
        jsl     K_STROUT
        stretto
        rts

; Scrive la stringa del descrittore in FACMO.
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
GETDTL: ldwd    DATLIN                  ; l'errore è nella riga del DATA
STCURL: stwd    CURLIN
        jmp     SNERR
DOAGIN: lda     CHANNL
        beq     :+
        errore  ERRBD
:       scrivi  TRYAGN
        ldwd    OLDTXT
        stwd    TXTPTR
        rts

GET:    jsr     ERRDIR
        cmp     #'#'
        bne     :+
        jsr     CHRGET
        jsr     INGRESSO
:       lda     #0
        sta     f:BUFL+1
        ldxyi   BUF+1
        lda     #64
        jsr     INPCO1
        bra     IODONE

INPUTN: jsr     INGRESSO
        jsr     NOTQTI
IODONE: lda     CHANNL
        beq     IORTS
IORELE: jsl     K_CLRCHN                ; di nuovo tastiera e schermo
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
        jeq     DATA                    ; solo RETURN: le variabili non cambiano
        jsl     K_READST                ; una riga vuota di un file si salta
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
        lda     #$98                    ; bit 7 a 1, bit 6 a 0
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
        ldxyi   BUF                     ; GET prende anche gli spazi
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
; Cerca il prossimo DATA.
DATLOP: jsr     DATAN
        iny
        tax
        bne     NOWLIN
        iny
        lda     [TXTPTR],y
        bne     :+
        errore  ERROD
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
VARY0:  tax                             ; resta qualcosa che nessuno ha chiesto?
        lda     f:BUFL,x
        beq     INPRTS
        lda     CHANNL
        bne     INPRTS
        scrivi  EXIGNT
INPRTS: rts

; --- NEXT -------------------------------------------------------------------------------
NEXT:   bne     GETFOR
        ldy     #0
        beq     STXFOR
GETFOR: jsr     PTRGET
STXFOR: stwd    FORPNT
        jsr     FNDFOR
        beq     HAVFOR
        errore  ERRNF
HAVFOR: ldwd    T2                      ; i cicli interni finiscono qui
        stwd    RPILA
        lda     #3
        jsr     VOCEA
        jsr     MOVFM
        ldy     #8
        lda     (RPILA),y
        sta     FACSGN
        ldwd    FORPNT
        jsr     FADD
        jsr     MOVVF
        lda     #9
        jsr     VOCEA
        jsr     FCOMP
        ldy     #8
        sec
        sbc     (RPILA),y
        beq     LOOPDN
        largo
        ldx     RPILA
        lda     a:14,x
        sta     CURLIN
        lda     a:16,x
        sta     TXTPTR
        stretto
        rts
LOOPDN: largo
        lda     RPILA
        clc
        adc     #FORSIZ
        sta     RPILA
        stretto
        jsr     CHRGOT
        cmp     #','
        bne     INPRTS
        jsr     CHRGET
        jmp     GETFOR

; --- Espressioni ------------------------------------------------------------------------
FRMNUM: jsr     FRMEVL
CHKNUM: clc
        bra     CHKVAL
CHKSTR: sec
CHKVAL: bit     VALTYP
        bmi     DOCSTR
        bcs     CHKERR
CHKOK:  rts
DOCSTR: bcs     CHKOK
CHKERR: errore  ERRTM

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

; Un termine: numero, variabile, funzione, parentesi.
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
        jeq     ESADEC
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
; Il carattere attuale deve essere A; passa al successivo.
SYNCHR: cmp     [TXTPTR]
        bne     SNERR
        jmp     CHRGET
SNERR:  errore  ERRSN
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
        jsr     SPECIALE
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
GOOOOO: jsr     SPECIALE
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
QSTATV: cmp     #'S'                    ; ST, lo stato dell'ultima lettura o scrittura
        bne     GOMOVF
        cpy     #'T'
        bne     GOMOVF
        jsl     K_READST
        jmp     FLOAT
GOMOVF: ldwd    FACMO
        jmp     MOVFM
; Z = 1 se la variabile appena cercata non esiste, come TI, TI$ e ST.
SPECIALE:
        lda     FACMO
        cmp     #<ZERO
        bne     :+
        lda     FACLO
        cmp     #>ZERO
:       rts
; Orologio in FAC, da FACHO a FACLO. Y = 0.
GETTIM: jsl     K_RDTIM
        stx     FACMOH
        sta     FACLO
        xba
        sta     FACMO
        ldy     #0
        sty     FACHO
        rts

; Funzioni. Le prime hanno un argomento, LEFT$, RIGHT$ e MID$ di più.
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
FINGO:  jsr     (FUNDSP,x)
        jmp     CHKNUM                  ; le funzioni che danno stringhe non tornano qui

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
        ; FCOMP legge dal banco delle variabili: l'operando va copiato lì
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

; --- DIM e ricerca delle variabili --------------------------------------------------------
DIM3:   jsr     CHKCOM
DIM:    tax
        jsr     PTRGT1
        jsr     CHRGOT
        bne     DIM3
        rts

; Legge il nome di una variabile e ne trova o crea il posto: [Y,A] = VARPNT.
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
        largo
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
        stretto
        ldwd    VARPNT
        rts

; C = 1 se A è una lettera.
ISLETC: cmp     #'A'
        bcc     ISLRTS
        sbc     #'Z'+1
        sec
        sbc     #256-'Z'-1
ISLRTS: rts

; La variabile non c'è. In un'espressione vale zero, senza crearla.
NOTFNS: .a16
        .i16
        lda     1,s                     ; chi ha chiamato?
        cmp     #.loword(ISVRET-1)
        stretto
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
VAROK:  largo                           ; 7 byte in più, spostando le matrici
        lda     STREND
        clc
        adc     #7
        stretto
        jcs     OMERR
        pha
        xba
        tay
        pla
        jsr     REASON
        largo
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

; --- Matrici --------------------------------------------------------------------------
; Nome (2), lunghezza (2), numero di dimensioni (1), dimensioni (2 l'una, byte alto
; per primo), valori.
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
        lda     2,s                     ; l'indice va sotto DIMFLG e VALTYP
        pha
        lda     2,s
        pha
        lda     INDICE
        sta     4,s
        lda     INDICE+1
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
BSERR:  errore  ERRBS
FCERR:  errore  ERRFC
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
        sta     INDICE
        pla
        sta     INDICE+1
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
        adc     INDICE
        tax
        tya
        ldy     INDEX1
ADDIND: adc     INDICE+1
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

; [X,A] = [X,Y] = CURTOL * (LOWTR),Y a 16 bit, senza segno. In uscita C = 0.
UMULT:  sty     INDEX
        lda     (LOWTR),y
        sta     ADDEND
        dey
        lda     (LOWTR),y
UMULTD: sta     ADDEND+1
        largo
        lda     #0
        bra     @bit
@uno:   asl     ADDEND
        bcs     @troppo
@bit:   lsr     CURTOL
        bcc     :+
        clc
        adc     ADDEND
        bcs     @troppo
:       ldx     CURTOL
        bne     @uno
        stretto
        tax
        xba
        tay
        clc
        rts
@troppo:
        stretto
        jmp     OMERR

; --- FRE, POS, interi ----------------------------------------------------------------------
; Diversamente dal V2, FRE non dà mai un numero negativo.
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
POS:    jsr     COLONNA
        tay
SNGFLT: lda     #0
        beq     GIVAYF

; --- DEF FN ---------------------------------------------------------------------------------
ERRDIR: ldx     CURLIN+1
        inx
        bne     DIMRTS
        errore  ERRID
ERRGUF: errore  ERRUF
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

; --- Stringhe ---------------------------------------------------------------------------------
STR:    jsr     CHKNUM
        ldy     #0
        jsr     FOUTC
        pla
        pla
TIMSTR: ldwdi   LOFBUF
; Fa una stringa dal testo in [Y,A]. STRLIT lo legge nel banco delle variabili ed
; è per i numeri convertiti; STRTXL e STRLT2 lo leggono nel programma. Il testo
; finisce con uno zero o con CHARAC o ENDCHR. STRNG2 punta a ciò che segue.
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
; Mette DSCTMP tra i descrittori temporanei: è il risultato, di tipo stringa.
PUTNEW: ldx     TEMPPT
        cpx     #<(TEMPST+STRSIZ*NUMTMP)
        bne     PUTNW1
        errore  ERRST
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

; Posto per A caratteri: [Y,X] = FRESPC. Conserva A.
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
        errore  ERRLS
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

; Libera la stringa del descrittore: A = lunghezza, [Y,X] = INDEX = indirizzo.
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
; Parametri comuni a LEFT$, RIGHT$ e MID$.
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
; VAL legge la stringa come se fosse testo del programma, nel suo banco.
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
; FAC in POKER, da 0 a 16777215.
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
; Il programma in linguaggio macchina parte in modo nativo, a 16 bit, con pagina
; diretta e banco dati 0. Torna con RTL.
SYS:    jsr     FRMNUM
        jsr     GETADR
        lda     #0
        pha
        plb
        phk
        pea     @torna-1
        largo
        lda     #0
        jml     [POKER]
@torna: rep     #$38
        .a16
        .i16
        lda     #0
        tcd
        stretto
        lda     #BVAR
        pha
        plb
        rts
; USR passa dal suo vettore, con l'argomento in FAC. Torna con RTL.
USR:    phk
        pea     @torna-1
        jml     [V_USR]
@torna: rts
usr_base:
        jmp     FCERR

        .include "nuove.s"
        .include "reali.s"
