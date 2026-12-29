; File e canali: a ogni file corrisponde un dispositivo. Incluso da kernal.s.
;
; I dispositivi sono 0 tastiera, 1 nastro e 3 schermo. In caso di errore le voci tornano
; con C = 1 e il numero dell'errore in A, lo stesso dei messaggi del BASIC; 0 vuol dire che
; si è premuto STOP.

f_sec         = $0330           ; MAX_FILE byte, dopo i vettori

E_TROPPI      = 1
E_APERTO      = 2
E_NON_APERTO  = 3
E_NON_TROVATO = 4
E_NON_C_E     = 5
E_NON_INGRESSO = 6
E_NON_USCITA  = 7
E_DISPOSITIVO = 9
E_QUANTITA    = 14
E_MEMORIA     = 16

ST_CORTO      = 4               ; bit di READST
ST_LUNGO      = 8
ST_LETTURA    = 16
ST_SOMMA      = 32
ST_FINE       = 64

        .a16
        .i16
uscita_ok:
        lda     S_P,s
        and     #$FFFE
        sta     S_P,s
        jmp     uscita
uscita_errore:
        sta     S_A,s
        lda     S_P,s
        ora     #$0001
        sta     S_P,s
        jmp     uscita

; SETLFS: file A, dispositivo X, indirizzo secondario Y.
k_setlfs:
        entra
        and     #$00FF
        sta     lfs_file
        txa
        and     #$00FF
        sta     lfs_disp
        tya
        and     #$00FF
        sta     lfs_sec
        jmp     uscita

; SETNAM: nome di A caratteri all'indirizzo X del banco Y.
k_setnam:
        entra
        and     #$00FF
        sta     nome_l
        stx     nome
        sty     nome + 2
        jmp     uscita

; SETMSG: A = 0 toglie i messaggi, tranne quelli che chiedono di premere un tasto.
k_setmsg:
        entra
        and     #$00FF
        sta     messaggi
        jmp     uscita

; READST: stato dell'ultima lettura o scrittura.
k_readst:
        entra
        lda     stato
        sta     S_A,s
        jmp     uscita

; Cerca il file A. C = 1 se è aperto, e X è il suo posto.
cerca_file:
        and     #$00FF
        sta     tmp
        ldx     n_file
@uno:   dex
        bmi     @no
        lda     f_numeri,x
        and     #$00FF
        cmp     tmp
        bne     @uno
        sec
        rts
@no:    clc
        rts

; OPEN: apre il file di SETLFS e SETNAM.
k_open:
        entra
        lda     lfs_file
        bne     :+
        lda     #E_NON_INGRESSO         ; il file 0 non esiste
        bra     @errore
:       jsr     cerca_file
        lda     #E_APERTO
        bcs     @errore
        ldx     n_file
        cpx     #MAX_FILE
        lda     #E_TROPPI
        bcs     @errore
        stz     stato
        lda     lfs_disp
        beq     @segna
        cmp     #3
        beq     @segna
        cmp     #1
        beq     @nastro
        lda     #E_NON_C_E
@errore:
        jmp     uscita_errore
@nastro:
        jsr     apri_nastro
        bcs     @errore
@segna: ldx     n_file
        sep     #$20
        .a8
        lda     lfs_file
        sta     f_numeri,x
        lda     lfs_disp
        sta     f_disp,x
        lda     lfs_sec
        sta     a:f_sec,x
        rep     #$20
        .a16
        inc     n_file
        jmp     uscita_ok

; CLOSE: chiude il file A. Non è un errore se non è aperto.
k_close:
        entra
        jsr     cerca_file
        bcc     @fatto
        lda     f_disp,x
        and     #$00FF
        pha
        lda     a:f_sec,x
        and     #$00FF
        pha
        dec     n_file
        sep     #$20
        .a8
:       cpx     n_file                  ; gli altri scalano di un posto
        beq     :+
        lda     f_numeri + 1,x
        sta     f_numeri,x
        lda     f_disp + 1,x
        sta     f_disp,x
        lda     a:f_sec + 1,x
        sta     a:f_sec,x
        inx
        bra     :-
:       rep     #$20
        .a16
        ply
        pla
        cmp     #1
        bne     @fatto
        tya
        jsr     chiudi_nastro
        bcs     @errore
@fatto: jmp     uscita_ok
@errore:
        jmp     uscita_errore

; CHKIN e CHKOUT: CHRIN e GETIN leggono dal file X, CHROUT scrive nel file X.
k_chkin:
        entra
        jsr     canale
        bcs     @errore
        cpx     #1
        bne     :+
        cpy     #0
        beq     :+
        lda     #E_NON_INGRESSO
        bra     @errore
:       stx     da_disp
        jmp     uscita_ok
@errore:
        jmp     uscita_errore
k_chkout:
        entra
        jsr     canale
        bcs     @errore
        lda     #E_NON_USCITA
        cpx     #0
        beq     @errore
        cpx     #1
        bne     :+
        cpy     #0
        beq     @errore
:       stx     a_disp
        jmp     uscita_ok
@errore:
        jmp     uscita_errore

canale:                                 ; X = dispositivo e Y = indirizzo secondario del file X
        txa
        jsr     cerca_file
        bcc     @no
        lda     a:f_sec,x
        and     #$00FF
        tay
        lda     f_disp,x
        and     #$00FF
        tax
        clc
        rts
@no:    lda     #E_NON_APERTO
        sec
        rts

; CLRCHN: di nuovo tastiera e schermo. CLALL: anche tutti i file chiusi, senza finirli.
k_clall:
        entra
        stz     n_file
        bra     :+
k_clrchn:
        entra
:       stz     da_disp
        stz     a_disp
        jmp     uscita

        .include "nastro.s"
