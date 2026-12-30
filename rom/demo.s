; Machine language demo: the balloons.
;
; It is started from BASIC with SYS $804400 and ends with RUN/STOP. It uses the video window of
; the Kernal:
;   - on every line an interrupt changes the color of the sky;
;   - on every frame the main program moves 128 sprites.
;
; The direct page is on $D000: the registers of the video chip are reached with the shortest
; instructions. The data bank stays $01, where graphics and variables are. While it runs it
; does not call the Kernal, which would use other values for both.

        .p816
        .smart  off
        .include "data/kernal.inc"

; Registers of the video chip, as distance from $D000
CONTROL  = $00
STATUS      = $01
LINE      = $02
BANK      = $03
MAP      = $04
CHARACTERS  = $06
SPRITE     = $08
PALETTE    = $0A
COLOR     = $0B

CIA1_PRA   = $00DC00
CIA1_PRB   = $00DC01
CIA1_ICR   = $00DC0D

; Video window, in bank $01
W_LARGE   = W_IMAGES            ; 32x32 balloon
W_BIRD  = $3580                 ; two 8x8 images

; Variables and tables copied from the ROM, also in bank $01
position  = $F000               ; X in 64ths of a pixel, one word per sprite
phase       = $F100             ; swing, index into "sine"
speed   = $F200
attributes  = $F300             ; size and palette, ready for word 0
height    = $F400
sine       = $F600              ; 256 words
sky      = $F800                ; 200 lines: 0, color low, color high, 0
next   = $FC00                  ; color to write at the next interrupt
row       = $FC04               ; line of the next interrupt
frame     = $FC06               ; frames since power-on
seen      = $FC08               ; last frame processed
swap    = $FC0A

LARGE_COUNT     = 60            ; the other 68 are birds
WRAP_LARGE     = 720 * 64       ; width of the path, in 64ths
WRAP_BIRDS     = 760 * 64
STATUS_ROW = W_MAP + 24 * 160

        .import font

        .segment "DEMO"
        .assert * = $804400, lderror, "the address for SYS has changed"
        jmp     demo
d_map:  .incbin "data/map.bin"
d_map_e:
d_tiles_a:   .incbin "data/tiles-a.bin"     ; characters from 0 to 31
d_tiles_a_e:
d_tiles_b:   .incbin "data/tiles-b.bin"     ; characters from 134 to 255
d_tiles_b_e:
d_images: .incbin "data/images.bin"
d_images_e:
d_palette:  .incbin "data/palette.bin"      ; 128 colors
d_tables:  .incbin "data/tables.bin"        ; from $F000 to $FB1F
d_tables_e:

; Copies a block from the ROM to the video window. MVN changes the data bank: it stays $01.
.macro copy from, upto, to
        lda     #.loword(upto - from - 1)
        ldx     #.loword(from)
        ldy     #to
        mvn     #^from, #$01
.endmacro

demo:
        php
        phb
        phd
        sei
        rep     #$38                    ; 16-bit registers, no decimal mode
        .a16
        .i16
        lda     #$D000
        tcd
        sep     #$20
        .a8
        stz     CONTROL                 ; video off
        lda     #$7F                    ; stops the 60 Hz interrupt of the Kernal
        sta     f:CIA1_ICR
        lda     f:CIA1_ICR
        lda     #^interrupt
        sta     f:V_IRQ + 2
        rep     #$20
        .a16
        lda     #.loword(interrupt)
        sta     f:V_IRQ

        copy   d_map, d_map_e, W_MAP + 16 * 160
        copy   d_tiles_a, d_tiles_a_e, W_CHARS
        copy   d_tiles_b, d_tiles_b_e, W_CHARS + 134 * 32
        copy   d_images, d_images_e, W_LARGE
        copy   d_tables, d_tables_e, position

; The first 16 rows are sky: spaces with palette 0.
        lda     #' '
        ldx     #16 * 160 - 2
:       sta     a:W_MAP,x
        dex
        dex
        bpl     :-

; The characters of the status row: one byte every 4, the rest is already zero.
        ldx     #32 * 8
        ldy     #32 * 32
        sep     #$20
        .a8
:       lda     f:font,x
        sta     W_CHARS,y
        iny
        iny
        iny
        iny
        inx
        cpx     #127 * 8
        bne     :-

        stz     PALETTE
        ldx     #0
:       lda     f:d_palette,x
        sta     COLOR
        inx
        cpx     #256
        bne     :-

        rep     #$20
        .a16

; Image of each sprite and initial height; every frame writes the rest.
        ldx     #0
        ldy     #0
