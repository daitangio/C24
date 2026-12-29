; Kernal del C24: avvio, schermo, tastiera, orologio e interrupt.
;
; I programmi lo chiamano con JSL alla jump table da $00:FE00, da qualsiasi banco
; e con registri di qualsiasi larghezza. Ogni voce conserva tutti i registri,
; tranne quelli in cui restituisce un risultato.
;
; Il codice gira nel banco $80, con registri a 16 bit, banco dati 0 e pagina
; diretta propria in $0200. La pagina zero resta ai programmi.

        .p816
        .smart  off
        .macpack longbranch
        .include "dati/kernal.inc"
        .include "dati/basic.inc"
        .import error_base, main_base, crunch_base, lista_base, gone_base, eval_base, usr_base

; Chip video
PPU_CONTROLLO = $D000
PPU_STATO     = $D001
PPU_BANCO     = $D003
PPU_MAPPA     = $D004
PPU_CARATT    = $D006
PPU_SPRITE    = $D008
PPU_PALETTE   = $D00A
PPU_COLORE    = $D00B

; CIA e SID
SID           = $D400
CIA1_PRA      = $DC00
CIA1_PRB      = $DC01
CIA1_DDRA     = $DC02
CIA1_TA       = $DC04
CIA1_TB       = $DC06
CIA1_ICR      = $DC0D
CIA1_CRA      = $DC0E
CIA1_CRB      = $DC0F
CIA2_PRA      = $DD00
CIA2_DDRA     = $DD02
CIA2_ICR      = $DD0D
CIA2_CRA      = $DD0E

MAPPA         = W_BANCO * $10000 + W_MAPPA
TABELLA       = W_BANCO * $10000 + W_SPRITE
CARTUCCIA     = $400000

PAGINA        = $0200           ; pagina diretta del Kernal
PILA          = $1FFF           ; cima dello stack

RIGHE         = 25
COLONNE       = 80
BYTE_RIGA     = COLONNE * 2
ULTIMA        = RIGHE - 1

; Il timer A della CIA 1 dà 60 interrupt al secondo in NTSC e in PAL.
TIMER_NTSC    = 17044           ; 1.022.727 Hz / 60 - 1
TIMER_PAL     = 16307           ; 978.454 Hz / 60 - 1
GIORNO        = 24 * 60 * 60 * 60

LAMPEGGIO     = 20              ; tempi in sessantesimi di secondo
RITARDO       = 24              ; prima di ripetere un tasto
OGNI          = 4               ; tra una ripetizione e l'altra
MAX_TASTI     = 10
MAX_FILE      = 10

; ---------------------------------------------------------------------------
        .segment "PAGINA" : zeropage

tasto_stop:  .res 2             ; K_STKEY: bit 7 a 1 mentre RUN/STOP è premuto
a_disp:      .res 2             ; K_DFLTO: dispositivo di uscita, 0 o 3 per lo schermo
da_disp:     .res 2             ; K_DFLTN: dispositivo di ingresso
        .assert da_disp + PAGINA = K_DFLTN, lderror, "K_DFLTN fuori posto"
        .assert tasto_stop + PAGINA = K_STKEY, lderror, "K_STKEY fuori posto"
        .assert a_disp + PAGINA = K_DFLTO, lderror, "K_DFLTO fuori posto"

schermo:                        ; azzerato da CINT
carattere:   .res 2
colonna:     .res 2
riga:        .res 2
attributo:   .res 2             ; byte alto delle celle scritte
inverso:     .res 2             ; $80 dopo RVS ON
virgolette:  .res 2             ; 1 tra virgolette: i controlli si vedono
inserimenti: .res 2             ; posti aperti con INST
editor:      .res 2             ; 1 mentre si scrive una riga in CHRIN
lettura:     .res 2             ; 1 mentre CHRIN restituisce la riga
leggi_ora:   .res 2
leggi_fine:  .res 2
inizio_r:    .res 2             ; dove è cominciato l'inserimento
inizio_c:    .res 2
cur_acceso:  .res 2
cur_visto:   .res 2             ; 1 se la cella del cursore è invertita
cur_conta:   .res 2
cur_cella:   .res 2             ; cella originale sotto il cursore
puntatore:   .res 4             ; riga del cursore nella mappa, a 24 bit
continua:    .res (RIGHE + 1) * 2 ; 1 se la riga prosegue quella sopra
schermo_fine:

tasti:                          ; azzerato da IOINIT
adesso:      .res 8             ; un bit per tasto premuto
prima:       .res 8             ; lettura precedente
nuovi:       .res 2
strato:      .res 2             ; 0, 64, 128 o 192: tabella dei codici
modo:        .res 2             ; 1 = lettere scambiate
insieme:     .res 2             ; 1 se C= e SHIFT erano già premuti
rip_tasto:   .res 2             ; tasto da ripetere, $FFFF se nessuno
rip_conta:   .res 2
n_tasti:     .res 2
testa:       .res 2
coda:        .res 16
tasti_fine:

orologio:    .res 4             ; sessantesimi di secondo
tmp:         .res 2
tmp2:        .res 2
tmp3:        .res 2
testo:       .res 4
testo2:      .res 4

; File
stato:       .res 2             ; READST
messaggi:    .res 2
n_file:      .res 2
f_numeri:    .res MAX_FILE
f_disp:      .res MAX_FILE
lfs_file:    .res 2
lfs_disp:    .res 2
lfs_sec:     .res 2
nome:        .res 4
nome_l:      .res 2

