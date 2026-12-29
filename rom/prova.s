; ROM di prova del C24: mongolfiere in linguaggio macchina.
;
; La CPU parte da qui all'accensione. Prepara la finestra video nel banco $01,
; poi:
;   - a ogni linea un interrupt cambia il colore del cielo;
;   - a ogni quadro il programma principale sposta 128 sprite.
;
; La pagina diretta sta su $D000: i registri del chip video si raggiungono con le
; istruzioni più corte. Il banco dati resta $01, dove ci sono grafica e variabili.

        .p816
        .smart  off

; Registri del chip video, come distanza da $D000
CONTROLLO  = $00
STATO      = $01
LINEA      = $02
BANCO      = $03
MAPPA      = $04
CARATTERI  = $06
SPRITE     = $08
PALETTE    = $0A
COLORE     = $0B

; Finestra video, nel banco $01
W_MAPPA    = $0000
W_CARATT   = $1000
W_TABELLA  = $3000
W_GRANDE   = $3400              ; mongolfiera 32x32
W_UCCELLO  = $3580              ; due immagini 8x8

; Variabili e tabelle copiate dalla ROM, sempre nel banco $01
posizione  = $F000              ; X in 64esimi di pixel, una parola per sprite
fase       = $F100              ; dondolio, indice in "seno"
velocita   = $F200
attributi  = $F300              ; dimensione e palette, pronti per la parola 0
altezza    = $F400
seno       = $F600              ; 256 parole
cielo      = $F800              ; 200 linee: 0, colore basso, colore alto, 0
prossimo   = $FC00              ; colore da scrivere al prossimo interrupt
riga       = $FC04              ; linea del prossimo interrupt
quadro     = $FC06              ; quadri dall'accensione
visto      = $FC08              ; ultimo quadro elaborato
scambio    = $FC0A

GRANDI     = 60                 ; le altre 68 sono uccelli
GIRO_G     = 720 * 64           ; ampiezza del percorso, in 64esimi
GIRO_U     = 760 * 64
STATO_RIGA = W_MAPPA + 24 * 160

        .segment "FONT"
        .incbin "dati/font.bin"

        .segment "DATI"
d_mappa:    .incbin "dati/mappa.bin"
d_mappa_f:
d_tess_a:   .incbin "dati/tessere-a.bin"    ; caratteri da 0 a 31
d_tess_a_f:
d_tess_b:   .incbin "dati/tessere-b.bin"    ; caratteri da 134 a 255
d_tess_b_f:
d_immagini: .incbin "dati/immagini.bin"
d_immagini_f:
d_palette:  .incbin "dati/palette.bin"      ; 128 colori
d_tabelle:  .incbin "dati/tabelle.bin"      ; da $F000 a $FB1F
d_tabelle_f:

; Copia un blocco dalla ROM alla finestra video. MVN cambia il banco dati: resta $01.
.macro copia da, fino, verso
        lda     #.loword(fino - da - 1)
        ldx     #.loword(da)
        ldy     #verso
        mvn     #^da, #$01
.endmacro

        .segment "CODICE"
        .a8
        .i8
avvio:
        sei
        clc
        xce                             ; modo nativo
        rep     #$38                    ; registri a 16 bit, niente decimale
        .a16
        .i16
        ldx     #$1FFF
        txs
        lda     #$D000
        tcd

        stz     CONTROLLO               ; video spento; azzera anche STATO
        lda     #W_MAPPA
        sta     MAPPA
        lda     #W_CARATT
        sta     CARATTERI
        lda     #W_TABELLA
        sta     SPRITE

        copia   d_mappa, d_mappa_f, W_MAPPA + 16 * 160
        copia   d_tess_a, d_tess_a_f, W_CARATT
        copia   d_tess_b, d_tess_b_f, W_CARATT + 134 * 32
        copia   d_immagini, d_immagini_f, W_GRANDE
        copia   d_tabelle, d_tabelle_f, posizione

; Le prime 16 righe sono cielo: spazi con la palette 0.
        lda     #' '
        ldx     #16 * 160 - 2
:       sta     a:W_MAPPA,x
        dex
        dex
        bpl     :-

; Il font passa da 1 a 3 bit per pixel: un byte ogni 4, il resto è già zero.
        ldx     #32 * 8
        ldy     #32 * 32
        sep     #$20
        .a8
:       lda     f:$804000,x
        sta     W_CARATT,y
        iny
        iny
        iny
        iny
        inx
        cpx     #134 * 8
        bne     :-

        stz     PALETTE
        ldx     #0
:       lda     f:d_palette,x
        sta     COLORE
        inx
        cpx     #256
        bne     :-

        lda     #$01
        sta     BANCO
        rep     #$20
        .a16

; Immagine di ogni sprite e altezza iniziale; il resto lo scrive ogni quadro.
        ldx     #0
        ldy     #0
