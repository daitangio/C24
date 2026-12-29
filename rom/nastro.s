; Registratore a nastro, nel formato del C64. Incluso da kernal.s.
;
; Un impulso è un'onda intera, breve, media o lunga. Due impulsi fanno un bit: breve e
; medio 0, medio e breve 1. Un byte è lungo e medio, 8 bit dal più basso e uno di
; parità. Un blocco è un tratto di impulsi brevi, i byte da $89 a $81, i dati, il loro
; XOR, e la coppia lungo e breve; segue una seconda copia, che conta da $09 a $01.
;
; In lettura un bit si riconosce confrontando i suoi due impulsi, quindi la velocità del
; nastro non conta. Le soglie servono solo per i marcatori e seguono la velocità, prima
; sugli impulsi brevi iniziali e poi a ogni byte. Il tempo tra due marcatori dice quanti
; byte si sono persi in un punto rovinato. I byte sbagliati si annotano e si prendono
; dalla seconda copia.
;
; Il timer B della CIA 1 misura gli impulsi. Gli interrupt sono sospesi, ma l'orologio
; va avanti, perché chi aspetta un impulso guarda anche il timer A.

BUFFER_N      = $0340           ; 192 byte: testata o blocco di dati
LUNG_BUFFER   = 192
ERRORI        = W_BANCO * $10000 + W_MAPPA + RIGHE * BYTE_RIGA ; posizioni dei byte sbagliati
MAX_ERRORI    = 48

MOTORE_FERMO  = $04             ; CIA 2, porta A: bit 2 motore (0 = acceso), 1 tasto, 0 scrittura
TASTO_GIU     = $02

; Mezze onde in cicli della CIA, meno 1: 176, 256 e 336 µs
MEZZA_BREVE   = 179
MEZZA_MEDIA   = 261
MEZZA_LUNGA   = 343
BREVI_TESTATA = 28000           ; circa 10 secondi
BREVI_DATI    = 5600            ; circa 2 secondi
BREVI_COPIA   = 60
BREVI_FINE    = 78

T_RILOCABILE  = 1               ; tipi di blocco
T_DATI        = 2
T_ASSOLUTO    = 3
T_FILE        = 4
T_FINE        = 5

; --- Tasti e motore ---------------------------------------------------------------
; Dall'interrupt a 60 Hz: con un tasto premuto il motore gira, così si può riavvolgere.
; Dopo una lettura o una scrittura resta fermo finché il tasto non si alza.
registratore:
        lda     CIA2_PRA
        and     #TASTO_GIU
        bne     @su
        lda     n_blocco
        bne     :+
        sep     #$20
        .a8
        stz     CIA2_PRA
        rep     #$20
        .a16
:       rts
@su:    stz     n_blocco
ferma_motore:
        sep     #$20
        .a8
        lda     #MOTORE_FERMO
        sta     CIA2_PRA
        rep     #$20
        .a16
        rts

; Se nessun tasto è premuto mostra il messaggio X e aspetta. C = 1 con STOP.
aspetta_tasto_n:
        lda     CIA2_PRA
        and     #TASTO_GIU
        beq     @pronto
        jsr     messaggio
:       jsr     stop_premuto
        beq     @stop
        lda     CIA2_PRA
        and     #TASTO_GIU
        bne     :-
        ldx     #.loword(m_ok)
        jsr     messaggio
@pronto:
        clc
        rts
@stop:  sec
        rts

; Prepara la CIA e avvia il motore. Se poi si preme STOP, la routine che ha chiamato
; questa torna subito, con C = 1 e A = 0.
inizia_nastro:
        sei
        tsc
        inc
        inc
        sta     n_sp
        stz     n_limite
        lda     #1
        sta     n_blocco
        sep     #$20
        .a8
        lda     #$7F                    ; linea di RUN/STOP
        sta     CIA1_PRA
        stz     CIA1_CRB
        stz     CIA2_PRA                ; motore acceso, scrittura a 0
        rep     #$20
        .a16
        ldx     #20                     ; un terzo di secondo per prendere velocità