; Nastro
n_blocco:    .res 2             ; motore fermo finché il tasto non si alza
n_sp:        .res 2             ; stack a cui tornare con STOP...
n_sp2:       .res 2             ; ...e allo scadere di n_limite
n_limite:    .res 2
n_dove:      .res 4             ; dati del blocco e loro lunghezza
n_lung:      .res 2
n_verifica:  .res 2
n_fretta:    .res 2
n_cerca:     .res 2
n_stato:     .res 2
n_copia:     .res 2
n_posto:     .res 2
n_soglia0:   .res 2             ; differenza minima tra i due impulsi di un bit
n_passo:     .res 2             ; tempo di un byte
nf_posto:    .res 2             ; prossimo carattere del file di dati
n_conti:                        ; azzerati a ogni blocco
n_errori:    .res 2
n_prossimo:  .res 2
n_rimasti:   .res 2
n_diversi:   .res 2
n_eccesso:   .res 2
n_passata:   .res 2
n_somma:     .res 2             ; byte di controllo
n_xor:       .res 2             ; XOR di quelli letti finora
n_conti_fine:

; Con il nastro in moto non si scrive sullo schermo: queste ne usano le variabili.
n_byte       = tmp
n_conta      = tmp2
n_icr        = tmp3
n_tempo      = testo
n_breve      = testo + 2
n_soglia1    = testo2
n_soglia2    = testo2 + 2

; ---------------------------------------------------------------------------
; Ingresso e uscita delle voci. Dopo "entra" i registri di chi chiama stanno
; sullo stack a queste distanze: per restituire un valore lo si scrive lì.
S_Y = 1
S_X = 3
S_A = 5
S_P = 10

.macro pagina_kernal
        pea     PAGINA
        pld
        pea     $0000
        plb
        plb
.endmacro

.macro entra
        php
        rep     #$38
        .a16
        .i16
        phb
        phd
        pha
        phx
        phy
        pagina_kernal
.endmacro

.macro voce nome, routine
        .assert * = nome, lderror, "voce fuori posto nella jump table"
        jml     routine
.endmacro
.macro voce_vettore nome, vettore
        .assert * = nome, lderror, "voce fuori posto nella jump table"
        jml     [vettore]
        nop
.endmacro

        .segment "SALTI"
        voce    K_CINT, k_cint
        voce    K_IOINIT, k_ioinit
        voce    K_RESTOR, k_restor
        voce_vettore K_CHROUT, V_CHROUT
        voce_vettore K_CHRIN, V_CHRIN
        voce_vettore K_GETIN, V_GETIN
        voce_vettore K_STOP, V_STOP
        voce    K_STROUT, k_strout
        voce    K_PLOT, k_plot
        voce    K_CURSOR, k_cursor
        voce    K_COLOR, k_color
        voce    K_RDTIM, k_rdtim
        voce    K_SETTIM, k_settim
        voce    K_SETLFS, k_setlfs
        voce    K_SETNAM, k_setnam
        voce    K_SETMSG, k_setmsg
        voce    K_READST, k_readst
        voce    K_OPEN, k_open
        voce    K_CLOSE, k_close
        voce    K_CHKIN, k_chkin
        voce    K_CHKOUT, k_chkout
        voce    K_CLRCHN, k_clrchn
        voce    K_CLALL, k_clall
        voce    K_LOAD, k_load
        voce    K_SAVE, k_save
        .repeat 64 - N_VOCI
        jml     assente
        .endrepeat

; Ingresso degli interrupt. Il vettore in RAM viene prima di ogni salvataggio:
; un programma può quindi rispondere a un interrupt di linea entro l'HBlank.
        .segment "BASSO"
        .a8
        .i8
accensione:
        sei
        clc
        xce
        jml     avvio
irq_nativo:     jml     [V_IRQ]
nmi_nativo:     jml     [V_NMI]
brk_nativo:     jml     [V_BRK]
niente:         rti

        .segment "VETTORI"
; Modo nativo: COP, BRK, ABORT, NMI, riservato, IRQ
        .addr   niente, brk_nativo, niente, nmi_nativo, niente, irq_nativo
        .res    4, $FF
; Modo emulazione: COP, riservato, ABORT, NMI, RESET, IRQ/BRK
        .addr   niente, niente, niente, niente, accensione, niente

; ---------------------------------------------------------------------------
; Avvio
        .segment "KERNAL"
        .a16
        .i16
avvio:
        rep     #$38
        ldx     #PILA
        txs
        pagina_kernal
        sep     #$20
        .a8
        stz     PPU_CONTROLLO
        rep     #$20
        .a16
        ldx     #$01FE                  ; pagina del Kernal e vettori
:       stz     a:PAGINA,x
        dex
        dex
        bpl     :-
        jsr     vettori
        jsr     ingressi
        jsr     video

        lda     f:CARTUCCIA
        cmp     #$4143                  ; "CA"
        bne     @basic
        lda     f:CARTUCCIA + 2
        cmp     #$5452                  ; "RT"
        bne     @basic
        jsl     CARTUCCIA + 4
        rep     #$38
        pagina_kernal
@basic:
        jsr     accendi
        cli
        jml     B_COLD

