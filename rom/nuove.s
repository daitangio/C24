; Le parti del BASIC 2.5 che nell'originale Microsoft non ci sono: lettura delle
; righe con le parole nuove, DO e LOOP, ELSE, BEGIN e BEND, numeri esadecimali,
; RENUMBER, estensioni su cartuccia, pulizia delle stringhe. Incluso da basic.s.

; --- File e nastro -------------------------------------------------------------------
; Errore A del Kernal; 0 vuol dire che si è premuto STOP.
ERRFILE:
        tax
        beq     FERMATO
        jmp     ERROR
FERMATO:
        jsr     IORELE
        lda     #0
        sec
        jmp     STOPC

; LOAD "nome", dispositivo, indirizzo secondario. Tutto è facoltativo: senza dispositivo si
; usa il nastro.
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
        stx     T1                      ; fine e banco
        sty     T2
        sep     #$10
        .i8
        bcs     ERRFILE
        jsl     K_READST
        ldx     VERCK
        beq     @letto
        and     #16
        beq     :+
        errore  ERRVER
:       ldx     CURLIN+1
        inx
        bne     :+
        scrivi  FATTO_OK
:       rts
@letto: and     #<~64
        beq     :+
        errore  ERRLO
:       lda     T2
        cmp     #BPRG
        bne     @altro
        largo
        ldx     T1
        cpx     #TXTMAX - 1
        bcs     @pieno
        lda     #0                      ; la fine c'è di sicuro
        sta     f:BASE,x
        sta     f:BASE+2,x
        sta     f:BASE+TXTTAB-1
        stretto
        jsr     LNKPRG
        ldx     CURLIN+1
        inx
        bne     @riparti
        jsr     RUNC
        jmp     READY
@altro: ldx     CURLIN+1                ; linguaggio macchina, nel banco 0
        inx
        beq     @fatto
@riparti:                               ; in un programma si riparte dall'inizio, e le
        ldwdi   TXTTAB-1                ; variabili restano
        stwd    TXTPTR
        jsr     SCORDA
        jsr     RESTOR
        jsr     STKINI
        jmp     NEWSTT
@fatto: rts
@pieno: stretto
        jsr     SCRTCH
        jmp     OMERR

; SAVE "nome", dispositivo, indirizzo secondario: 1 per ricaricare sempre allo stesso posto,
; 2 per segnare la fine del nastro, 3 per entrambi.
SAVE:   jsr     PARLOAD
        largo
        lda     #TXTTAB
        ldx     TXTEND
        ldy     #BPRG
        jsl     K_SAVE
        stretto
        jcs     ERRFILE
        rts

; OPEN file, dispositivo, indirizzo secondario, "nome"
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

; CMD file, ... scrive nel file, che resta l'uscita di PRINT e LIST fino a PRINT#.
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

INGRESSO:                               ; "file," di INPUT# e GET#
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
        beq     PARFINE
        jsr     LEGGINOME
        jsr     DOPO
        stx     DISPF
        jsr     DOPO
        stx     SECF
        jsr     CHRGOT
        beq     PARFINE
        jmp     SNERR
PAROPEN:
        jsr     PARBASE
        jsr     GETBYT
        stx     FILEF
        jsr     DOPO
        stx     DISPF
        cpx     #3
        bcc     :+
        dec     SECF                    ; 255 se manca
:       jsr     DOPO
        stx     SECF
        jsr     CHRGOT
        beq     PARFINE
        jsr     CHKCOM
        jsr     LEGGINOME
        bra     PARFINE

; Un parametro facoltativo dopo una virgola, in X. Se l'istruzione è finita non torna.
DOPO:   jsr     CHRGOT
        beq     :+
        jsr     CHKCOM
        jmp     GETBYT
:       pla
        pla
PARFINE:
        lda     FILEF
        ldx     DISPF
        ldy     SECF
        jsl     K_SETLFS
        lda     CURLIN+1                ; i messaggi solo nel modo diretto
        inc
        beq     :+
        lda     #0
        bra     :++
:       inc
:       jsl     K_SETMSG
        rts

PARBASE:                                ; nessun nome, nastro, indirizzo secondario 0
        ldx     #1
        stx     DISPF
        stz     SECF
        lda     #0
        bra     DAINOME