:       jsr     aspetta_icr
        and     #$0001
        beq     :-
        dex
        bne     :-
        rts

fine_nastro:                            ; conserva A e C
        php
        pha
        jsr     ferma_motore
        pla
        plp
        rts

interrotto:                             ; da "passa_tempo"
        rep     #$30
        ldx     n_sp
        txs
        jsr     ferma_motore
        stz     n_tasti
        lda     #0
        sec
        rts

; A = flag della CIA 1 dall'ultima lettura. Intanto tiene l'orologio.
aspetta_icr:
        lda     CIA1_ICR
        bit     #$0001
        beq     :+
        jsr     passa_tempo
:       rts

; Un sessantesimo di secondo: orologio, STOP e tempo massimo. Conserva A.
passa_tempo:
        pha
        jsr     avanza_orologio
        lda     CIA1_PRB
        and     #$0080
        beq     interrotto
        lda     n_limite
        beq     :+
        dec     n_limite
        beq     scaduto
:       pla
        rts
scaduto:                                ; torna a chi ha chiamato "con_limite"
        ldx     n_sp2
        txs
        sec
        rts

; Come "cerca_inizio", ma rinuncia dopo 3 secondi, con C = 1.
con_limite:
        tsc
        sta     n_sp2
        lda     #180
        sta     n_limite
        jsr     cerca_inizio
        stz     n_limite
        clc
        rts

; --- Scrittura ---------------------------------------------------------------------------
; Un impulso; X = 0 breve, 2 medio, 4 lungo. Il timer carica la durata nuova da solo alla
; fine di quella in corso: i tempi restano esatti anche se la CPU arriva tardi.
scrivi_impulso:
        lda     f:mezze_onde,x
        sta     CIA1_TB
        jsr     aspetta_mezza
        sep     #$20
        .a8
        lda     #$01
        sta     CIA2_PRA
        rep     #$20
        .a16
        jsr     aspetta_mezza
        sep     #$20
        .a8
        stz     CIA2_PRA
        rep     #$20
        .a16
        rts
aspetta_mezza:
        jsr     aspetta_icr
        and     #$0002
        beq     aspetta_mezza
        rts
mezze_onde:
        .word   MEZZA_BREVE, MEZZA_MEDIA, MEZZA_LUNGA

scrivi_brevi:                           ; Y impulsi brevi
        ldx     #0
        jsr     scrivi_impulso
        dey
        bne     scrivi_brevi
        rts

scrivi_byte:                            ; byte basso di A; conserva Y
        and     #$00FF
        sta     n_byte
        ldx     #4
        jsr     scrivi_impulso
        ldx     #2
        jsr     scrivi_impulso
        lda     #$0100                  ; parità dispari: il bit 8 è 1 XOR tutti gli altri
        ldx     #8
        pha
        lda     n_byte
@parita:
        lsr
        bcc     :+
        pha
        lda     3,s
        eor     #$0100
        sta     3,s
        pla
:       dex
        bne     @parita
        pla
        tsb     n_byte
        lda     #9
        sta     n_conta
@bit:   lsr     n_byte
        bcs     @uno
        ldx     #0
        jsr     scrivi_impulso
        ldx     #2
        bra     :+
@uno:   ldx     #2
        jsr     scrivi_impulso
        ldx     #0
:       jsr     scrivi_impulso
        dec     n_conta
        bne     @bit
        rts

; Scrive n_lung byte da n_dove, in due copie, dopo X impulsi brevi. C = 1 con STOP.
scrivi_blocco:
        stx     n_somma
        jsr     inizia_nastro
        lda     #MEZZA_BREVE
        sta     CIA1_TB
        sep     #$20
        .a8
        lda     #$11
        sta     CIA1_CRB
        rep     #$20
        .a16
        ldy     n_somma
        jsr     scrivi_brevi
        lda     #$0089
        jsr     @copia
        ldy     #BREVI_COPIA
        jsr     scrivi_brevi
        lda     #$0009
        jsr     @copia
        ldy     #BREVI_FINE
        jsr     scrivi_brevi
        clc
        jmp     fine_nastro