; STOP + RESTORE e BRK: si riparte senza toccare i programmi in memoria.
riparti:
        sei
        rep     #$38
        ldx     #PILA
        txs
        pagina_kernal
        jsr     vettori
        jsr     ingressi
        jsr     video
        jsr     accendi
        stz     n_file
        stz     da_disp
        stz     a_disp
        cli
        jml     B_WARM

assente:                                ; voci libere della jump table
        sec
        rtl

; Uscita comune delle voci.
uscita:
        ply
        plx
        pla
        pld
        plb
        plp
        rtl

; Come "uscita", con Z = 1 se il byte basso di A è zero: i due XBA regolano i
; flag su 8 bit senza badare alla larghezza di A.
uscita_z:
        ply
        plx
        pla
        pld
        plb
        plp
        xba
        xba
        rtl

; RESTOR: rimette i vettori in RAM.
k_restor:
        entra
        jsr     vettori
        bra     uscita

vettori:
        php
        sei
        sep     #$20
        .a8
        ldx     #vettori_rom_fine - vettori_rom - 1
:       lda     f:vettori_rom,x
        sta     a:V_IRQ,x
        dex
        bpl     :-
        plp
        .a16
        rts

vettori_rom:
        .faraddr irq_base, nmi_base, riparti
        .faraddr k_chrout, k_chrin, k_getin, k_stop
        .faraddr error_base, main_base, crunch_base, lista_base, gone_base, eval_base, usr_base
vettori_rom_fine:

; IOINIT: CIA, SID e tastiera. Avvia l'interrupt a 60 Hz.
k_ioinit:
        entra
        jsr     ingressi
        jmp     uscita

ingressi:
        php
        sei
        ldx     #tasti_fine - tasti - 2
:       stz     tasti,x
        dex
        dex
        bpl     :-
        dec     rip_tasto               ; nessuno

        ldx     #$3E                    ; SID muti
:       stz     SID,x
        dex
        dex
        bpl     :-

        lda     #$0000
        sta     CIA1_CRA                ; timer fermi
        sta     CIA2_CRA
        lda     #MOTORE_FERMO
        sta     CIA2_PRA
        lda     #$00FF                  ; A in uscita, B in ingresso
        sta     CIA1_DDRA
        lda     #$0005                  ; nastro: scrittura e motore in uscita
        sta     CIA2_DDRA
        sep     #$20
        .a8
        lda     #$7F
        sta     CIA1_ICR
        sta     CIA2_ICR
        lda     CIA1_ICR
        lda     CIA2_ICR
        lda     PPU_STATO
        and     #$08
        rep     #$20
        .a16
        bne     @pal
        lda     #TIMER_NTSC
        bra     :+
@pal:   lda     #TIMER_PAL
:       sta     CIA1_TA
        sep     #$20
        .a8
        lda     #$81
        sta     CIA1_ICR
        lda     #$11
        sta     CIA1_CRA
        plp
        .a16
        rts

; ---------------------------------------------------------------------------
; CINT: rimette lo schermo com'è all'accensione.
k_cint:
        entra
        sei
        jsr     video
        jsr     accendi
        jmp     uscita

video:
        sep     #$20
        .a8
        stz     PPU_CONTROLLO
        lda     #W_BANCO
        sta     PPU_BANCO
        rep     #$20
        .a16
        lda     #W_MAPPA
        sta     PPU_MAPPA
        lda     #W_CARATT
        sta     PPU_CARATT
        lda     #W_SPRITE
        sta     PPU_SPRITE

        ldx     #schermo_fine - schermo - 2
:       stz     schermo,x
        dex
        dex
        bpl     :-
        lda     #W_BANCO
        sta     puntatore + 2
        sta     testo + 2
        sta     testo2 + 2
        lda     #$0100                  ; palette 1, bianco
        sta     attributo

; Palette: il colore 0 è lo sfondo, gli altri sono gli 8 inchiostri a partire
; da quello della palette.
        sep     #$20
        .a8
        stz     PPU_PALETTE
        rep     #$20
        .a16
        ldy     #0
@colore:
        tya
        and     #$0007
        beq     @sfondo
        sta     tmp
        tya
        lsr
        lsr
        lsr
        clc
        adc     tmp
        dec
        and     #$0007
        asl
        tax
        lda     f:inchiostri,x
        bra     :+
@sfondo:
        lda     f:sfondo
:       sep     #$20
        .a8
        sta     PPU_COLORE
        xba
        sta     PPU_COLORE
        rep     #$20
        .a16
        iny
        cpy     #128
        bne     @colore

; Font: da 1 a 3 bit per pixel. Ogni riga ha 4 byte e basta il primo. I glifi da
; 128 a 255 sono gli stessi con sfondo e inchiostro scambiati.
        lda     #W_CARATT
        sta     testo
        lda     #W_CARATT + 128 * 32
        sta     testo2
        ldx     #0
        ldy     #0
:       lda     f:font,x
        and     #$00FF
        sta     [testo],y
        eor     #$00FF
        sta     [testo2],y
        iny
        iny
        lda     #0
        sta     [testo],y
        sta     [testo2],y
        iny
        iny
        inx
        cpx     #128 * 8
        bne     :-

; Sprite nascosti sotto lo schermo.
        ldx     #0
:       lda     #0
        sta     f:TABELLA,x
        sta     f:TABELLA + 4,x
        lda     #200
        sta     f:TABELLA + 2,x
        txa
        clc
        adc     #6
        tax
        cpx     #128 * 6
        bne     :-
        jmp     pulisci