:       lda     height,x
        sta     W_SPRITE + 2,y
        lda     #W_LARGE
        sta     W_SPRITE + 4,y
        tya
        clc
        adc     #6
        tay
        inx
        inx
        cpx     #256
        bne     :-

        stz     frame
        stz     seen
        jsr     move_large
        jsr     move_birds

; First interrupt at line 0.
        stz     row
        lda     sky
        sta     next
        lda     sky + 2
        sta     next + 2
        sep     #$20
        .a8
        stz     LINE
        lda     STATUS                  ; cancels the old requests
        lda     #%00001011              ; video, sprites, line interrupt
        sta     CONTROL
        rep     #$20
        .a16
        cli

main:
        lda     frame
        cmp     seen
        bne     new_frame
        wai
        bra     main
new_frame:
        sta     seen
        jsr     move_large
        jsr     move_birds
        jsr     write_frame

        sep     #$20
        .a8
        lda     #$7F                    ; line of RUN/STOP
        sta     f:CIA1_PRA
        lda     f:CIA1_PRB
        rep     #$20
        .a16
        bmi     main
:       sep     #$20                    ; waits for the key to go up, otherwise
        .a8                             ; BASIC takes it for a break
        lda     f:CIA1_PRB
        rep     #$20
        .a16
        bpl     :-
        sei                             ; puts everything back as it was
        pld
        plb
        jsl     K_RESTOR
        jsl     K_IOINIT
        jsl     K_CINT
        plp
        rtl

; The balloons go right and swing.
move_large:
        ldx     #0
        ldy     #0
@loop:  lda     position,x
        clc
        adc     speed,x
        cmp     #WRAP_LARGE
        bcc     :+
        sbc     #WRAP_LARGE
:       sta     position,x
        lsr
        lsr
        lsr
        lsr
        lsr
        lsr
        sec
        sbc     #40                     ; comes in from the left edge
        and     #$03FF
        ora     attributes,x
        sta     W_SPRITE,y

        lda     phase,x
        inc
        inc
        and     #$01FE
        sta     phase,x
        phx
        tax
        lda     sine,x
        plx
        clc
        adc     height,x
        and     #$00FF
        sta     W_SPRITE + 2,y

        tya
        clc
        adc     #6
        tay
        inx
        inx
        cpx     #LARGE_COUNT * 2
        bne     @loop
        rts

; The birds go left and flap their wings every 8 frames.
move_birds:
        lda     frame
        asl
        asl                             ; bit 3 of frame -> bit 5, that is 32 bytes
        and     #$0020
        sta     swap
        ldx     #LARGE_COUNT * 2
        ldy     #LARGE_COUNT * 6
@loop:  lda     position,x
        sec
        sbc     speed,x
        bcs     :+
        adc     #WRAP_BIRDS
:       sta     position,x
        lsr
        lsr
        lsr
        lsr
        lsr
        lsr
        sec
        sbc     #60
        and     #$03FF
        ora     attributes,x
        sta     W_SPRITE,y
        lda     swap
        eor     #$0020                  ; its neighbor has its wings the opposite way
        sta     swap
        clc
        adc     #W_BIRD
        sta     W_SPRITE + 4,y
        tya
        clc
        adc     #6
        tay
        inx
        inx
        cpx     #256
        bne     @loop
        rts

; Frame counter in hexadecimal, at the end of the last row.
write_frame:
        lda     frame
        ldx     #3 * 2
@digit: pha
        and     #$000F
        cmp     #10
        bcc     :+
        adc     #'A' - '0' - 11         ; the carry is 1
:       adc     #'0'
        ora     #$2200                  ; palette 2, in front of the sprites
        sta     STATUS_ROW + 75 * 2,x
        pla
        lsr
        lsr
        lsr
        lsr
        dex
        dex
        bpl     @digit
        rts

; Line interrupt. First it writes the color already prepared, within HBlank; then it
; prepares that of the next line.
interrupt:
        rep     #$30
        pha
        lda     next                    ; 0 and low byte of the color...
        sta     PALETTE                 ; ...end up in $D00A and $D00B
        sep     #$20
        .a8
        lda     next + 2
        sta     COLOR
        lda     STATUS                  ; reading cancels the request
        rep     #$20
        .a16
        phx
        lda     row
        bne     :+
        inc     frame                   ; line 0 opens a frame
:       inc
        cmp     #200
        bcc     :+
        lda     #0
:       sta     row
        sep     #$20
        .a8
        sta     LINE
        rep     #$20
        .a16
        asl
        asl
        tax
        lda     sky,x
        sta     next
        lda     sky + 2,x
        sta     next + 2
        plx
        pla
        rti