LEGGINOME:
        jsr     FRMEVL
        jsr     FRESTR
        cmp     #LUNG_NOME + 1
        bcc     :+
        errore  ERRLS
:       pha                             ; la stringa può sparire leggendo gli altri parametri
        tay
        beq     :++
:       dey
        lda     (INDEX),y
        sta     a:NOMEF,y
        tya
        bne     :-
:       pla
DAINOME:
        rep     #$10
        .i16
        ldx     #.loword(NOMEF)
        ldy     #BVAR
        jsl     K_SETNAM
        sep     #$10
        .i8
        rts

; --- Da testo a token ---------------------------------------------------------------
; Converte la riga in BUF, da TXTPTR in poi, e la lascia all'inizio di BUF. In
; uscita Y è la lunghezza più 4 e TXTPTR precede la riga.
CRUNCH: jml     [V_CRUNCH]
crunch_base:
        ldx     TXTPTR
        ldy     #4
        lda     #0
        sta     f:BUFL-1                ; niente prima della riga
        stz     DORES
@uno:   lda     f:BASE+BUF,x
        bpl     @basso
        cmp     #PI
        beq     @copia
        inx                             ; i caratteri con SHIFT si perdono
        bne     @uno
@basso: cmp     #' '
        beq     @copia
        sta     ENDCHR
        cmp     #34
        beq     @stringa
        bit     DORES
        bvs     @copia
        cmp     #'?'
        bne     :+
        lda     #PRINTK
        bne     @copia
:       cmp     #'0'
        bcc     @parola
        cmp     #60
        bcc     @copia
@parola:
        cmp     #'$'
        beq     @esa
        jsr     CERCA
        bcs     @trovata
        lda     f:BASE+BUF,x
        bra     @copia
@trovata:
        cmp     #DUETK                  ; due byte: il secondo è in T1
        bne     @copia
        iny
        sta     [BUFDST],y
        inx
        iny
        lda     T1
        sta     [BUFDST],y
        bra     @uno

@copia: inx
        iny
        sta     [BUFDST],y
        cmp     #0
        beq     @fine
        sec
        sbc     #':'
        beq     @dati
        cmp     #DATATK-':'
        bne     @rem
@dati:  sta     DORES                   ; dopo DATA niente token, fino ai due punti
@rem:   sec
        sbc     #REMTK-':'
        bne     @uno
        sta     ENDCHR                  ; dopo REM fino a fine riga
@fino:  lda     f:BASE+BUF,x
        beq     @copia
        cmp     ENDCHR
        beq     @copia
@stringa:
        iny
        sta     [BUFDST],y
        inx
        bne     @fino

; "$" dopo un nome fa parte del nome. Altrimenti comincia un numero esadecimale,
; le cui cifre non sono parole: $DEF0 non contiene DEF.
@esa:   lda     [BUFDST],y
        jsr     ALFANUM
        lda     #'$'
        bcs     @copia
:       iny
        sta     [BUFDST],y
        inx
        lda     f:BASE+BUF,x
        jsr     CIFRA
        jcc     @uno
        lda     f:BASE+BUF,x
        bra     :-

@fine:  tyx                             ; due zeri: dopo una riga diretta non c'è altro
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

; C = 1 se A è una lettera o una cifra.
ALFANUM:
        cmp     #'0'
        bcc     :+
        cmp     #'9'+1
        bcc     @si
        jmp     ISLETC
@si:    sec
:       rts

; Valore di una cifra esadecimale: C = 1 e A da 0 a 15, altrimenti C = 0.
CIFRA:  sec
        sbc     #'0'
        bcc     @no
        cmp     #10
        bcc     @si
        sbc     #'A'-'0'
        bcc     @no
        cmp     #6
        bcs     @no
        adc     #10
@si:    sec
        rts
@no:    clc
        rts

; Cerca nel buffer, dalla posizione X, la parola con cui comincia. C = 1 se c'è: A è
; il token (con DUETK, T1 il secondo byte) e X l'ultimo carattere. Conserva Y. Le
; parole della cartuccia vengono prima e si scrivono per intero; quelle del BASIC si
; abbreviano come nel V2, con SHIFT sulla seconda o terza lettera.
CERCA:  phy
        jsr     ESTENSIONE
        bcs     @base
        jsr     CONFRONTA
        bcc     @base
        ora     #$80
        sta     T1
        lda     #DUETK
        bra     @si