@copia: ldy     #9
:       pha
        jsr     scrivi_byte
        pla
        dec
        dey
        bne     :-
        stz     n_somma
@byte:  lda     [n_dove],y
        and     #$00FF
        pha
        eor     n_somma
        sta     n_somma
        pla
        jsr     scrivi_byte
        iny
        cpy     n_lung
        bne     @byte
        lda     n_somma
        jsr     scrivi_byte
        ldx     #4
        jsr     scrivi_impulso
        ldx     #0
        jmp     scrivi_impulso

; --- Lettura -----------------------------------------------------------------------------
; Aspetta il prossimo impulso. A = durata in cicli della CIA. In n_tempo si somma il tempo
; dall'ultimo marcatore, in unità di 4 cicli e fino a $FFFF. Conserva X e Y.
leggi_impulso:
        stz     n_icr
:       jsr     aspetta_icr
        tsb     n_icr
        and     #$0010
        beq     :-
        sep     #$20
        .a8
        stz     CIA1_CRB
        rep     #$20
        .a16
        lda     CIA1_TB
        eor     #$FFFF
        pha
        sep     #$20
        .a8
        lda     #$11
        sta     CIA1_CRB
        rep     #$20
        .a16
        lda     n_icr                   ; il timer è passato da zero?
        and     #$0002
        beq     :+
        pla
        lda     #$FFFF
        pha
:       lda     1,s
        lsr
        lsr
        clc
        adc     n_tempo
        bcc     :+
        lda     #$FFFF
:       sta     n_tempo
        pla
        rts

; Cerca almeno 32 impulsi brevi seguiti da uno lungo, e ne ricava le soglie.
cerca_inizio:
        lda     #$FFFF
        sta     CIA1_TB
        sep     #$20
        .a8
        lda     #$11
        sta     CIA1_CRB
        rep     #$20
        .a16
@nuovo: jsr     leggi_impulso
@base:  sta     n_breve
        stz     n_conta
@uno:   lda     n_breve
        lsr
        lsr
        sta     n_soglia1               ; per ora è la tolleranza
        jsr     leggi_impulso
        tax
        sec
        sbc     n_breve
        bcs     @maggiore
        eor     #$FFFF
        inc
        cmp     n_soglia1
        bcs     @diverso
        lsr                             ; segue la velocità, un ottavo per volta
        lsr
        lsr
        eor     #$FFFF
        sec
        bra     :+
@maggiore:
        cmp     n_soglia1
        bcs     @diverso
        lsr
        lsr
        lsr
        clc
:       adc     n_breve
        sta     n_breve
        cmp     #250                    ; non può essere un impulso breve
        bcc     @nuovo
        cmp     #600
        bcs     @nuovo
        inc     n_conta
        bra     @uno
@diverso:
        lda     n_conta
        cmp     #32
        txa
        bcc     @base
        jsr     soglie
        cmp     n_soglia2
        bcc     @base
        lsr     a                       ; un lungo dura meno di 3 brevi
        cmp     n_soglia2
        bcs     @nuovo
        lda     n_passo
        sta     n_tempo
        rts

; Dalla durata di un impulso breve ricava le soglie tra breve e medio (19/16) e tra medio e
; lungo (51/32), e il tempo di un byte (24,5 brevi, in unità di 4 cicli). Conserva A.
soglie:
        pha
        lda     n_breve
        lsr
        sta     n_soglia2               ; 1/2
        lsr
        lsr
        sta     n_soglia1               ; 1/8
        sta     n_passo
        lsr
        sta     n_soglia0               ; 1/16
        pha
        lsr
        adc     1,s
        adc     n_soglia2
        adc     n_breve
        sta     n_soglia2
        pla
        clc
        adc     n_soglia1
        adc     n_breve
        sta     n_soglia1
        lda     n_breve
        asl
        adc     n_breve
        asl
        adc     n_passo
        sta     n_passo
        pla
        rts