:       lda     altezza,x
        sta     W_TABELLA + 2,y
        lda     #W_GRANDE
        sta     W_TABELLA + 4,y
        tya
        clc
        adc     #6
        tay
        inx
        inx
        cpx     #256
        bne     :-

        stz     quadro
        stz     visto
        jsr     muovi_grandi
        jsr     muovi_uccelli

; Primo interrupt alla linea 0.
        stz     riga
        lda     cielo
        sta     prossimo
        lda     cielo + 2
        sta     prossimo + 2
        sep     #$20
        .a8
        stz     LINEA
        lda     STATO                   ; annulla le richieste vecchie
        lda     #%00001011              ; video, sprite, interrupt di linea
        sta     CONTROLLO
        rep     #$20
        .a16
        cli

principale:
        lda     quadro
        cmp     visto
        bne     nuovo
        wai
        bra     principale
nuovo:
        sta     visto
        jsr     muovi_grandi
        jsr     muovi_uccelli
        jsr     scrivi_quadro
        bra     principale

; Le mongolfiere vanno verso destra e dondolano.
muovi_grandi:
        ldx     #0
        ldy     #0
@uno:   lda     posizione,x
        clc
        adc     velocita,x
        cmp     #GIRO_G
        bcc     :+
        sbc     #GIRO_G
:       sta     posizione,x
        lsr
        lsr
        lsr
        lsr
        lsr
        lsr
        sec
        sbc     #40                     ; entra dal bordo sinistro
        and     #$03FF
        ora     attributi,x
        sta     W_TABELLA,y

        lda     fase,x
        inc
        inc
        and     #$01FE
        sta     fase,x
        phx
        tax
        lda     seno,x
        plx
        clc
        adc     altezza,x
        and     #$00FF
        sta     W_TABELLA + 2,y

        tya
        clc
        adc     #6
        tay
        inx
        inx
        cpx     #GRANDI * 2
        bne     @uno
        rts

; Gli uccelli vanno verso sinistra e battono le ali ogni 8 quadri.
muovi_uccelli:
        lda     quadro
        asl
        asl                             ; bit 3 di quadro -> bit 5, cioè 32 byte
        and     #$0020
        sta     scambio
        ldx     #GRANDI * 2
        ldy     #GRANDI * 6
@uno:   lda     posizione,x
        sec
        sbc     velocita,x
        bcs     :+
        adc     #GIRO_U
:       sta     posizione,x
        lsr
        lsr
        lsr
        lsr
        lsr
        lsr
        sec
        sbc     #60
        and     #$03FF
        ora     attributi,x
        sta     W_TABELLA,y
        lda     scambio
        eor     #$0020                  ; il vicino ha le ali all'opposto
        sta     scambio
        clc
        adc     #W_UCCELLO
        sta     W_TABELLA + 4,y
        tya
        clc
        adc     #6
        tay
        inx
        inx
        cpx     #256
        bne     @uno
        rts

; Contatore dei quadri in esadecimale, alla fine dell'ultima riga.
scrivi_quadro:
        lda     quadro
        ldx     #3 * 2
@cifra: pha
        and     #$000F
        cmp     #10
        bcc     :+
        adc     #'A' - '0' - 11         ; il riporto è 1
:       adc     #'0'
        ora     #$2200                  ; palette 2, davanti agli sprite
        sta     STATO_RIGA + 75 * 2,x
        pla
        lsr
        lsr
        lsr
        lsr
        dex
        dex
        bpl     @cifra
        rts

; Interrupt di linea. Prima scrive il colore già pronto, entro l'HBlank; poi
; prepara quello della linea successiva.
interrupt:
        rep     #$30
        pha
        lda     prossimo                ; 0 e byte basso del colore...
        sta     PALETTE                 ; ...finiscono in $D00A e $D00B
        sep     #$20
        .a8
        lda     prossimo + 2
        sta     COLORE
        lda     STATO                   ; la lettura annulla la richiesta
        rep     #$20
        .a16
        phx
        lda     riga
        bne     :+
        inc     quadro                  ; la linea 0 apre un quadro
:       inc
        cmp     #200
        bcc     :+
        lda     #0
:       sta     riga
        sep     #$20
        .a8
        sta     LINEA
        rep     #$20
        .a16
        asl
        asl
        tax
        lda     cielo,x
        sta     prossimo
        lda     cielo + 2,x
        sta     prossimo + 2
        plx
        pla
        rti

niente: rti

        .segment "VETTORI"
; Modo nativo: COP, BRK, ABORT, NMI, riservato, IRQ
        .addr   niente, niente, niente, niente, niente, interrupt
        .res    4, $FF
; Modo emulazione: COP, riservato, ABORT, NMI, RESET, IRQ/BRK
        .addr   niente, niente, niente, niente, avvio, niente