@base:  lda     #<RESLST
        ldy     #>RESLST
        jsr     @lista
        bcc     @nuove
        ora     #$80
        bra     @si
@nuove: lda     #<NUOVE
        ldy     #>NUOVE
        jsr     @lista
        bcc     @no
        phx
        tax
        clc
        adc     #BEGITK-P_BEGIN
        sta     T1                      ; serve solo per BEGIN e BEND
        lda     f:NUOVTK,x
        plx
@si:    ply
        sec
        rts
@no:    ply
        clc
        rts
@lista: stwd    T1
        lda     #^RESLST
        sta     T1+2
        clr     T1+3                    ; ammette le abbreviazioni

; Confronta la lista [T1] con il buffer da X in poi. C = 1 se trova la parola numero
; A; X è allora il suo ultimo carattere, altrimenti non cambia.
CONFRONTA:
        stz     COUNT
        rep     #$10
        .i16
        ldy     #0
        stx     T2
@parola:
        ldx     T2
@lettera:
        lda     [T1],y
        beq     @niente
        sec
        lda     f:BASE+BUF,x
        sbc     [T1],y
        beq     @uguale
        cmp     #$80
        bne     @altra
        lda     [T1],y                  ; ultima lettera, o abbreviazione
        bmi     @trovata
        bit     T1+3
        bpl     @trovata
@altra: lda     [T1],y
        iny
        asl
        bcc     @altra
        inc     COUNT
        bra     @parola
@uguale:
        lda     [T1],y
        bmi     @trovata
        inx
        iny
        bra     @lettera
@trovata:
        sep     #$11
        .i8
        lda     COUNT
        rts
        .i16
@niente:
        ldx     T2
        sep     #$10
        .i8
        clc
        rts

; Scrive la parola di un token nuovo (A), nella riga LOWTR alla posizione LSTPNT.
TOKENN: cmp     #DUETK
        beq     @doppio
        ldx     #N_NUOVE-1
:       cmp     f:NUOVTK,x
        beq     :+
        dex
        bpl     :-
        rts                             ; token sconosciuto
:       txa
        ldx     #1
        jmp     PAROLA
@doppio:
        inc     LSTPNT
        ldy     LSTPNT
        lda     [LOWTR],y
        bmi     @cartuccia
        sec
        sbc     #BEGITK
        cmp     #2
        bcs     @no
        adc     #P_BEGIN
        ldx     #1
        jmp     PAROLA
@cartuccia:
        and     #$7F
        pha
        jsr     ESTENSIONE
        plx
        bcs     @no
        rep     #$10
        .i16
        ldy     #0
        inx
:       dex
        beq     @questa
:       lda     [T1],y
        beq     @fine
        iny
        asl
        bcc     :-
        bra     :--
@questa:
        lda     [T1],y
        beq     @fine
        pha
        and     #$7F
        jsr     OUTDO
        iny
        pla
        bpl     @questa
@fine:  sep     #$10
        .i8
@no:    rts

; --- Scorrere il programma ------------------------------------------------------------
; Legge un elemento del testo e lo supera: A è il carattere o il token, 1 per BEGIN e 2
; per BEND. Stringhe, REM e DATA si saltano. C = 1 a fine riga, con TXTPTR sullo zero.
PASSO:  lda     [TXTPTR]
        beq     @fine
        cmp     #34
        beq     @virgolette
        cmp     #REMTK
        beq     @rem
        cmp     #DATATK
        beq     @data
        pha
        jsr     AVANTI
        pla
        cmp     #DUETK
        beq     @doppio
        clc
        rts
@virgolette:
        jsr     AVANTI
        lda     [TXTPTR]
        beq     @fine
        cmp     #34
        bne     @virgolette
        jsr     AVANTI
        bra     PASSO
@rem:   jsr     REM
@fine:  sec
        rts
@data:  jsr     DATA
        bra     PASSO
@doppio:
        lda     [TXTPTR]
        pha
        jsr     AVANTI
        pla
        sec
        sbc     #BEGITK-1
        cmp     #3
        bcc     :+
        lda     #3                      ; parola di una cartuccia