; Legge una copia, dopo "cerca_inizio". n_stato è 1 durante il conto alla rovescia, 2 nei
; dati, 0 se quello che si legge non è l'inizio di una copia. n_posto è il numero del conto o
; la posizione del byte che segue l'ultimo marcatore. n_copia è 0 per la prima copia, $80 per
; la seconda.
leggi_copia:
        lda     #1
        sta     n_stato
        lda     #10
        sta     n_posto
        lda     #$FFFF                  ; ancora sconosciuta
        sta     n_copia
        bra     :+
@lungo: lsr                             ; più di 2,4 brevi: un buco, non un impulso lungo
        cmp     n_soglia1
        jcs     @cerca
:       jsr     leggi_impulso
        cmp     n_soglia2
        bcs     @lungo
        cmp     n_soglia1
        jcc     @fine
; Marcatore: quanti byte dopo il precedente?
        lda     n_passo
        lsr
        clc
        adc     n_tempo
        bcc     :+
        lda     #$FFFF
:       stz     n_tempo
        sec
        sbc     n_passo
        bcc     @leggi                  ; troppo presto: è ancora lo stesso
@avanti:
        jsr     avanza_posto
        ldx     n_stato
        beq     @niente
        sec
        sbc     n_passo
        bcc     @leggi
        pha
        jsr     annota                  ; perso del tutto
        pla
        bra     @avanti

@leggi: stz     n_byte
        stz     n_conta                 ; bit dubbi
        ldx     #9
        ldy     #0                      ; bit a 1
@bit:   jsr     leggi_impulso
        cmp     n_soglia2
        bcs     @tronco
        pha
        jsr     leggi_impulso
        cmp     n_soglia2
        bcs     @tronco2
        sec
        sbc     1,s
        bcs     @zero
        eor     #$FFFF                  ; il primo è più lungo: 1
        inc
        cmp     n_soglia0
        bcs     :+
        inc     n_conta
:       iny
        sec
        bra     :++
@zero:  cmp     n_soglia0
        bcs     :+
        inc     n_conta
:       clc
:       pla
        ror     n_byte
        dex
        bne     @bit
        lda     n_conta
        bne     @sbagliato
        tya
        lsr
        bcc     @sbagliato              ; parità
        lda     n_tempo                 ; 18 impulsi: la velocità in questo punto
        lsr
        lsr
        lsr
        sta     n_soglia1
        lsr
        adc     n_soglia1
        sta     n_soglia1
        lda     n_breve
        asl
        adc     n_breve
        adc     n_soglia1
        lsr
        lsr
        sta     n_breve
        jsr     soglie
        lda     n_byte                  ; bit da 7 a 14
        asl
        xba
        and     #$00FF
        jsr     metti_byte
        lda     n_stato
        bne     @cerca
@niente:
        rts
@tronco2:
        plx
@tronco:
        pha
        jsr     annota
        pla
        jmp     @lungo
@sbagliato:
        jsr     annota
@cerca: stz     n_conta
@breve: jsr     leggi_impulso
        cmp     n_soglia2
        jcs     @lungo
        cmp     n_soglia1
        bcs     @cerca
        inc     n_conta                 ; 16 brevi di fila: comincia già l'altra copia
        lda     n_conta
        cmp     #16
        bne     @breve

@fine:  lda     n_passata               ; mancano dei byte?
        bne     @finita
        lda     n_stato
        lsr
        beq     @conto
:       lda     n_posto
        cmp     n_lung
        bcs     @finita
        lda     n_errori
        cmp     #MAX_ERRORI + 1
        bcs     @finita
        inc     n_posto
        jsr     annota
        bra     :-
@conto: stz     n_stato                 ; interrotta durante il conto
@finita:
        rts

avanza_posto:                           ; conserva A
        ldx     n_stato
        dex
        beq     :+
        inc     n_posto
        rts