; Accende il video all'inizio di un VBlank. Il chip fa così in tempo a leggere
; tabella sprite e prima riga, e il primo quadro è già giusto.
accendi:
        sep     #$20
        .a8
:       lda     PPU_STATO
        lsr
        bcs     :-
:       lda     PPU_STATO
        lsr
        bcc     :-
        lda     #$03                    ; video e sprite
        sta     PPU_CONTROLLO
        rep     #$20
        .a16
        rts

.macro rgb rosso, verde, blu
        .word   (rosso >> 3) | ((verde >> 3) << 5) | ((blu >> 3) << 10)
.endmacro
sfondo:         rgb $10, $40, $50
inchiostri:     rgb $08, $10, $18       ; nero
                rgb $F8, $F0, $D8       ; bianco
                rgb $F0, $60, $58       ; rosso
                rgb $70, $D8, $D0       ; ciano
                rgb $D0, $90, $E8       ; viola
                rgb $80, $D0, $68       ; verde
                rgb $68, $A0, $F8       ; blu
                rgb $F8, $D0, $50       ; giallo

; COLOR: colore A (15 bit) nella voce X della palette, da 0 a 127. Da 128 in su
; cambia lo sfondo, cioè il colore 0 delle 8 palette di testo.
k_color:
        entra
        cpx     #128
        bcs     @sfondo
        jsr     metti_colore
        jmp     uscita
@sfondo:
        ldx     #0
:       jsr     metti_colore
        pha
        txa
        clc
        adc     #8
        tax
        pla
        cpx     #64
        bne     :-
        jmp     uscita

metti_colore:                           ; conserva A e X
        php
        sei
        pha
        txa
        asl
        sep     #$20
        .a8
        sta     PPU_PALETTE
        lda     1,s
        sta     PPU_COLORE
        lda     2,s
        sta     PPU_COLORE
        rep     #$20
        .a16
        pla
        plp
        rts

; ---------------------------------------------------------------------------
; CHROUT: scrive il carattere A nel dispositivo di uscita.
k_chrout:
        entra
        and     #$00FF
        ldx     a_disp
        dex
        beq     @nastro
        jsr     scrivi_uno
        ldx     a_disp
        beq     :+
        jmp     uscita_ok
:       jmp     uscita
@nastro:
        jsr     scrivi_carattere
        bcs     :+
        jmp     uscita_ok
:       jmp     uscita_errore

; STROUT: scrive il testo all'indirizzo A del banco X, fino a uno zero.
k_strout:
        entra
        txy
        tax
:       sty     testo + 2               ; CHROUT può cambiare il puntatore
        stx     testo
        lda     [testo]
        and     #$00FF
        beq     :+
        jsl     K_CHROUT
        inx
        bne     :-
        iny                             ; il testo continua nel banco seguente
        bra     :-
:       jmp     uscita

; Toglie il cursore prima di scrivere e lo rimette dopo.
scrivi_uno:
        ldx     lettura                 ; scrivere interrompe la lettura di CHRIN
        beq     :+
        stz     lettura
        stz     virgolette
:       ldx     cur_acceso
        beq     stampa
        pha
        jsr     cursore_via
        pla
        jsr     stampa
        jmp     cursore_su

stampa:
        sta     carattere
        cmp     #13
        beq     @ritorno
        cmp     #141
        bne     :+
@ritorno:
        jmp     ritorno
:       bit     #$0060                  ; 32-127 e 160-255 si vedono
        bne     normale

; Codice di controllo. Tra virgolette e nei posti aperti con INST si mostra,
; invece di eseguirlo. DEL agisce comunque tra virgolette, INST dopo un altro INST.
        cmp     #20
        beq     @del
        cmp     #148
        beq     @inst
        ldx     virgolette
        bne     mostra
@del:   ldx     inserimenti
        bne     mostra
        bra     esegui
@inst:  ldx     virgolette
        bne     mostra
esegui:
        cmp     #$0080
        bcc     :+
        sbc     #$0060                  ; 128-159 seguono 0-31
:       asl
        tax
        jmp     (controlli,x)

; Un controllo appare come lettera inversa: 0-31 da "@", 128-159 da "`".
mostra:
        cmp     #$0080
        and     #$001F
        bcc     :+
        ora     #$0020
:       ora     #$00C0
        bra     metti

normale:
        cmp     #$22                    ; virgolette
        bne     :+
        lda     virgolette
        eor     #$0001
        sta     virgolette
        lda     #$22
:       cmp     #127
        bcc     @glifo
        bne     :+
        lda     #223                    ; 127 vale 223, come nel C64
:       tax
        lda     f:glifi_alti - 160,x
        and     #$00FF
@glifo: ora     inverso

metti:                                  ; glifo A nella cella del cursore
        ora     attributo
        pha
        lda     colonna
        asl
        tay
        pla
        sta     [puntatore],y
        lda     inserimenti
        beq     avanza
        dec     inserimenti

; Una riga di testo può occupare due righe dello schermo, cioè 160 caratteri.
avanza:
        inc     colonna
        lda     colonna
        cmp     #COLONNE
        bcc     @fatto
        stz     colonna
        lda     riga
        asl
        tax
        lda     continua + 2,x
        ora     continua,x
        bne     scendi
        lda     editor
        beq     :+
        jsr     estendi
        bra     scendi