:       clc
        rts
AVANTI: inc     TXTPTR
        bne     :+
        inc     TXTPTR+1
:       rts
INDIETRO:
        lda     TXTPTR
        bne     :+
        dec     TXTPTR+1
:       dec     TXTPTR
        rts

; Dalla fine di una riga all'inizio del testo della successiva. C = 1 se non ce n'è.
RIGADOPO:
        lda     TXTPTR+1
        cmp     #BUFPAG
        beq     @fine
        ldy     #2
        lda     [TXTPTR],y
        beq     @fine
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
@fine:  sec
        rts

; Supera la fine del blocco appena aperto, contando quelli interni. T3 è l'elemento
; che apre, T3+1 quello che chiude, X l'errore se la chiusura manca. L'errore indica
; la riga in cui il blocco comincia.
SALTA:  stx     T5
        ldwd    CURLIN
        stwd    T4
        lda     #1
        sta     T5+1
@uno:   jsr     PASSO
        bcs     @riga
        cmp     T3
        bne     :+
        inc     T5+1
:       cmp     T3+1
        bne     @uno
        dec     T5+1
        bne     @uno
        rts
@riga:  jsr     RIGADOPO
        bcc     @uno
        ldwd    T4
        stwd    CURLIN
        ldx     T5
        jmp     ERROR
SALTABLOCCO:
        ldwdi   $0201                   ; BEGIN e BEND secondo PASSO
        stwd    T3
        ldx     #ERRNB
        bra     SALTA
SALTACICLO:
        lda     #DOTK
        sta     T3
        lda     #LOOPTK
        sta     T3+1
        ldx     #ERRNL
        bra     SALTA

; --- IF, ELSE, BEGIN, BEND --------------------------------------------------------------
IF:     jsr     FRMEVL
        jsr     CHRGOT
        cmp     #GOTOTK
        beq     OKGOTO
        synchk  THENTK
OKGOTO: lda     FACEXP
        bne     DOCOND
; Falso: si cerca ELSE nella stessa riga, saltando i blocchi. Un IF incontrato per
; strada si prende il primo ELSE che segue. BEND chiude il blocco in cui sta l'IF: da
; lì si riprende.
        stz     COUNT
@uno:   jsr     PASSO
        bcs     @fine
        cmp     #1
        bne     :+
        jsr     SALTABLOCCO
        bra     @uno
:       cmp     #2
        beq     RIPRENDI
        cmp     #IFTK
        bne     :+
        inc     COUNT
        bra     @uno
:       cmp     #ELSETK
        bne     @uno
        dec     COUNT
        bpl     @uno
        bra     DOCOND
@fine:  rts
DOCOND: jsr     CHRGOT                  ; un numero vuol dire GOTO
        bcs     :+
        jmp     GOTO
RIPRENDI:
        jsr     CHRGOT
:       jmp     GONE3

; Ci si arriva dopo la parte vera: si salta il resto della riga, compreso un blocco che
; continui sulle righe successive, fino all'eventuale BEND del blocco in cui sta ELSE.
ELSE:   jsr     PASSO
        bcs     :+
        cmp     #2
        beq     RIPRENDI
        cmp     #1
        bne     ELSE
        jsr     SALTABLOCCO
        bra     ELSE
:       rts

; Token di due byte: BEGIN, BEND o un comando della cartuccia. TXTPTR è sul secondo.
DUE:    cmp     #BEGITK
        beq     :+
        cmp     #BENDTK
        jne     COMANDO
:       jsr     CHRGET                  ; i due punti dopo BEGIN e BEND sono facoltativi
        jmp     GONE3

; --- DO, LOOP, EXIT ---------------------------------------------------------------------
DO:     lda     #DOTK
        jsr     SALVAQ
RIFAI:  jsr     CONDIZIONE
        bcs     FATTO
        lda     #DOTK                   ; condizione non rispettata: si passa oltre
        jsr     TROVAQ
        jsr     TOGLIQ
OLTRE:  jsr     SALTACICLO
        jmp     DATA                    ; anche oltre la condizione di LOOP