:       dec     n_posto                 ; dopo l'1 vengono i dati, dalla posizione 0
        bne     :++
        ldx     n_copia
        bpl     :+
        dec     n_stato                 ; del conto non si è capito nulla
        rts
:       inc     n_stato
:       rts

; Annota come sbagliato il byte n_posto, se è la prima copia.
annota:
        phx
        lda     n_stato
        cmp     #2
        bne     @no
        lda     n_passata
        bne     @no
        lda     n_posto
        cmp     n_lung
        beq     :+
        bcs     @no
:       lda     n_errori
        cmp     #MAX_ERRORI
        bcs     :+
        asl
        tax
        lda     n_posto
        sta     f:ERRORI,x
:       inc     n_errori
@no:    plx
        rts

; Un byte giusto, in A.
metti_byte:
        ldy     n_posto
        ldx     n_stato
        dex
        bne     @dati
        pha                             ; $89-$81 o $09-$01: il conto deve tornare
        and     #$007F
        cmp     n_posto
        beq     :+
        stz     n_stato
:       pla
        and     #$0080
        eor     #$0080
        sta     n_copia
        rts
@dati:  ldx     n_passata
        bne     :+
        pha
        eor     n_xor
        sta     n_xor
        pla
        bra     @scrivi
:
; Seconda copia: serve solo per i byte annotati. Se è la prima copia di un altro blocco
; non c'è niente da prendere.
        ldx     n_copia
        beq     @basta
@confronta:
        ldx     n_prossimo
        cpx     n_errori
        beq     @basta
        pha
        txa
        asl
        tax
        lda     f:ERRORI,x
        cmp     n_posto
        beq     @corregge
        pla
        bcs     @basta                  ; il prossimo sbagliato è più avanti
        inc     n_prossimo              ; perso anche qui
        inc     n_rimasti
        bra     @confronta
@corregge:
        pla
        inc     n_prossimo
@scrivi:
        cpy     n_lung
        beq     @somma
        bcs     @troppi
        sep     #$20
        .a8
        ldx     n_verifica
        bne     :+
        sta     [n_dove],y
:       cmp     [n_dove],y
        rep     #$20
        .a16
        beq     @basta
        inc     n_diversi
@basta: rts
@somma: sta     n_somma
        rts
@troppi:
        inc     n_eccesso
        rts

; Legge un blocco di n_lung byte in n_dove, o lo confronta se n_verifica non è 0. Con X = 1
; la seconda copia si legge solo se serve. Mette gli errori in "stato". C = 1 con STOP.
leggi_blocco:
        stx     n_fretta
        jsr     inizia_nastro
@prima: jsr     azzera_conti
        jsr     cerca_inizio
        jsr     leggi_copia
        lda     n_stato
        beq     @prima                  ; era altro
        lda     n_copia
        bne     @controlla              ; la prima copia è andata: resta questa
        lda     n_errori
        cmp     #MAX_ERRORI + 1
        bcs     @rifai
        lda     n_errori
        bne     :+
        lda     n_xor                   ; compreso il byte di controllo deve fare 0
        bne     @rifai                  ; c'è un errore, ma non si sa dove
        lda     n_fretta
        bne     @controlla
:       inc     n_passata
        jsr     con_limite
        bcs     @rimasti
        jsr     leggi_copia
@rimasti:
        lda     n_errori                ; quelli che la seconda copia non ha corretto
        sec
        sbc     n_prossimo
        clc
        adc     n_rimasti
        sta     n_errori
        bra     @controlla
@rifai: jsr     azzera_conti            ; prima copia illeggibile: vale solo la seconda
        jsr     cerca_inizio
        jsr     leggi_copia
        lda     n_stato
        beq     @rifai
        lda     n_copia
        bne     @controlla
        inc     n_errori
@controlla:
        lda     n_eccesso
        beq     :+
        lda     #ST_LUNGO
        tsb     stato
:       lda     n_errori
        ora     n_diversi
        beq     :+
        lda     #ST_LETTURA
        tsb     stato