:       jsr     scendi
        lda     riga
        asl
        tax
        lda     #1
        sta     continua,x
        stz     continua + 2,x
@fatto: rts

ritorno:
        stz     inserimenti
        stz     inverso
        stz     virgolette
        stz     colonna
        jsr     ultima_riga
        sta     riga

scendi:
        lda     riga
        cmp     #ULTIMA
        bcc     :+
        jsr     scorri
        bra     calcola
:       inc     riga

calcola:                                ; indirizzo della riga del cursore
        lda     riga
        jsr     per_riga
        sta     puntatore
        rts

per_riga:                               ; A = A * 160
        asl
        asl
        asl
        asl
        asl
        sta     tmp
        asl
        asl
        adc     tmp
        rts

ultima_riga:                            ; ultima riga del testo sotto il cursore
        lda     riga
        asl
        tax
        lda     riga
        ldy     continua + 2,x
        beq     :+
        inc
:       rts

prima_riga:                             ; prima riga del testo che passa per A
        asl
        tax
        lsr
        ldy     continua,x
        beq     :+
        dec
:       rts

fine_testo:                             ; distanza dell'ultima cella del testo
        jsr     ultima_riga
        inc
        jsr     per_riga
        dec
        dec
        rts

cella_cursore:                          ; X = distanza della cella del cursore
        lda     colonna
        asl
        clc
        adc     puntatore
        tax
        rts

; Sposta tutto in su di una riga.
scorri:
        lda     #ULTIMA * BYTE_RIGA - 1
        ldx     #W_MAPPA + BYTE_RIGA
        ldy     #W_MAPPA
        mvn     #W_BANCO, #W_BANCO
        pea     $0000                   ; MVN ha cambiato il banco dati
        plb
        plb
        ldx     #0
:       lda     continua + 2,x
        sta     continua,x
        inx
        inx
        cpx     #ULTIMA * 2
        bne     :-
        stz     continua,x
        stz     continua
        lda     inizio_r
        bne     :+
        stz     inizio_c
        bra     :++
:       dec     inizio_r
:       lda     #ULTIMA

svuota:                                 ; riga A
        jsr     per_riga
        tax
        ldy     #COLONNE
        lda     #' '
        ora     attributo
:       sta     f:MAPPA,x
        inx
        inx
        dey
        bne     :-
        rts

; Dà al testo sotto il cursore una seconda riga, vuota.
estendi:
        lda     riga
        cmp     #ULTIMA
        bcc     :+
        jsr     scorri
        dec     riga
        jsr     calcola
        bra     @segna
:       jsr     apri
@segna: lda     riga
        asl
        tax
        lda     #1
        sta     continua + 2,x
        rts

; Apre una riga vuota sotto quella del cursore, che non può essere l'ultima.
apri:
        lda     #ULTIMA - 1
        sec
        sbc     riga
        beq     @segni
        jsr     per_riga
        dec
        ldx     #W_MAPPA + ULTIMA * BYTE_RIGA - 1
        ldy     #W_MAPPA + RIGHE * BYTE_RIGA - 1
        mvp     #W_BANCO, #W_BANCO
        pea     $0000
        plb
        plb
@segni: lda     riga
        asl
        sta     tmp
        ldx     #(ULTIMA - 1) * 2
:       cpx     tmp
        beq     :+
        lda     continua,x
        sta     continua + 2,x
        dex
        dex
        bra     :-
:       stz     continua + 2,x
        lda     riga
        cmp     inizio_r
        bcs     :+
        inc     inizio_r
:       inc
        bra     svuota

; --- Codici di controllo ----------------------------------------------------
destra:
        lda     colonna
        cmp     #COLONNE - 1
        bcs     :+
        inc     colonna
        rts
:       stz     colonna
        jmp     scendi

sinistra:
        lda     colonna
        beq     :+
        dec     colonna
        rts
:       lda     riga
        beq     nulla
        dec     riga
        lda     #COLONNE - 1
        sta     colonna
        jmp     calcola

su:
        lda     riga
        beq     nulla
        dec     riga
        jmp     calcola

pulisci:
        lda     #' '
        ora     attributo
        ldx     #RIGHE * BYTE_RIGA - 2
:       sta     f:MAPPA,x
        dex
        dex
        bpl     :-
        ldx     #RIGHE * 2
:       stz     continua,x
        dex
        dex
        bpl     :-
casa:
        stz     riga
        stz     colonna
        jmp     calcola

inverso_si:
        lda     #$0080
        sta     inverso
        rts
inverso_no:
        stz     inverso
nulla:  rts

minuscole:                              ; come nel C64: CHR$(14) e CHR$(142)
        lda     #1
        sta     modo
        rts
maiuscole:
        stz     modo
        rts

; Le 16 tinte del C64 diventano le 8 palette di testo.
colore:
        ldx     #15
        sep     #$20
        .a8
        lda     carattere
:       cmp     f:codici_colore,x
        beq     :+
        dex
        bne     :-
:       lda     f:palette_colore,x
        rep     #$20
        .a16
        and     #$0007
        xba
        sta     attributo
        rts

; DEL: porta indietro di un posto tutto ciò che segue nel testo.
cancella:
        lda     riga
        ora     colonna
        beq     nulla
        jsr     sinistra
        jsr     fine_testo
        sta     tmp2
        jsr     cella_cursore