LOOP:   jsr     CERCADO
        ldwd    T2                      ; i FOR rimasti aperti dentro finiscono qui
        stwd    RPILA
        jsr     CONDIZIONE
        bcc     @basta
        ldwd    RPILA
        stwd    T2
        jsr     TORNAQ
        bra     RIFAI
@basta: ldwd    RPILA
        stwd    T2
        jmp     TOGLIQ
EXIT:   bne     FATTO                   ; non ha argomenti
        jsr     CERCADO
        jsr     TOGLIQ
        bra     OLTRE
FATTO:  rts

CERCADO:
        lda     #DOTK
        jsr     TROVAQ
        beq     FATTO
        errore  ERRLD

; WHILE o UNTIL, se ci sono. C = 1 se il ciclo deve proseguire.
CONDIZIONE:
        jsr     CHRGOT
        beq     @si
        cmp     #WHILTK
        beq     @while
        cmp     #UNTITK
        beq     @until
        jmp     SNERR
@while: jsr     @valuta
        beq     @no
@si:    sec
        rts
@until: jsr     @valuta
        beq     @si
@no:    clc
        rts
@valuta:
        jsr     CHRGET
        jsr     FRMNUM
        lda     FACEXP
        rts

; --- Numeri esadecimali --------------------------------------------------------------------
; Costante in un'espressione. Senza cifre è un errore.
ESADEC: jsr     FIN
        lda     COUNT
        jeq     SNERR
        rts

; Da FIN: legge fino a 6 cifre dopo "$". COUNT è il loro numero.
FINHEX: stz     COUNT
@uno:   jsr     CHRGET
        jsr     CIFRA
        bcc     @fine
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
        bra     @uno
@fine:  lda     #0
        sta     FACHO
        ldx     #160
        sec
        jsr     FLOATB
        jmp     CHRGOT

; HEX$: 4 cifre fino a 65535, poi 6.
HEXS:   jsr     CHKNUM
        lda     POKER+2                 ; come PEEK, non deve cambiare POKER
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
        jsr     @cifra
        pla
        and     #$0F
@cifra: cmp     #10
        bcc     :+
        adc     #'A'-'0'-11
:       adc     #'0'
        sta     LOFBUF,y
        iny
        rts

; Funzioni con token oltre quelli del V2.
FUNZN:  cmp     #HEXTK
        beq     @hex
        cmp     #DUETK
        beq     FUNZIONE
        jmp     SNERR
@hex:   jsr     CHRGET
        jsr     PARCHK
        jmp     HEXS

; --- Estensioni su cartuccia ------------------------------------------------------------------
; Tabella di una cartuccia:
;   numero dei comandi, numero delle funzioni (1 byte ciascuno)
;   indirizzo di ogni routine (3 byte), prima i comandi
;   nomi, con il bit 7 a 1 nell'ultima lettera, chiusi da uno zero
; EXTEND: A (16 bit) = indirizzo, X = banco. La cartuccia lo chiama all'avvio.
EXTEND: php
        rep     #$30
        .a16
        .i16
        sta     f:ESTTAB
        txa
        sep     #$20
        .a8
        sta     f:ESTTAB+2
        plp
        rtl
        .i8

; T1 = nomi delle parole, senza abbreviazioni. C = 1 se non c'è una cartuccia.
ESTENSIONE:
        lda     f:ESTTAB+2
        beq     @no
        jsr     TABELLA
        phx
        lda     [T1]                    ; 2 + 3 × (comandi + funzioni)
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
TABELLA:
        lda     f:ESTTAB
        sta     T1
        lda     f:ESTTAB+1
        sta     T1+1
        lda     f:ESTTAB+2
        sta     T1+2
        rts

; Comando: A è il secondo byte del token. La routine parte con registri a 8 bit, banco
; dati $03 e pagina diretta 0, che deve conservare, e con il carattere che segue in A
; come dopo CHRGET. Torna con RTL alla fine dei suoi argomenti.
COMANDO:
        and     #$7F
        tax
        lda     f:ESTTAB+2
        beq     @no
        jsr     TABELLA
        txa
        cmp     [T1]
        bcs     @no
        jsr     ROUTINE
        jsr     CHRGET
        bra     CHIAMA
@no:    jmp     SNERR

