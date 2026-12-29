; Segnaposto del BASIC: titolo, READY. e lettura delle righe.
;
; Occupa il posto del BASIC 2.5, che arriva con il passo 4, e ne anticipa solo il
; dialogo. Conosce un comando, DEMO; a tutto il resto risponde con un errore.

        .p816
        .smart  off
        .include "dati/kernal.inc"
        .import demo

BUFFER     = $0400              ; riga letta, chiusa da uno zero
LUNGHEZZA  = 160
PILA       = $1FFF

        .segment "BASIC"
        .a16
        .i16
; Jump table del BASIC, 16 voci da 4 byte. Le prime due servono al Kernal.
        jml     freddo
        jml     caldo
        .repeat 14
        jml     assente
        .endrepeat

assente:
        sec
        rtl

.macro stampa testo
        lda     #.loword(testo)
        ldx     #^testo
        jsl     K_STROUT
.endmacro

freddo:
        rep     #$38
        stampa  titolo
caldo:                                  ; dopo un errore o STOP + RESTORE
        rep     #$38
        ldx     #PILA
        txs
        pea     $0000
        pld
        pea     $0000
        plb
        plb
        cli
        stampa  pronto

leggi:
        ldx     #0
@uno:   jsl     K_CHRIN
        cmp     #13
        beq     @fine
        cpx     #LUNGHEZZA
        bcs     @uno
        sta     a:BUFFER,x
        inx
        bra     @uno
@fine:  stz     a:BUFFER,x
        lda     #13
        jsl     K_CHROUT

        ldx     #$FFFF
:       inx
        lda     a:BUFFER,x
        and     #$00FF
        beq     leggi                   ; riga vuota
        cmp     #' '
        beq     :-
        lda     a:BUFFER,x
        cmp     #$4544                  ; "DE"
        bne     errore
        lda     a:BUFFER + 2,x
        cmp     #$4F4D                  ; "MO"
        bne     errore
        lda     a:BUFFER + 4,x
        and     #$00DF                  ; fine della riga o spazio
        bne     errore
        jsl     demo
        bra     freddo
errore:
        stampa  sbagliato
        bra     caldo

; 18 e 146 accendono e spengono i caratteri inversi: gli spazi inversi sono le
; strisce colorate. 5 è il bianco.
titolo:
        .byte   147, 13, " ", 18, 28, "   ", 158, "   ", 30, "   ", 159, "   ", 146, 5
        .byte   "   C24   1024K RAM   64K ROM   KERNAL 0.1", 13, 13
        .byte   " BASIC 2.5 IS STILL TO COME. TYPE DEMO AND PRESS RETURN.", 13, 0
pronto:
        .byte   13, "READY.", 13, 0
sbagliato:
        .byte   "?SYNTAX ERROR", 0