:       cpx     tmp2
        bcs     vuota_cella
        lda     f:MAPPA + 2,x
        sta     f:MAPPA,x
        inx
        inx
        bra     :-
vuota_cella:
        lda     #' '
        ora     attributo
        sta     f:MAPPA,x
        rts

; INST: apre un posto sotto il cursore. Se il testo è pieno prende una seconda
; riga; se l'ha già, non fa nulla.
inserisci:
        jsr     fine_testo
        sta     tmp2
        tax
        lda     f:MAPPA,x
        and     #$00FF
        cmp     #' '
        beq     @posto
        lda     riga
        asl
        tax
        lda     continua,x
        ora     continua + 2,x
        bne     nulla
        jsr     estendi
        bra     inserisci
@posto: jsr     cella_cursore
        cpx     tmp2
        beq     @fatto
        stx     tmp3
        ldx     tmp2
:       lda     f:MAPPA - 2,x
        sta     f:MAPPA,x
        dex
        dex
        cpx     tmp3
        bne     :-
        inc     inserimenti
        bra     vuota_cella
@fatto: rts

; ---------------------------------------------------------------------------
; PLOT: con C = 1 legge la posizione del cursore, con C = 0 la cambia. X è la
; riga, Y la colonna. Una posizione fuori dallo schermo si ignora.
k_plot:
        entra
        lda     S_P,s
        lsr
        bcs     @leggi
        cpx     #RIGHE
        bcs     @fatto
        cpy     #COLONNE
        bcs     @fatto
        jsr     cursore_via
        sta     tmp3
        lda     S_X,s
        sta     riga
        lda     S_Y,s
        sta     colonna
        jsr     calcola
        lda     tmp3
        beq     @fatto
        jsr     cursore_su
@fatto: jmp     uscita
@leggi: lda     riga
        sta     S_X,s
        lda     colonna
        sta     S_Y,s
        jmp     uscita

; CURSOR: A = 0 spegne il cursore, un altro valore lo accende.
k_cursor:
        entra
        and     #$00FF
        bne     :+
        jsr     cursore_via
        jmp     uscita
:       jsr     cursore_su
        jmp     uscita

cursore_su:
        lda     cur_acceso
        bne     :+
        inc
        sta     cur_conta               ; appare al prossimo interrupt
        sta     cur_acceso
:       rts

cursore_via:                            ; restituisce in A lo stato precedente
        php
        sei
        lda     cur_visto
        beq     :+
        stz     cur_visto
        lda     colonna
        asl
        tay
        lda     cur_cella
        sta     [puntatore],y
:       lda     cur_acceso
        stz     cur_acceso
        plp
        rts

lampeggia:                              ; dall'interrupt
        lda     cur_acceso
        beq     @fatto
        dec     cur_conta
        bne     @fatto
        lda     #LAMPEGGIO
        sta     cur_conta
        lda     colonna
        asl
        tay
        lda     cur_visto
        bne     @togli
        inc     cur_visto
        lda     [puntatore],y
        sta     cur_cella
        and     #$00FF
        eor     #$0080
        ora     attributo
        sta     [puntatore],y
@fatto: rts
@togli: stz     cur_visto
        lda     cur_cella
        sta     [puntatore],y
        rts

; ---------------------------------------------------------------------------
; CHRIN: la prima chiamata fa scrivere una riga sullo schermo, fino a RETURN.
; Questa e le successive ne restituiscono i caratteri uno per volta; l'ultimo è
; 13. Il cursore resta sulla riga: è chi chiama ad andare a capo.
k_chrin:
        entra
        lda     da_disp
        beq     @tastiera
        lsr
        bne     @schermo
        jsr     leggi_carattere
        bcc     :+
        jmp     uscita_errore
:       sta     S_A,s
        jmp     uscita_ok
@schermo:                               ; dal cursore alla fine del testo
        lda     lettura
        bne     @prossimo
        jsr     cella_cursore
        stx     leggi_ora
        inc     lettura
        bra     @limite
@tastiera:
        lda     lettura
        bne     @prossimo
        lda     riga
        sta     inizio_r
        lda     colonna
        sta     inizio_c
        inc     editor
        cli                             ; la tastiera vive di interrupt
@tasto: jsr     aspetta_tasto
        cmp     #13
        beq     @scritta
        cmp     #141
        beq     @scritta
        jsr     stampa
        bra     @tasto

; Si legge tutto il testo sotto il cursore. Se è quello in cui è cominciato
; l'inserimento si parte da lì, così una domanda già sulla riga resta fuori.
@scritta:
        stz     editor
        stz     virgolette
        stz     inserimenti
        inc     lettura
        lda     riga
        jsr     prima_riga
        sta     tmp3
        lda     inizio_r
        jsr     prima_riga
        cmp     tmp3
        bne     @intera
        lda     inizio_r
        jsr     per_riga
        sta     leggi_ora
        lda     inizio_c
        asl
        adc     leggi_ora
        bra     :+
@intera:
        lda     tmp3
        jsr     per_riga
:       sta     leggi_ora
@limite:
        jsr     fine_testo              ; senza gli spazi in fondo
        tax
:       lda     f:MAPPA,x
        and     #$00FF
        cmp     #' '
        bne     :+
        cpx     leggi_ora
        beq     @vuota
        dex
        dex
        bra     :-