; Funzione: legge da sé anche le parentesi. Il risultato è in FAC, oppure una stringa
; fatta con PUTSTR.
FUNZIONE:
        jsr     CHRGET
        and     #$7F
        tax
        lda     f:ESTTAB+2
        beq     @no
        jsr     TABELLA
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
        bra     CHIAMA
@no:    jmp     SNERR

CHIAMA: phk
        pea     @torna-1
        jml     [SALTO]
@torna: rts

; SALTO = indirizzo della routine numero A della tabella T1.
ROUTINE:
        largo
        and     #$00FF
        sta     T2
        asl
        adc     T2
        inc
        inc
        tay
        lda     [T1],y
        sta     SALTO
        iny
        lda     [T1],y
        sta     SALTO+1
        stretto
        rts

; Voci della jump table per le cartucce. I registri sono quelli descritti per COMANDO.
x_chrget:                               ; CHRGET: carattere successivo in A
        jsr     CHRGET
        rtl
x_chrgot:                               ; CHRGOT: di nuovo quello attuale
        jsr     CHRGOT
        rtl
x_frmevl:                               ; FRMEVL: espressione in FAC; A = 0 numero, 255 stringa
        jsr     FRMEVL
        lda     VALTYP
        rtl
x_frmnum:                               ; FRMNUM: espressione numerica in FAC
        jsr     FRMNUM
        rtl
x_getbyt:                               ; GETBYT: espressione da 0 a 255 in X
        jsr     GETBYT
        rtl
x_getadr:                               ; GETADR: FAC come intero, A basso, Y medio, X alto
        jsr     GETADR
        lda     POKER
        ldy     POKER+1
        ldx     POKER+2
        rtl
x_synchr:                               ; SYNCHR: pretende il carattere A e lo supera
        jsr     SYNCHR
        rtl
x_ptrget:                               ; PTRGET: variabile, [Y,A] = indirizzo nel banco $03
        jsr     PTRGET
        rtl
x_getstr:                               ; GETSTR: stringa di FAC, A = lunghezza, [Y,X] = indirizzo
        jsr     FRESTR
        rtl
x_putnum:                               ; PUTNUM: FAC = intero, A basso, Y medio, X alto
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
x_putstr:                               ; PUTSTR: stringa da [Y,A], banco $03, chiusa da zero
        ldx     #BVAR
        stx     LITPTR+2
        ldx     #0
        stx     CHARAC
        stx     ENDCHR
        jsr     STRCOP
        rtl
x_error:                                ; ERROR: errore numero X, non torna
        jmp     ERROR

; --- Pulizia delle stringhe ----------------------------------------------------------------------
; Copia le stringhe in uso, una di seguito all'altra, nello stesso posto del banco di
; lavoro, poi riporta indietro tutto il blocco. Il tempo cresce con i caratteri in uso e
; non con il quadrato delle stringhe, come nel V2.
GARBA2: php
        largo
        lda     #MEMSIZ
        sta     T4
        ldx     #.loword(TEMPST)                ; temporanee
@temp:  txa
        sep     #$20
        .a8
        cmp     TEMPPT
        rep     #$20
        .a16
        beq     @semplici
        jsr     SPOSTA
        inx
        inx
        inx
        bra     @temp
@semplici:
        ldx     #VARTAB
@una:   cpx     ARYTAB
        beq     @matrici
        lda     a:0,x                   ; stringa: bit 7 solo nel secondo carattere
        and     #$8080
        cmp     #$8000
        bne     :+
        inx
        inx
        jsr     SPOSTA
        dex
        dex
:       txa
        clc
        adc     #7
        tax
        bra     @una
@matrici:
        cpx     STREND
        beq     @riporta
        txa
        clc
        adc     a:2,x
        sta     T5                      ; matrice successiva
        lda     a:0,x
        and     #$8080
        cmp     #$8000
        bne     @prossima
        lda     a:4,x                   ; i valori seguono le dimensioni
        and     #$00FF
        asl
        adc     #5
        stx     T3
        adc     T3
        tax
:       cpx     T5
        beq     @prossima
        jsr     SPOSTA
        inx
        inx
        inx
        bra     :-
@prossima:
        ldx     T5
        bra     @matrici
@riporta:
        lda     T4
        sta     FRETOP
        lda     #MEMSIZ
        sec
        sbc     T4
        beq     :+
        dec
        ldx     T4
        txy
        mvn     #BLAV, #BVAR
