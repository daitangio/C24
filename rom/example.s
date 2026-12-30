; Example cartridge: adds two commands and two functions to BASIC.
;
;   PAPER n     background color, from 0 to 32767
;   HOME        cursor to the top left
;   MAX(a,b)    the larger of two integers, from 0 to 16777215
;   REV$(a$)    the string reversed
;
; The Kernal recognizes the cartridge by "CART" and calls the routine that follows before
; starting BASIC. Here it is enough to hand the keyword table to EXTEND.
;
; The routines start with 8-bit registers, direct page 0 and data bank $03, and must return
; them that way. A holds the character that follows the keyword. They return with RTL after
; reading all their arguments.

        .p816
        .smart  off
        .include "data/kernal.inc"
        .include "data/basic.inc"

NUMBER  = $80                   ; free zero page: from $80 to $FF
TEXT   = $0000                  ; in bank $03 the first 256 bytes are free

        .segment "CART"
        .byte   "CART"
        rep     #$30
        .a16
        .i16
        lda     #.loword(table)
        ldx     #^table
        jsl     B_EXTEND
        rtl
        .a8
        .i8

table:
        .byte   2, 2                    ; commands, functions
        .faraddr paper, home, max, rev
        .byte   "PAPE", 'R' | $80
        .byte   "HOM", 'E' | $80
        .byte   "MA", 'X' | $80
        .byte   "REV", '$' | $80
        .byte   0

paper:  jsl     B_FRMNUM
        jsl     B_GETADR
        cpy     #$80
        bcs     quantity
        cpx     #0
        bne     quantity
        xba                             ; 16-bit A = color
        tya
        xba
        ldx     #128                    ; the whole background
        jsl     K_COLOR
        rtl
quantity:
        ldx     #14                     ; ILLEGAL QUANTITY
        jml     B_ERROR

home:   lda     #19
        jsl     K_CHROUT
        rtl

max:    lda     #'('
        jsl     B_SYNCHR
        jsl     B_FRMNUM
        jsl     B_GETADR
        phx                             ; the second argument may contain another MAX
        phy
        pha
        lda     #','
        jsl     B_SYNCHR
        jsl     B_FRMNUM
        lda     #')'
        jsl     B_SYNCHR
        jsl     B_GETADR
        sta     NUMBER
        sty     NUMBER + 1
        stx     NUMBER + 2
        lda     1,s
        cmp     NUMBER
        lda     2,s
        sbc     NUMBER + 1
        lda     3,s
        sbc     NUMBER + 2
        pla
        ply
        plx
        bcs     :+                      ; the first is larger
        lda     NUMBER
        ldy     NUMBER + 1
        ldx     NUMBER + 2
:       jsl     B_PUTNUM
        rtl

rev:    lda     #'('
        jsl     B_SYNCHR
        jsl     B_FRMEVL
        lda     #')'
        jsl     B_SYNCHR
        jsl     B_GETSTR
        stx     NUMBER
        sty     NUMBER + 1
        tax
        stz     a:TEXT,x
        ldy     #0
:       dex
        cpx     #$FF
        beq     :+
        lda     (NUMBER),y
        sta     a:TEXT,x
        iny
        bra     :-
:       lda     #<TEXT
        ldy     #>TEXT
        jsl     B_PUTSTR
        rtl