:       lda     n_verifica
        bne     :+
        jsr     controlla_somma
        beq     :+
        lda     #ST_SOMMA
        tsb     stato
:       clc
        jmp     fine_nastro

azzera_conti:
        ldx     #n_conti_fine - n_conti - 2
:       stz     n_conti,x
        dex
        dex
        bpl     :-
        rts

controlla_somma:                        ; Z = 1 se l'XOR dei dati è quello del nastro
        ldy     #0
        lda     n_somma
:       eor     [n_dove],y
        iny
        cpy     n_lung
        bne     :-
        and     #$00FF
        rts

; --- Testate ------------------------------------------------------------------------------
nel_buffer:                             ; il prossimo blocco usa il buffer
        lda     #BUFFER_N
        sta     n_dove
        stz     n_dove + 2
        lda     #LUNG_BUFFER
        sta     n_lung
        stz     n_verifica
        rts

; Cerca la testata del file "nome": un programma se X = 0, un file di dati se X = 1. C = 1 e
; A = errore se non c'è o si preme STOP.
trova_testata:
        stx     n_cerca
        ldx     #.loword(m_play)
        jsr     aspetta_tasto_n
        jcs     @stop
        ldx     #.loword(m_cerco)
        jsr     avviso
        lda     nome_l
        beq     @altra
        ldx     #.loword(m_per)
        jsr     avviso
        jsr     avviso_nome
@altra: jsr     nel_buffer
        stz     stato
        ldx     #0
        jsr     leggi_blocco
        bcs     @errore
        lda     stato
        stz     stato
        cmp     #0
        bne     @altra                  ; testata rovinata, o pezzo di un programma
        lda     BUFFER_N
        and     #$00FF
        cmp     #T_FINE
        beq     @fine
        cmp     #T_RILOCABILE
        beq     @programma
        cmp     #T_ASSOLUTO
        beq     @programma
        cmp     #T_FILE
        bne     @altra
        lda     #1
        bra     :+
@programma:
        lda     #0
:       pha
        ldx     #.loword(m_trovato)
        jsr     avviso
        lda     messaggi
        beq     :++
        ldx     #0
:       lda     BUFFER_N + 5,x
        jsl     K_CHROUT
        inx
        cpx     #16
        bne     :-
:       pla
        cmp     n_cerca
        bne     @altra
        ldy     #0                      ; confronta il nome, per quanto è lungo
        sep     #$20
        .a8
:       cpy     nome_l
        beq     @trovata
        lda     [nome],y
        cmp     BUFFER_N + 5,y
        bne     :+
        iny
        cpy     #16
        bne     :-
@trovata:
        rep     #$21                    ; anche C = 0
        .a16
        rts
:       rep     #$20
        .a16
        bra     @altra
@stop:  lda     #0
@errore:
        rts
@fine:  lda     #E_NON_TROVATO
        sec
        rts

; Scrive una testata di tipo A con gli indirizzi X e Y e il nome del file.
scrivi_testata:
        jsr     riempi_testata
        ldx     #BREVI_TESTATA
        jmp     scrivi_blocco
riempi_testata:
        pha
        phx
        ldx     #LUNG_BUFFER - 2
        lda     #$2020
:       sta     BUFFER_N,x
        dex
        dex
        bpl     :-
        pla
        sta     BUFFER_N + 1
        sty     BUFFER_N + 3
        pla
        sep     #$20
        .a8
        sta     BUFFER_N
        ldy     #0
:       cpy     nome_l
        beq     :+
        lda     [nome],y
        sta     BUFFER_N + 5,y
        iny
        cpy     #LUNG_BUFFER - 5
        bne     :-
:       rep     #$20
        .a16
        jmp     nel_buffer