:       plp
        .a8
        .i8
        rts

; Copia nel banco di lavoro la stringa del descrittore X e ne aggiorna l'indirizzo.
SPOSTA: .a16
        .i16
        lda     a:0,x
        and     #$00FF
        beq     @vuota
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
        mvn     #BVAR, #BLAV
        plb
        plx
@vuota: rts
        .a8
        .i8

; --- RENUMBER ----------------------------------------------------------------------------------------
; RENUMBER inizio, passo, da riga. Il programma nuovo nasce nel banco di lavoro: se un
; riferimento non esiste, o qualcosa non ci sta, quello vecchio resta com'è.
;   T1 prossimo numero   T1+2 passo   T2 prima riga da cambiare   T4 riga in lettura
;   T5 posto in scrittura   VARPNT numero nuovo di partenza   ARYPNT quello della riga T4
RENUMB: ldwdi   10
        stwd    T1
        stwd    T1+2
        largo
        stz     T2
        stretto
        jsr     CHRGOT
        beq     @pronti
        cmp     #','
        beq     :+
        jsr     CHRGOT
        jsr     LINGET
        ldwd    LINNUM
        stwd    T1
:       jsr     @argomento
        beq     @pronti
        ldwd    LINNUM
        stwd    T1+2
        ora     LINNUM+1
        jeq     FCERR
        jsr     @argomento
        beq     @pronti
        ldwd    LINNUM
        stwd    T2
        jsr     CHRGOT
@pronti:
        beq     :+
        jmp     SNERR
; Un argomento facoltativo dopo una virgola. Z = 1 se la riga è finita.
@argomento:
        jsr     CHRGOT
        beq     @niente
        jsr     CHKCOM
        jsr     LINGET
        lda     #1
@niente:
        rts
:       largo
        lda     T1
        sta     VARPNT
        sta     ARYPNT
; Il primo numero nuovo deve superare quello della riga che precede; l'ultimo deve
; restare sotto 64000.
        ldx     #TXTTAB
        stz     T3                      ; righe da cambiare
@conta: lda     f:BASE,x
        beq     @contate
        lda     f:BASE+2,x
        cmp     T2
        bcs     :+
        cmp     T1
        bcc     :++
        stretto
        jmp     FCERR
        .a16
        .i16
:       inc     T3
:       lda     f:BASE,x
        tax
        bra     @conta
@contate:
        lda     T1
        ldy     T3
        beq     @scrivi
@ultimo:
        cmp     #64000
        bcs     @grande
        dey
        beq     @scrivi
        clc
        adc     T1+2
        bcc     @ultimo
@grande:
        stretto
        errore  ERRLN
        .a16
        .i16

@scrivi:
        lda     #TXTTAB
        sta     T5
        ldx     #TXTTAB
@riga:  stx     T4
        lda     f:BASE,x
        jeq     @fatto
        lda     f:BASE+2,x
        sta     CURLIN                  ; per l'eventuale errore
        lda     #$0101
        jsr     SCRIVI2
        lda     CURLIN
        cmp     T2
        bcc     :+
        lda     ARYPNT
:       jsr     SCRIVI2
        lda     T4
        clc
        adc     #4
        sta     TXTPTR
        stretto
@testo: lda     [TXTPTR]
        jsr     SCRIVI1
        jsr     AVANTI
        cmp     #0
        jeq     @finita
        cmp     #34
        beq     @stringa
        cmp     #REMTK
        beq     @rem
        cmp     #DATATK
        beq     @data
        cmp     #DUETK
        beq     @doppio
        ldx     #N_SALTI-1
:       cmp     f:SALTI,x
        beq     @numeri
        dex
        bpl     :-
        cmp     #GOTK
        bne     @testo
        jsr     COPIASPAZI              ; GO TO
        cmp     #TOTK
        bne     @testo
        jsr     COPIA1
@numeri:
        jsr     COPIASPAZI
        jsr     QNUM
        bcs     @virgola
        jsr     CHRGOT
        jsr     LINGET
:       jsr     INDIETRO                ; gli spazi dopo il numero restano
        lda     [TXTPTR]
        cmp     #' '
        beq     :-
        jsr     AVANTI
        largo
        lda     LINNUM
        jsr     NUOVO
        jsr     DECIMALE
        stretto
