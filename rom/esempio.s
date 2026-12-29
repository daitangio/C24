; Cartuccia d'esempio: aggiunge al BASIC due comandi e due funzioni.
;
;   PAPER n     colore dello sfondo, da 0 a 32767
;   HOME        cursore in alto a sinistra
;   MAX(a,b)    il più grande di due interi, da 0 a 16777215
;   REV$(a$)    la stringa al contrario
;
; Il Kernal riconosce la cartuccia da "CART" e chiama la routine che segue prima di
; avviare il BASIC. Qui basta consegnare la tabella delle parole a EXTEND.
;
; Le routine partono con registri a 8 bit, pagina diretta 0 e banco dati $03, e devono
; restituirli così. In A c'è il carattere che segue la parola. Tornano con RTL dopo aver
; letto tutti i loro argomenti.

        .p816
        .smart  off
        .include "dati/kernal.inc"
        .include "dati/basic.inc"

NUMERO  = $80                   ; pagina zero libera: da $80 a $FF
TESTO   = $0000                 ; nel banco $03 sono liberi i primi 256 byte

        .segment "CART"
        .byte   "CART"
        rep     #$30
        .a16
        .i16
        lda     #.loword(tabella)
        ldx     #^tabella
        jsl     B_EXTEND
        rtl
        .a8
        .i8

tabella:
        .byte   2, 2                    ; comandi, funzioni
        .faraddr paper, home, max, rev
        .byte   "PAPE", 'R' | $80
        .byte   "HOM", 'E' | $80
        .byte   "MA", 'X' | $80
        .byte   "REV", '$' | $80
        .byte   0

paper:  jsl     B_FRMNUM
        jsl     B_GETADR
        cpy     #$80
        bcs     quantita
        cpx     #0
        bne     quantita
        xba                             ; A a 16 bit = colore
        tya
        xba
        ldx     #128                    ; tutto lo sfondo
        jsl     K_COLOR
        rtl
quantita:
        ldx     #14                     ; ILLEGAL QUANTITY
        jml     B_ERROR

home:   lda     #19
        jsl     K_CHROUT
        rtl

max:    lda     #'('
        jsl     B_SYNCHR
        jsl     B_FRMNUM
        jsl     B_GETADR
        phx                             ; il secondo argomento può contenere un altro MAX
        phy
        pha
        lda     #','
        jsl     B_SYNCHR
        jsl     B_FRMNUM
        lda     #')'
        jsl     B_SYNCHR
        jsl     B_GETADR
        sta     NUMERO
        sty     NUMERO + 1
        stx     NUMERO + 2
        lda     1,s
        cmp     NUMERO
        lda     2,s
        sbc     NUMERO + 1
        lda     3,s
        sbc     NUMERO + 2
        pla
        ply
        plx
        bcs     :+                      ; è più grande il primo
        lda     NUMERO
        ldy     NUMERO + 1
        ldx     NUMERO + 2
:       jsl     B_PUTNUM
        rtl

rev:    lda     #'('
        jsl     B_SYNCHR
        jsl     B_FRMEVL
        lda     #')'
        jsl     B_SYNCHR
        jsl     B_GETSTR
        stx     NUMERO
        sty     NUMERO + 1
        tax
        stz     a:TESTO,x
        ldy     #0
:       dex
        cpx     #$FF
        beq     :+
        lda     (NUMERO),y
        sta     a:TESTO,x
        iny
        bra     :-
:       lda     #<TESTO
        ldy     #>TESTO
        jsl     B_PUTSTR
        rtl