:       inx
        inx
@vuota: stx     leggi_fine

@prossimo:
        ldx     leggi_ora
        cpx     leggi_fine
        beq     @finita
        jsr     rileggi
        inc     leggi_ora
        inc     leggi_ora
        bra     :+
@finita:
        stz     lettura
        stz     virgolette
        lda     #13
:       sta     S_A,s
        jmp     uscita_ok

; Codice del carattere nella cella X. Le lettere inverse tra virgolette tornano
; codici di controllo.
rileggi:
        lda     f:MAPPA,x
        and     #$00FF
        cmp     #$0080
        bcc     @diritto
        and     #$007F
        ldy     virgolette
        beq     @diritto
        cmp     #64
        bcc     @diritto
        cmp     #96
        and     #$001F
        bcc     @fatto
        ora     #$0080
        rts
@diritto:
        cmp     #$22
        bne     :+
        lda     virgolette
        eor     #$0001
        sta     virgolette
        lda     #$22
        rts
:       cmp     #127
        beq     @pi
        cmp     #32
        bcc     @grafico
        cmp     #97                     ; minuscole: da 193 a 218
        bcc     @fatto
        cmp     #123
        bcs     @fatto
        adc     #96
@fatto: rts
@pi:    lda     #255
        rts
@grafico:
        phx
        tax
        lda     f:codici_grafici,x
        and     #$00FF
        plx
        rts

; GETIN: toglie un carattere dal buffer di tastiera. A = 0 e Z = 1 se è vuoto.
k_getin:
        entra
        lda     da_disp
        dec
        beq     @nastro
        jsr     prendi
        sta     S_A,s
        jmp     uscita_z
@nastro:
        jsr     leggi_carattere
        bcc     :+
        jmp     uscita_errore
:       sta     S_A,s
        lda     S_P,s
        and     #$FFFE
        sta     S_P,s
        jmp     uscita_z

aspetta_tasto:
        jsr     cursore_su
:       lda     n_tasti
        bne     :+
        wai
        bra     :-
:       jsr     cursore_via
prendi:
        lda     n_tasti
        beq     @vuoto
        php
        sei
        ldx     testa
        lda     coda,x
        and     #$00FF
        pha
        txa
        inc
        and     #$000F
        sta     testa
        dec     n_tasti
        pla
        plp
@vuoto: rts

; STOP: Z = 1 se RUN/STOP è premuto, e in quel caso svuota il buffer. Legge
; direttamente la tastiera, quindi funziona anche a interrupt disabilitati.
k_stop:
        entra
        jsr     stop_premuto
        bne     @no
        stz     n_tasti
        lda     S_P,s
        ora     #$0002
        bra     :+
@no:    lda     S_P,s
        and     #$FFFD
:       sta     S_P,s
        jmp     uscita

stop_premuto:
        php
        sei
        sep     #$20
        .a8
        lda     CIA1_PRA                ; un NMI può interrompere la scansione
        pha
        lda     #$7F
        sta     CIA1_PRA
        lda     CIA1_PRB
        xba
        pla
        sta     CIA1_PRA
        xba
        rep     #$20
        .a16
        and     #$0080
        plp
        cmp     #0
        rts

; ---------------------------------------------------------------------------
; RDTIM e SETTIM: orologio in sessantesimi di secondo, 16 bit bassi in A e il
; resto in X. A mezzanotte riparte da zero.
k_rdtim:
        entra
        php
        sei
        lda     orologio
        ldx     orologio + 2
        plp
        sta     S_A,s
        txa
        sta     S_X,s
        jmp     uscita

k_settim:
        entra
        sei
        sta     orologio
        stx     orologio + 2
        jmp     uscita

; ---------------------------------------------------------------------------
; Interrupt a 60 Hz: orologio, cursore e tastiera.
irq_base:
        rep     #$30
        pha
        phx
        phy
        phb
        phd
        pagina_kernal
        sep     #$20
        .a8
        lda     CIA1_ICR
        lsr
        rep     #$20
        .a16
        bcc     @altro
        jsr     avanza_orologio
        jsr     lampeggia
        jsr     tastiera
        jsr     registratore
        bra     fine_interrupt
@altro: sep     #$20                    ; chip video: la lettura annulla la richiesta
        .a8
        lda     PPU_STATO
        rep     #$20
        .a16
fine_interrupt:
        pld
        plb
        ply
        plx
        pla
        rti

avanza_orologio:                        ; conserva X e Y
        inc     orologio
        bne     :+
        inc     orologio + 2
:       lda     orologio + 2
        cmp     #.hiword(GIORNO)
        bcc     :+
        lda     orologio
        cmp     #.loword(GIORNO)
        bcc     :+
        stz     orologio
        stz     orologio + 2
:       rts

; RESTORE: con RUN/STOP riparte, da solo non fa nulla.
nmi_base:
        rep     #$30
        pha
        phx
        phy
        phb
        phd
        pagina_kernal
        sep     #$20
        .a8
        lda     CIA2_ICR
        rep     #$20
        .a16
        jsr     stop_premuto
        bne     fine_interrupt
        jmp     riparti

; Scansione della tastiera. Ogni tasto appena premuto finisce nel buffer, anche
; se altri sono ancora giù; l'ultimo si ripete.
tastiera:
        sep     #$20
        .a8
        ldx     #0
        lda     #$FE