@virgola:
        jsr     COPIASPAZI
        cmp     #','
        bne     @testo
        jsr     COPIA1
        bra     @numeri
@stringa:
        lda     [TXTPTR]
        beq     @testo
        jsr     COPIA1
        cmp     #34
        bne     @stringa
        bra     @testo
@rem:   lda     [TXTPTR]
        beq     @testo
        jsr     COPIA1
        bra     @rem
@data:  jsr     DATAN                   ; fino alla fine dell'istruzione
        tyx
        jeq     @testo
:       jsr     COPIA1
        dex
        bne     :-
        jmp     @testo
@doppio:
        jsr     COPIA1
        jmp     @testo
@finita:
        largo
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
        jmp     @riga

@fatto: lda     #0
        jsr     SCRIVI2
        lda     T5                      ; tutto bene: torna al suo posto
        sec
        sbc     #TXTTAB+1
        ldx     #TXTTAB
        txy
        phb
        mvn     #BLAV, #BPRG
        plb
        stretto
        lda     #255
        sta     CURLIN+1
        jsr     LNKPRG
        jsr     RUNC
        jmp     READY

; Token seguiti da numeri di riga
SALTI:  .byte   GOTOTK, GOSUTK, THENTK, ELSETK, RUNTK
N_SALTI = * - SALTI

; LINNUM = numero nuovo della riga che aveva il numero A. Se la riga viene dopo quella in
; lettura si cerca da lì, altrimenti dall'inizio.
NUOVO:  .a16
        .i16
        sta     T3
        ldx     #TXTTAB
        ldy     VARPNT
        cmp     CURLIN
        bcc     :+
        ldx     T4
        ldy     ARYPNT
:       sty     T1
@cerca: lda     f:BASE,x
        beq     @manca
        lda     f:BASE+2,x
        cmp     T3
        beq     @trovata
        bcs     @manca
        cmp     T2
        bcc     :+                      ; resta com'è
        lda     T1
        clc
        adc     T1+2
        sta     T1
:       lda     f:BASE,x
        tax
        bra     @cerca
@trovata:
        cmp     T2
        bcc     :+
        lda     T1
:       sta     LINNUM
        rts
@manca: stretto
        errore  ERRUS
        .a16
        .i16

; Scrive LINNUM in cifre.
DECIMALE:
        ldx     #0
        ldy     #0                      ; 1 dopo la prima cifra
@cifra: lda     #'0'
        sta     T3
:       lda     LINNUM
        cmp     f:DECINE,x
        bcc     :+
        sbc     f:DECINE,x
        sta     LINNUM
        inc     T3
        bra     :-
:       cpx     #8                      ; l'ultima si scrive sempre
        beq     @scrivi
        cpy     #0
        bne     @scrivi
        lda     T3
        cmp     #'0'
        beq     @dopo
@scrivi:
        ldy     #1
        phx
        phy
        sep     #$30
        .a8
        .i8
        lda     T3
        jsr     SCRIVI1
        rep     #$30
        .a16
        .i16
        ply
        plx
@dopo:  inx
        inx
        cpx     #10
        bne     @cifra
        rts
DECINE: .word   10000, 1000, 100, 10, 1

SCRIVI2:
        ldx     T5
        sta     f:BLAV*$10000,x
        inx
        inx
        bra     :+
SCRIVI1:                                ; A a 8 bit; conserva A, X e Y
        .a8
        .i8
        phx
        rep     #$10
        .i16
        ldx     T5
        sta     f:BLAV*$10000,x
        inx
        stx     T5
        cpx     #TXTMAX
        bcs     @piena
        sep     #$10
        .i8
        plx
        rts
@piena: stretto
        jmp     OMERR
        .a16
        .i16
:       stx     T5
        rts
        .a8
        .i8

COPIA1: lda     [TXTPTR]
        jsr     SCRIVI1
        jsr     AVANTI
        rts
COPIASPAZI:                             ; in uscita A è il primo carattere che non è uno spazio
        lda     [TXTPTR]
        cmp     #' '
        bne     :+
        jsr     COPIA1
        bra     COPIASPAZI
:       rts