; --- Programmi ------------------------------------------------------------------------------
; LOAD: A = 0 legge, 1 confronta. Un programma rilocabile va all'indirizzo X del banco Y; gli
; altri, o tutti se l'indirizzo secondario è 1, a quello scritto nella testata. Il banco è Y se
; coincide con X, altrimenti 0. Restituisce fine in X e banco in Y.
k_load:
        entra
        and     #$00FF
        pha
        stz     stato
        jsr     solo_nastro
        plx
        jcs     @errore
        phx
        ldx     #0
        jsr     trova_testata
        plx
        bcs     @errore
        stx     n_verifica
        lda     BUFFER_N + 3
        sec
        sbc     BUFFER_N + 1
        beq     @vuoto
        sta     n_lung
        lda     S_X,s
        sta     n_dove
        lda     S_Y,s
        sta     n_dove + 2
        lda     BUFFER_N
        and     #$00FF
        cmp     #T_RILOCABILE
        bne     @assoluto
        lda     lfs_sec
        lsr
        bcc     @posto
@assoluto:
        lda     BUFFER_N + 1
        cmp     n_dove
        beq     @posto
        sta     n_dove
        stz     n_dove + 2
; Nel banco 0 si può scrivere solo dove non lavorano Kernal e BASIC.
        cmp     #$0400
        bcc     @memoria
        clc
        adc     n_lung
        bcs     @memoria
        cmp     #$1201
        bcc     @posto
        cmp     #$D001
        bcs     @memoria
        lda     n_dove
        cmp     #$2000
        bcc     @memoria
@posto: lda     n_dove
        clc
        adc     n_lung
        bcs     @memoria
        sta     S_X,s
        lda     n_dove + 2
        sta     S_Y,s
        ldx     #.loword(m_leggo)
        lda     n_verifica
        beq     :+
        ldx     #.loword(m_confronto)
:       jsr     avviso
        ldx     #1
        jsr     leggi_blocco
        bcs     @errore
        jmp     uscita_ok
@vuoto: lda     #ST_CORTO
        sta     stato
        jmp     uscita_ok
@memoria:
        lda     #E_MEMORIA
@errore:
        jmp     uscita_errore

; SAVE: scrive da A fino a X escluso, nel banco Y.
k_save:
        entra
        stz     stato
        jsr     solo_nastro
        bcs     @errore
        lda     S_A,s
        cmp     S_X,s
        lda     #E_QUANTITA             ; niente da registrare
        bcs     @errore
        ldx     #.loword(m_record)
        jsr     aspetta_tasto_n
        lda     #0
        bcs     @errore
        ldx     #.loword(m_scrivo)
        jsr     avviso
        jsr     avviso_nome
        lda     S_X,s
        tay
        lda     S_A,s
        tax
        lda     lfs_sec
        and     #1
        asl
        inc                             ; tipo 1, o 3 se l'indirizzo conta
        jsr     scrivi_testata
        bcs     @errore
        lda     S_A,s
        sta     n_dove
        lda     S_X,s
        sec
        sbc     n_dove
        sta     n_lung
        lda     S_Y,s
        sta     n_dove + 2
        ldx     #BREVI_DATI
        jsr     scrivi_blocco
        bcs     @errore
        jsr     forse_fine
        bcs     @errore
        jmp     uscita_ok
@errore:
        jmp     uscita_errore

; Con indirizzo secondario 2 o 3 segna la fine del nastro.
forse_fine:
        lda     lfs_sec
        and     #2
        bne     :+
        clc
        rts
:       lda     #T_FINE
        ldx     #0
        txy
        jsr     riempi_testata
        ldx     #BREVI_DATI
        jmp     scrivi_blocco

solo_nastro:                            ; C = 1 e A = errore se il dispositivo non è il nastro
        ldx     lfs_disp
        cpx     #1
        clc
        beq     @fatto
        lda     #E_DISPOSITIVO          ; tastiera e schermo non hanno programmi
        txy
        beq     :+
        cpx     #3
        beq     :+
        lda     #E_NON_C_E
:       sec
@fatto: rts

; --- File di dati ------------------------------------------------------------------------------
; Blocchi da 191 caratteri. Uno zero segna la fine.
apri_nastro:                            ; C = 1 e A = errore
        lda     lfs_sec
        bne     @scrive
        ldx     #1
        jsr     trova_testata
        bcs     @fatto
        lda     #LUNG_BUFFER
        sta     nf_posto