:       sta     CIA1_PRA
        pha
        lda     CIA1_PRB
        eor     #$FF
        sta     adesso,x
        pla
        sec
        rol
        inx
        cpx     #8
        bne     :-

; SHIFT, C= e CTRL scelgono la tabella dei codici.
        ldy     #0
        lda     adesso + 1
        and     #$80                    ; SHIFT sinistro
        sta     nuovi
        lda     adesso + 6
        and     #$10                    ; SHIFT destro
        ora     nuovi
        sta     nuovi
        beq     :+
        ldy     #64
:       lda     adesso + 7
        and     #$20                    ; C=
        beq     @separati
        ldy     #128
        lda     nuovi
        beq     @separati
        lda     insieme                 ; C= e SHIFT insieme scambiano le lettere
        bne     @ctrl
        inc     insieme
        lda     modo
        eor     #1
        sta     modo
        bra     @ctrl
@separati:
        stz     insieme
@ctrl:  lda     adesso + 7
        and     #$04
        beq     :+
        ldy     #192
:       sty     strato
        lda     adesso + 1
        and     #$7F
        sta     adesso + 1
        lda     adesso + 6
        and     #$EF
        sta     adesso + 6
        lda     adesso + 7
        sta     tasto_stop
        and     #$DB
        sta     adesso + 7

        dec     rip_conta
        ldx     #0
@linea: lda     prima,x
        eor     #$FF
        and     adesso,x
        sta     nuovi
        lda     adesso,x
        sta     prima,x
        lda     nuovi
        beq     @dopo
        rep     #$20
        .a16
        txa
        asl
        asl
        asl
        tay                             ; posizione del primo tasto della linea
        sep     #$20
        .a8
@bit:   lsr     nuovi
        bcc     :+
        sty     rip_tasto
        lda     #RITARDO
        sta     rip_conta
        phx
        jsr     accoda
        plx
:       iny
        lda     nuovi
        bne     @bit
@dopo:  inx
        cpx     #8
        bne     @linea

        rep     #$20
        .a16
        lda     rip_tasto
        bmi     @fatto
        lsr
        lsr
        lsr
        tax
        lda     rip_tasto
        and     #$0007
        tay
        lda     adesso,x
:       dey
        bmi     :+
        lsr
        bra     :-
:       lsr
        bcs     :+
        lda     #$FFFF                  ; lasciato
        sta     rip_tasto
        rts
:       lda     rip_conta
        and     #$00FF
        bne     @fatto
        lda     #OGNI
        sta     rip_conta
        ldy     rip_tasto
        sep     #$20
        .a8
        jsr     accoda
        rep     #$20
        .a16
@fatto: rts

accoda:                                 ; tasto alla posizione Y; A a 8 bit
        .a8
        rep     #$20
        .a16
        lda     n_tasti
        cmp     #MAX_TASTI
        bcs     @fatto
        tya
        ora     strato
        tax
        lda     f:codici_tasti,x
        and     #$00FF
        cmp     #$00FF
        beq     @fatto
        ldx     modo
        beq     @pronto
        cmp     #65
        bcc     @pronto
        cmp     #91
        bcc     @scambia
        cmp     #193
        bcc     @pronto
        cmp     #219
        bcs     @pronto
@scambia:
        eor     #$0080
@pronto:
        pha
        lda     testa
        clc
        adc     n_tasti
        and     #$000F
        tax
        pla
        sep     #$20
        .a8
        sta     coda,x
        rep     #$20
        .a16
        inc     n_tasti
@fatto: sep     #$20
        .a8
        rts

; ---------------------------------------------------------------------------
        .include "file.s"

; ---------------------------------------------------------------------------
; Tabelle. Quelle in dati/ le prepara strumenti/costruisci-rom.ts.
controlli:                              ; codici 0-31, poi 128-159
        .addr   nulla, nulla, nulla, nulla, nulla, colore, nulla, nulla
        .addr   nulla, nulla, nulla, nulla, nulla, nulla, minuscole, nulla
        .addr   nulla, scendi, inverso_si, casa, cancella, nulla, nulla, nulla
        .addr   nulla, nulla, nulla, nulla, colore, destra, colore, colore
        .addr   nulla, colore, nulla, nulla, nulla, nulla, nulla, nulla
        .addr   nulla, nulla, nulla, nulla, nulla, nulla, maiuscole, nulla
        .addr   colore, su, inverso_no, pulisci, inserisci, colore, colore, colore
        .addr   colore, colore, colore, colore, colore, sinistra, colore, colore

; Nero, bianco, rosso, ciano, viola, verde, blu, giallo; poi arancio, marrone,
; rosso chiaro, grigio scuro, grigio, verde chiaro, blu chiaro, grigio chiaro.
codici_colore:
        .byte   144, 5, 28, 159, 156, 30, 31, 158
        .byte   129, 149, 150, 151, 152, 153, 154, 155
palette_colore:
        .byte   0, 1, 2, 3, 4, 5, 6, 7
        .byte   7, 2, 2, 0, 1, 5, 3, 1

glifi_alti:     .incbin "dati/glifi.bin"        ; codici 160-255
codici_grafici: .incbin "dati/grafici.bin"      ; glifi 0-31
codici_tasti:   .incbin "dati/tasti.bin"        ; 4 tabelle da 64

        .export font
        .segment "FONT"
font:   .incbin "dati/font.bin"