@fatto: rts
@scrive:
        ldx     #.loword(m_record)
        jsr     aspetta_tasto_n
        lda     #0
        bcs     @fatto
        ldx     #0
        txy
        lda     #T_FILE
        jsr     scrivi_testata
        bcs     @fatto
nuovo_blocco:
        lda     #1
        sta     nf_posto
        sep     #$20
        .a8
        lda     #T_DATI
        sta     BUFFER_N
        rep     #$20
        .a16
        clc
        rts

scrivi_carattere:                       ; A nel file; C = 1 e A = 0 con STOP
        ldx     nf_posto
        sep     #$20
        .a8
        sta     BUFFER_N,x
        rep     #$20
        .a16
        inx
        stx     nf_posto
        cpx     #LUNG_BUFFER
        bcs     svuota_blocco
        rts
svuota_blocco:
        jsr     nel_buffer
        ldx     #BREVI_DATI
        jsr     scrivi_blocco
        bcc     nuovo_blocco
        rts

chiudi_nastro:                          ; il file ha indirizzo secondario A
        sta     lfs_sec
        cmp     #0
        beq     @fatto
        lda     #0
        jsr     scrivi_carattere
        bcs     @errore
        ldx     nf_posto
        cpx     #1
        beq     :+
        jsr     svuota_blocco
        bcs     @errore
:       stz     nome_l
        jmp     forse_fine
@fatto: clc
@errore:
        rts

leggi_carattere:                        ; A dal file; C = 1 e A = 0 con STOP
        lda     stato
        and     #ST_FINE
        beq     :+
        lda     #13
        clc
        rts
:       jsr     @pronto
        bcs     @stop
        ldx     nf_posto
        lda     BUFFER_N,x
        and     #$00FF
        pha
        inc     nf_posto
        jsr     @pronto                 ; dopo c'è lo zero finale?
        plx
        bcs     @stop
        phx
        ldx     nf_posto
        lda     BUFFER_N,x
        and     #$00FF
        bne     :+
        lda     #ST_FINE
        tsb     stato
:       pla
        clc
@stop:  rts
@pronto:                                ; se il buffer è finito legge il blocco dopo
        lda     nf_posto
        cmp     #LUNG_BUFFER
        bcc     @ok
        jsr     nel_buffer
        ldx     #0
        jsr     leggi_blocco
        bcs     @stop
        lda     #1
        sta     nf_posto
        lda     BUFFER_N
        and     #$00FF
        cmp     #T_DATI
        beq     @ok
        stz     BUFFER_N + 1            ; non è un blocco di dati: il file finisce qui
        lda     #ST_FINE
        tsb     stato
@ok:    clc
        rts

; --- Messaggi ---------------------------------------------------------------------------------
; "avviso" scrive solo se SETMSG lo chiede, "messaggio" sempre. Sempre sullo schermo.
avviso: lda     messaggi
        beq     :+
messaggio:                              ; testo X del banco $80
        lda     a_disp
        pha
        stz     a_disp
        txa
        ldx     #^m_ok
        jsl     K_STROUT
        pla
        sta     a_disp
:       rts
avviso_nome:
        lda     messaggi
        beq     @fatto
        ldy     #0
:       cpy     nome_l
        beq     @fatto
        lda     [nome],y
        jsl     K_CHROUT
        iny
        bra     :-
@fatto: rts

m_play:         .byte   13, "PRESS PLAY ON TAPE", 0
m_record:       .byte   13, "PRESS RECORD & PLAY ON TAPE", 0
m_ok:           .byte   13, "OK", 0
m_cerco:        .byte   13, "SEARCHING", 0
m_per:          .byte   " FOR ", 0
m_trovato:      .byte   13, "FOUND ", 0
m_leggo:        .byte   13, "LOADING", 0
m_confronto:    .byte   13, "VERIFYING", 0
m_scrivo:       .byte   13, "SAVING ", 0
