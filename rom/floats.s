; Floating point numbers: arithmetic, functions, reading and writing.
;
; It derives from m6502.asm, Microsoft's BASIC 1.1 for the 6502, under the MIT license
; (see LICENSE-Microsoft-BASIC.txt in this folder).
;   https://github.com/microsoft/BASIC-M6502, commit 7460af2c03ae19c0e60ff327489229d2005b9357
; It is the automatic conversion of its floating point part, with the original comments.
; The changes are for the 65C816:
;   - constants and temporary numbers are in bank $03, like the variables;
;   - subtraction and division no longer rely on the zero page wrapping around;
;   - hexadecimal numbers are read too (FINHEX, in additions.s);
;   - moves between the two accumulators are 16-bit.
; The format is that of the C64: exponent + 128, then 4 bytes of mantissa, with the
; sign in place of the first bit, which would always be 1.

ADDPRC  = 1

ZERRTS: rts
; --- Floating point addition and subtraction --------------------------
FADDH:  ldwdi   FHALF                   ; entry to add 1/2.
        jmp     FADD                    ; unpack and go add it.
FSUB:   jsr     CONUPK                  ; unpack argument into arg.
FSUBT:  lda     FACSGN
        eor     #255                    ; complement it.
        sta     FACSGN
        eor     ARGSGN                  ; complement arisgn.
        sta     ARISGN
        lda     FACEXP                  ; set codes on facexp.
        jmp     FADDT                   ; [y]=argexp..
FADD5:  jsr     SHIFTR                  ; do a long shift.
        bcc     FADD4                   ; continue with addition.
FADD:   jsr     CONUPK
FADDT:  jeq     MOVFA                   ; if fac=0, result is in arg.
        ldx     FACOV
        stx     OLDOV
        ldx     #<ARGEXP                 ; default is shift argument.
        lda     ARGEXP                  ; if arg=0, fac is result.
FADDC:  tay                             ; also copy acca into accy.
        beq     ZERRTS                  ; return.
        sec
        sbc     FACEXP
        beq     FADD4                   ; no shifting.
        bcc     FADDA                   ; br if argexp.lt.facexp.
        sty     FACEXP                  ; resulting exponent.
        ldy     ARGSGN                  ; since arg is bigger, it's
        sty     FACSGN                  ; sign is sign of result.
        eor     #255                    ; shift a negative number of places.
        adc     #0                      ; complete negation. w/ c=1.
        ldy     #0                      ; zero oldov.
        sty     OLDOV
        ldx     #<FAC                    ; shift the fac instead.
        bne     FADD1
FADDA:  ldy     #0
        sty     FACOV
FADD1:  cmp     #256-7                  ; for speed and necessity.  gets
        ; most likely case to shiftr fastest
        ; and allows shifting of neg nums
        ; by "qint".
        bmi     FADD5                   ; shift big.
        tay
        lda     FACOV                   ; set facov.
        lsr     1,x                     ; gets 0 in most sig bit.
        jsr     ROLSHF                  ; do the rolling.
FADD4:  bit     ARISGN                  ; get resulting sign.
        bpl     FADD2                   ; if positive, add.
        ; carry is clear.
FADD3:  cpx     #<ARGEXP                ; signs differ: larger minus smaller.
        sec
        bne     @arg
        eor     #255                    ; arg was shifted: fac is bigger.
        adc     OLDOV
        sta     FACOV
        lda     FACLO
        sbc     ARGLO
        sta     FACLO
        lda     FACMO
        sbc     ARGMO
        sta     FACMO
        lda     FACMOH
        sbc     ARGMOH
        sta     FACMOH
        lda     FACHO
        sbc     ARGHO
        sta     FACHO
        bra     FADFLT
@arg:   eor     #255
        adc     OLDOV
        sta     FACOV
        lda     ARGLO
        sbc     FACLO
        sta     FACLO
        lda     ARGMO
        sbc     FACMO
        sta     FACMO
        lda     ARGMOH
        sbc     FACMOH
        sta     FACMOH
        lda     ARGHO
        sbc     FACHO
        sta     FACHO
FADFLT: bcs     NORMAL                  ; here if signs differ. if carry,
        ; fac is set ok.
        jsr     NEGFAC                  ; negate [fac].
NORMAL: ldy     #0
        tya
        clc
NORM3:  ldx     FACHO
        bne     NORM1
        ldx     FACHO+1                 ; shift 8 bits at a time for speed.
        stx     FACHO
        ldx     FACMOH+1
        stx     FACMOH
        ldx     FACMO+1
        stx     FACMO
        ldx     FACOV
        stx     FACLO
        sty     FACOV
        adc     #8
        cmp     #8*ADDPRC+24
        bne     NORM3
ZEROFC: lda     #0                      ; not need by normal but by others.
ZEROF1: sta     FACEXP                  ; number must be zero.
ZEROML: sta     FACSGN                  ; make sign positive.
        rts                             ; all done.
FADD2:  adc     OLDOV
        sta     FACOV
        lda     FACLO
        adc     ARGLO
        sta     FACLO
        lda     FACMO
        adc     ARGMO
        sta     FACMO
        lda     FACMOH
        adc     ARGMOH
        sta     FACMOH
        lda     FACHO
        adc     ARGHO
        sta     FACHO
        jmp     SQUEEZ                  ; go round if signs same.
NORM2:  adc     #1                      ; decrement shift count.
        asl     FACOV                   ; shift all left one bit.
        rol     FACLO
        rol     FACMO
        rol     FACMOH
        rol     FACHO
NORM1:  bpl     NORM2                   ; if msb=0 shift again.
        sec
        sbc     FACEXP
        bcs     ZEROFC
        eor     #255
        adc     #1                      ; complement.
        sta     FACEXP
SQUEEZ: bcc     RNDRTS                  ; bits to shift?
RNDSHF: inc     FACEXP
        beq     OVERR
        ror     FACHO
        ror     FACMOH
        ror     FACMO
        ror     FACLO
        ror     FACOV
RNDRTS: rts                             ; all done adding.
NEGFAC: com     FACSGN                  ; complement fac	 entirely.
NEGFCH: com     FACHO                   ; complement just the number.
        com     FACMOH
        com     FACMO
        com     FACLO
        com     FACOV
        inc     FACOV
        bne     INCFRT
INCFAC: inc     FACLO
        bne     INCFRT
        inc     FACMO
        bne     INCFRT                  ; if no carry, return.
        inc     FACMOH
        bne     INCFRT
        inc     FACHO                   ; carry increment.
INCFRT: rts
OVERR:  ldx     #ERROV
        jmp     ERROR                   ; tell user.
; "shiftr" shifts [x+1:x+3] [-acca]  bits right.
; shifts bytes to start with if possible.
MULSHF: ldx     #<(RESHO-1)                ; entry point for multiplier.
SHFTR2: ldy     3+ADDPRC,x              ; shift bytes first.
        sty     FACOV
        ldy     3,x
        sty     4,x
        ldy     2,x                     ; get mo.
        sty     3,x                     ; store lo.
        ldy     1,x                     ; get ho.
        sty     2,x                     ; store mo.
        ldy     BITS
        sty     1,x                     ; store ho.
SHIFTR: adc     #8
        bmi     SHFTR2
        beq     SHFTR2
        sbc     #8                      ; c can be either 1,0 and it works.
        tay
        lda     FACOV
        bcs     SHFTRT                  ; equiv to beq here.
SHFTR3: asl     1,x
        bcc     SHFTR4
        inc     1,x
SHFTR4: ror     1,x
        ror     1,x
        ; yes, two of them.
ROLSHF:
        ror     2,x
        ror     3,x
        ror     4,x
        ; one mo time.
        ror
        ; rotate argument 1 bit right.
SHFTR7: iny
        bne     SHFTR3                  ; $$$ ( most expensive ! )
SHFTRT: clc                             ; clear output of facov.
        rts

; --- Natural log function ---------------------------------------------
; calculation is by:
; ln(f*2^n)=(n+log2(f))*ln(2)
; an approximation polynomial is used to calculate log2(f).
; constants used by log:
        .segment "TABLES"
FONE:        ; 1.0
        .byte   $81, $00, $00, $00, $00
LOGCN2:        ; degree-1
        .byte   $03, $7F, $5E, $56, $CB
        .byte   $79, $80, $13, $9B, $0B
        .byte   $64, $80, $76, $38, $93
        .byte   $16, $82, $38, $AA, $3B
        .byte   $20
SQRHLF:        ; sqr(0.5)
        .byte   $80, $35, $04, $F3, $34
SQRTWO:        ; sqr(2.0)
        .byte   $81, $35, $04, $F3, $34
NEGHLF:        ; -1/2
        .byte   $80, $80, $00, $00, $00
LOG2:        ; ln(2)
        .byte   $80, $31, $72, $17, $F8
        .segment "BASIC"
LOG:    jsr     SIGN                    ; is it positive?
        beq     LOGERR
        bpl     LOG1
LOGERR: jmp     FCERR                   ; can't tolerate neg or zero.
LOG1:   lda     FACEXP                  ; get exponent into acca.
        sbc     #127                    ; remove bias. (carry is off)
        pha                             ; save awhile.
        lda     #128
        sta     FACEXP                  ; result is fac in range [0.5,1].
        ldwdi   SQRHLF                  ; get pointer to sqr(0.5).
; calculate (f-sqr(.5))/(f+sqr(.5))
        jsr     FADD                    ; add to fac.
        ldwdi   SQRTWO                  ; get sqr(2.).
        jsr     FDIV
        ldwdi   FONE
        jsr     FSUB
        ldwdi   LOGCN2
        jsr     POLYX                   ; evaluate approximation polynomial.
        ldwdi   NEGHLF                  ; add in last constant.
        jsr     FADD
        pla                             ; get exponent back.
        jsr     FINLOG                  ; add it in.
MULLN2: ldwdi   LOG2                    ; multiply result by log(2.0).
; jmp	fmult		;multiply together.

; --- Floating multiplication and division -----------------------------
        ; multiplication		fac:=arg*fac.
FMULT:  jsr     CONUPK                  ; unpack the constant into arg for use.
FMULTT: jeq     MULTRT                  ; if fac=0, return. fac is set.
        jsr     MULDIV                  ; fix up the exponents.
        lda     #0                      ; to clear result.
        sta     RESHO
        sta     RESMOH
        sta     RESMO
        sta     RESLO
        lda     FACOV
        jsr     MLTPLY
        lda     FACLO                   ; mltply arg by faclo.
        jsr     MLTPLY
        lda     FACMO                   ; mltply arg by facmo.
        jsr     MLTPLY
        lda     FACMOH
        jsr     MLTPLY
        lda     FACHO                   ; mltply arg by facho.
        jsr     MLTPL1
        jmp     MOVFR                   ; move result into fac,
        ; normalize result, and return.
MLTPLY: jeq     MULSHF                  ; shift result right 1 byte.
MLTPL1: lsr
        ora     #128
MLTPL2: tay
        bcc     MLTPL3                  ; it mult bit=0, just shift.
        clc
        lda     RESLO
        adc     ARGLO
        sta     RESLO
        lda     RESMO
        adc     ARGMO
        sta     RESMO
        lda     RESMOH
        adc     ARGMOH
        sta     RESMOH
        lda     RESHO
        adc     ARGHO
        sta     RESHO
MLTPL3: ror     RESHO
        ror     RESMOH
        ror     RESMO
        ror     RESLO
        ror     FACOV                   ; save for rounding.
        tya
        lsr                             ; clear msb so we get a closer to 0.
        bne     MLTPL2                  ; slow as a turtle !
MULTRT: rts
        ; routine to unpack memory into arg.
CONUPK: stwd    INDEX1
        ldy     #3+ADDPRC
        lda     (INDEX1),y
        sta     ARGLO
        dey
        lda     (INDEX1),y
        sta     ARGMO
        dey
        lda     (INDEX1),y
        sta     ARGMOH
        dey
        lda     (INDEX1),y
        sta     ARGSGN
        eor     FACSGN
        sta     ARISGN
        lda     ARGSGN
        ora     #128
        sta     ARGHO
        dey
        lda     (INDEX1),y
        sta     ARGEXP
        lda     FACEXP                  ; set codes of facexp.
        rts
        ; check special cases and add exponents for fmult, fdiv.
MULDIV: lda     ARGEXP                  ; exp of arg=0?
MLDEXP: beq     ZEREMV                  ; so we get zero exponent.
        clc
        adc     FACEXP                  ; result is in acca.
        bcc     TRYOFF                  ; find [c] xor [n].
        bmi     GOOVER                  ; overflow if bits match.
        clc
        bra     :+
TRYOFF: bpl     ZEREMV                  ; underflow.
:       adc     #128                    ; add bias.
        sta     FACEXP
        jeq     ZEROML                  ; zero the rest of it.
        lda     ARISGN
        sta     FACSGN                  ; arisgn is result's sign.
        rts                             ; done.
MLDVEX: lda     FACSGN                  ; get sign.
        eor     #255                    ; complement it.
        bmi     GOOVER
ZEREMV: pla                             ; get addr off stack.
        pla
        jmp     ZEROFC                  ; underflow.
GOOVER: jmp     OVERR                   ; overflow.
        ; multiply fac by 10.
MUL10:  jsr     MOVAF                   ; copy fac into arg.
        tax
        beq     MUL10R                  ; if [fac]=0, got answer.
        clc
        adc     #2                      ; augment exp by 2.
        bcs     GOOVER                  ; overflow.
FINML6: ldx     #0
        stx     ARISGN                  ; signs are same.
        jsr     FADDC                   ; add together.
        inc     FACEXP                  ; multiply by two.
        beq     GOOVER                  ; overflow.
MUL10R: rts
        ; divide fac by 10.
        .segment "TABLES"
TENZC:
        .byte   $84, $20, $00, $00, $00
        .segment "BASIC"
DIV10:  jsr     MOVAF                   ; move fac to arg.
        ldwdi   TENZC                   ; point to constant of 10.0
        ldx     #0                      ; signs are both positive.
FDIVF:  stx     ARISGN
        jsr     MOVFM                   ; put it into fac.
        jmp     FDIVT                   ; skip over next two bytes.
FDIV:   jsr     CONUPK                  ; unpack constant.
FDIVT:  beq     DV0ERR                  ; can't divide by zero !
        ; (not enough room to store result.)
        jsr     ROUND                   ; take facov into acct in fac.
        lda     #0                      ; negate facexp.
        sec
        sbc     FACEXP
        sta     FACEXP
        jsr     MULDIV                  ; fix up exponents.
        inc     FACEXP                  ; scale it right.
        beq     GOOVER                  ; overflow.
        ldx     #255                    ; index of the quotient byte.
        lda     #1
DIVIDE:        ; this is the best code in the whole pile.
        ldy     ARGHO                   ; see what relation holds.
        cpy     FACHO
        bne     SAVQUO                  ; [c]=0,1. n(c=0)=0.
        ldy     ARGMOH
        cpy     FACMOH
        bne     SAVQUO
        ldy     ARGMO
        cpy     FACMO
        bne     SAVQUO
        ldy     ARGLO
        cpy     FACLO
SAVQUO: php
        rol                             ; save result.
        bcc     QSHFT                   ; if not done, continue.
        inx
        sta     RESHO,x
        cpx     #3
        beq     LD100
        bcs     DIVNRM                  ; note this req 1 mo ram then necess.
        lda     #1
QSHFT:  plp                             ; return condition codes.
        bcs     DIVSUB                  ; fac .le. arg.
SHFARG: asl     ARGLO                   ; shift arg one place left.
        rol     ARGMO
        rol     ARGMOH
        rol     ARGHO
        bcs     SAVQUO                  ; save a result of one for this position
        ; and divide.
        bmi     DIVIDE                  ; if msb on, go decide whether to sub.
        bpl     SAVQUO
DIVSUB: tay                             ; notice c must be on here.
        lda     ARGLO
        sbc     FACLO
        sta     ARGLO
        lda     ARGMO
        sbc     FACMO
        sta     ARGMO
        lda     ARGMOH
        sbc     FACMOH
        sta     ARGMOH
        lda     ARGHO
        sbc     FACHO
        sta     ARGHO
        tya
        jmp     SHFARG
LD100:  lda     #64                     ; only want two more bits.
        bne     QSHFT                   ; always branches.
DIVNRM: asl                             ; get last two bits into msb and b6.
        asl
        asl
        asl
        asl
        asl
        sta     FACOV
        plp                             ; to get garbage off stack.
        jmp     MOVFR                   ; move result into fac, then
        ; normalize result and return.
DV0ERR: ldx     #ERRDV0
        jmp     ERROR

; --- Floating point movement routines ---------------------------------
        ; move result to fac.
MOVFR:  lda     RESHO
        sta     FACHO
        lda     RESMOH
        sta     FACMOH
        lda     RESMO
        sta     FACMO
        lda     RESLO                   ; move lo and sgn.
        sta     FACLO
        jmp     NORMAL                  ; all done.
        ; move memory into fac (unpacked).
MOVFM:  stwd    INDEX1
        ldy     #3+ADDPRC
        lda     (INDEX1),y
        sta     FACLO
        dey
        lda     (INDEX1),y
        sta     FACMO
        dey
        lda     (INDEX1),y
        sta     FACMOH
        dey
        lda     (INDEX1),y
        sta     FACSGN
        ora     #128
        sta     FACHO
        dey
        lda     (INDEX1),y
        sta     FACEXP                  ; leave switches set on exp.
        sty     FACOV
        rts
        ; move number from fac to memory.
MOV2F:  ldxyi   TEMPF2
        bra     MOVMF
MOV1F:  ldxyi   TEMPF1
        bra     MOVMF
MOVVF:  ldxy    FORPNT
MOVMF:  jsr     ROUND
        stxy    INDEX1
        ldy     #3+ADDPRC
        lda     FACLO
        sta     (INDEX),y
        dey
        lda     FACMO
        sta     (INDEX),y
        dey
        lda     FACMOH
        sta     (INDEX),y
        dey
        lda     FACSGN                  ; include sign in ho.
        ora     #127
        and     FACHO
        sta     (INDEX),y
        dey
        lda     FACEXP
        sta     (INDEX),y
        sty     FACOV                   ; zero it since rounded.
        rts                             ; [y]=0.
        ; move arg into fac.
MOVFA:  lda     ARGSGN
MOVFA1: sta     FACSGN
        rep     #$20                    ; copy 5 bytes.
        .a16
        lda     ARGMO
        sta     FACMO
        lda     ARGHO
        sta     FACHO
        sep     #$20
        .a8
        lda     ARGEXP
        sta     FACEXP
        ldx     #0
        stx     FACOV
        rts
        ; move fac into arg.
MOVAF:  jsr     ROUND
MOVEF:  rep     #$20                    ; copy 6 bytes.
        .a16
        lda     FACLO
        sta     ARGLO
        lda     FACMOH
        sta     ARGMOH
        lda     FACEXP
        sta     ARGEXP
        sep     #$20                    ; [a]=facexp.
        .a8
        ldx     #0
        stx     FACOV                   ; zero it since rounded.
MOVRTS: rts
ROUND:  lda     FACEXP                  ; zero?
        beq     MOVRTS                  ; yes. done rounding.
        asl     FACOV                   ; round?
        bcc     MOVRTS                  ; no. msb off.
INCRND: jsr     INCFAC                  ; yes, add one to lsb(fac).
        bne     MOVRTS                  ; no carry means done.
        jmp     RNDSHF                  ; squeez msb in and rts.
        ; note [c]=1 since incfac doesnt touch c.

; --- Sign, sgn, float, neg, abs ---------------------------------------
        ; put sign of fac in acca.
SIGN:   lda     FACEXP
        beq     SIGNRT                  ; if number is zero, so is result.
FCSIGN: lda     FACSGN
FCOMPS: rol
        lda     #255                    ; assume negative.
        bcs     SIGNRT
        lda     #1                      ; get +1.
SIGNRT: rts
        ; sgn function.
SGN:    jsr     SIGN
        ; float the signed integer in acca.
FLOAT:  sta     FACHO                   ; put [acca] in high order.
        lda     #0
        sta     FACHO+1
        ldx     #136                    ; get the exponent.
        ; float the signed number in fac.
FLOATS: lda     FACHO
        eor     #255
        rol                             ; get comp of sign in carry.
FLOATC: lda     #0                      ; zero [acca] but not carry.
        sta     FACLO
        sta     FACMO
FLOATB: stx     FACEXP
        sta     FACOV
        sta     FACSGN
        jmp     FADFLT
        ; absolute value of fac.
ABS:    lsr     FACSGN
        rts

; --- Compare two numbers ----------------------------------------------
        ; a=1 if arg .lt. fac.
        ; a=0 if arg=fac.
        ; a=-1 if arg .gt. fac.
FCOMP:  sta     INDEX2
FCOMPN: sty     INDEX2+1
        ldy     #0
        lda     (INDEX2),y              ; has argexp.
        iny                             ; bump pntr up.
        tax                             ; save a in x and reset codes.
        beq     SIGN
        lda     (INDEX2),y
        eor     FACSGN                  ; signs the same.
        bmi     FCSIGN                  ; signs differ so result is
        ; sign of fac again.
FOUTCP: cpx     FACEXP
        bne     FCOMPC
        lda     (INDEX2),y
        ora     #128
        cmp     FACHO
        bne     FCOMPC
        iny
        lda     (INDEX2),y
        cmp     FACMOH
        bne     FCOMPC
        iny
        lda     (INDEX2),y
        cmp     FACMO
        bne     FCOMPC
        iny
        lda     #127
        cmp     FACOV
        lda     (INDEX2),y
        sbc     FACLO                   ; get zero if equal.
        beq     QINTRT
FCOMPC: lda     FACSGN
        bcc     FCOMPD
        eor     #255
FCOMPD: jmp     FCOMPS                  ; a part of sign sets acca up.

; --- Greatest integer function ----------------------------------------
        ; quick greatest integer function.
        ; leaves int(fac) in facho&mo&lo signed.
        ; assumes fac .lt. 2^23 = 8388608
QINT:   lda     FACEXP
        beq     CLRFAC                  ; if zero, got it.
        sec
        sbc     #8*ADDPRC+152           ; get number of places to shift.
        bit     FACSGN
        bpl     QISHFT
        tax
        lda     #255
        sta     BITS                    ; put 377 in when shftr shifts bytes.
        jsr     NEGFCH                  ; truly negate quantity in fac.
        txa
QISHFT: ldx     #<FAC
        cmp     #256-7
        bpl     QINT1                   ; if number of places .ge. 7
        ; shift 1 place at a time.
        jsr     SHIFTR                  ; start shifting bytes, then bits.
        sty     BITS                    ; zero bits since adder wants zero.
QINTRT: rts
QINT1:  tay                             ; put count in counter.
        lda     FACSGN
        and     #128                    ; get sign bit.
        lsr     FACHO                   ; save first shifted byte.
        ora     FACHO
        sta     FACHO
        jsr     ROLSHF                  ; shift the rest.
        sty     BITS                    ; zero [bits].
        rts
        ; greatest integer function.
INT:    lda     FACEXP
        cmp     #8*ADDPRC+152
        bcs     INTRTS                  ; forget it.
        jsr     QINT
        sty     FACOV                   ; clr overflow byte.
        lda     FACSGN
        sty     FACSGN                  ; make fac look positive.
        eor     #128                    ; get complement of sign in carry.
        rol
        lda     #8*ADDPRC+152
        sta     FACEXP
        lda     FACLO
        sta     INTEGR
        jmp     FADFLT
CLRFAC: sta     FACHO                   ; make it really zero.
        sta     FACMOH
        sta     FACMO
        sta     FACLO
        tay
INTRTS: rts

; --- Floating point input routine -------------------------------------
        ; number input is left in fac.
        ; at entry [txtptr] points to the first character in a text buffer.
        ; the first character is also in acca. fin packs the digits
        ; into the fac as an integer and keeps track of where the
        ; decimal point is. [dptflg] tell whether a dp has been
        ; seen. [deccnt] is the number of digits after the dp.
        ; at the end [deccnt] and the exponent are used to
        ; determine how many times to multiply or divide by ten
        ; to get the correct number.
FIN:    rep     #$20                    ; zero deccnt, tenexp, dptflg, expsgn,
        .a16                            ; fac, facsgn and sgnflg.
        stz     DECCNT
        stz     DPTFLG
        stz     FACEXP
        stz     FACMOH
        stz     FACLO
        sep     #$20
        .a8
        stz     SGNFLG
        ldx     #255
        ldy     #0
        bcc     FINDGQ                  ; flags still set from chrget.
        cmp     #'-'                    ; a negative sign?
        bne     QPLUS                   ; no, try plus sign.
        stx     SGNFLG                  ; it's negative. (x=377).
        beq     FINC                    ; always branches.
QPLUS:  cmp     #'$'                    ; hexadecimal constant?
        jeq     FINHEX
        cmp     #'+'                    ; plus sign?
        bne     FIN1                    ; yes, skip it.
FINC:   jsr     CHRGET
FINDGQ: bcc     FINDIG
FIN1:   cmp     #'.'                    ; the dp?
        beq     FINDP                   ; no kidding.
        cmp     #'E'                    ; exponent follows.
        bne     FINE                    ; no.
        ; here to check for sign of exp.
        jsr     CHRGET                  ; yes. get another.
        bcc     FNEDG1                  ; it is a digit. (easier than
        ; backing up pointer.)
        cmp     #MINUTK                 ; minus?
        beq     FINEC1                  ; negate.
        cmp     #'-'                    ; minus sign?
        beq     FINEC1
        cmp     #PLUSTK                 ; plus?
        beq     FINEC
        cmp     #'+'                    ; plus sign?
        beq     FINEC
        bne     FINEC2
FINEC1: ror     EXPSGN                  ; turn it on.
FINEC:  jsr     CHRGET                  ; get another.
FNEDG1: bcc     FINEDG                  ; it is a digit.
FINEC2: bit     EXPSGN
        bpl     FINE
        lda     #0
        sec
        sbc     TENEXP
        jmp     FINE1
FINDP:  ror     DPTFLG
        bit     DPTFLG
        bvc     FINC
FINE:   lda     TENEXP
FINE1:  sec
        sbc     DECCNT                  ; get number of places to shift.
        sta     TENEXP
        beq     FINQNG                  ; negate?
        bpl     FINMUL                  ; positive so multiply.
FINDIV: jsr     DIV10
        inc     TENEXP                  ; done?
        bne     FINDIV                  ; no.
        beq     FINQNG                  ; yes.
FINMUL: jsr     MUL10
        dec     TENEXP                  ; done?
        bne     FINMUL                  ; no
FINQNG: lda     SGNFLG
        bmi     NEGXQS                  ; if positive, return.
        rts
NEGXQS: jmp     NEGOP                   ; otherwise, negate and return.
FINDIG: pha
        bit     DPTFLG
        bpl     FINDG1
        inc     DECCNT
FINDG1: jsr     MUL10
        pla                             ; get it back.
        sec
        sbc     #'0'
        jsr     FINLOG                  ; add it in.
        jmp     FINC
FINLOG: pha
        jsr     MOVAF                   ; save fac for later.
        pla
        jsr     FLOAT                   ; float the value in acca.
        lda     ARGSGN
        eor     FACSGN
        sta     ARISGN                  ; resultant sign.
        ldx     FACEXP                  ; set signs on thing to add.
        jmp     FADDT                   ; add together and return.
        ; here pack in the next digit of the exponent.
        ; multiply the old exp by 10 and add in the next
        ; digit. note: exp overflow is not checked for.
FINEDG: lda     TENEXP                  ; get exp so far.
        cmp     #10                     ; will result be .ge. 100?
        bcc     MLEX10
        lda     #100                    ; get 100.
        bit     EXPSGN
        bmi     MLEXMI                  ; if neg exp, no chk for overr.
        jmp     OVERR
MLEX10: asl                             ; mult by 2 twice
        asl
        clc                             ; possible shift out of high.
        adc     TENEXP                  ; like multiplying by five.
        asl                             ; and now by ten.
        clc
        ldy     #0
        adc     [TXTPTR],y
        sec
        sbc     #'0'
MLEXMI: sta     TENEXP                  ; save result.
        jmp     FINEC

; --- Floating point output routine ------------------------------------
        .segment "TABLES"
NZ0999:        ; 99999999.9499
        .byte   $9B, $3E, $BC, $1F, $FD
NZ9999:        ; 999999999.499
        .byte   $9E, $6E, $6B, $27, $FD
NZMIL:        ; 10^9
        .byte   $9E, $6E, $6B, $28, $00
        .segment "BASIC"
        ; entry to linprt.
INPRT:  write  INTXT
        lda     CURLIN+1
        ldx     CURLIN
LINPRT: stwx    FACHO
        ldx     #144                    ; exponent of 16.
        sec                             ; number is positive.
        jsr     FLOATC
        ldy     #0                      ; no leading space.
        jsr     FOUTC
        jmp     STROUT                  ; print and return.
FOUT:   ldy     #1
FOUTC:  lda     #' '                    ; print space if positive.
        bit     FACSGN
        bpl     FOUT1
        lda     #'-'
FOUT1:  sta     FBUFFR-1,y              ; store the character.
        sta     FACSGN                  ; make fac pos for qint.
        sty     FBUFPT                  ; save for later.
        iny
        lda     #'0'                    ; get zero to type if fac=0.
        ldx     FACEXP
        jeq     FOUT19
        lda     #0
        cpx     #128                    ; is number .lt. 1.0 ?
        beq     FOUT37                  ; no.
        bcs     FOUT7
FOUT37: ldwdi   NZMIL                   ; multiply by 10^6.
        jsr     FMULT
        lda     #256-3*ADDPRC-6
FOUT7:  sta     DECCNT                  ; save count or zero it.
FOUT4:  ldwdi   NZ9999
        jsr     FCOMP                   ; is number .gt. 999999.499 ?
        ; or 999999999.499?
        beq     BIGGES
        bpl     FOUT9                   ; yes. make it smaller.
FOUT3:  ldwdi   NZ0999
        jsr     FCOMP                   ; is number .gt. 99999.9499 ?
        ; or 99999999.9499?
        beq     FOUT38
        bpl     FOUT5                   ; yes. done multiplying.
FOUT38: jsr     MUL10                   ; make it bigger.
        dec     DECCNT
        bne     FOUT3                   ; see if that does it.
        ; this always goes.
FOUT9:  jsr     DIV10                   ; make it smaller.
        inc     DECCNT
        bne     FOUT4                   ; see if that does it.
        ; this always goes.
FOUT5:  jsr     FADDH                   ; add a half to round up.
BIGGES: jsr     QINT
        ldx     #1                      ; decimal point count.
        lda     DECCNT
        clc
        adc     #3*ADDPRC+7             ; should number be printed in e notation?
        ; ie, is number .lt. .01 ?
        bmi     FOUTPI                  ; yes.
        cmp     #3*ADDPRC+8             ; is it .gt. 999999 (999999999)?
        bcs     FOUT6                   ; yes. use e notation.
        adc     #255                    ; number of places before decimal point.
        tax                             ; put into accx.
        lda     #2                      ; no e notation.
FOUTPI: sec
FOUT6:  sbc     #2                      ; effectively add 5 to orig exp.
        sta     TENEXP                  ; that is the exponent to print.
        stx     DECCNT                  ; number of decimal places.
        txa
        beq     FOUT39
        bpl     FOUT8                   ; some places before dec pnt.
FOUT39: ldy     FBUFPT                  ; get pointer to output.
        lda     #'.'                    ; put in "."
        iny
        sta     FBUFFR-1,y
        txa
        beq     FOUT16
        lda     #'0'                    ; get the ensuing zero.
        iny
        sta     FBUFFR-1,y
FOUT16: sty     FBUFPT                  ; save for later.
FOUT8:  ldy     #0
FOUTIM: ldx     #128                    ; first pass thru, accx has msb set.
FOUT2:  lda     FACLO
        clc
        adc     FOUTBL+2+ADDPRC,y
        sta     FACLO
        lda     FACMO
        adc     FOUTBL+1+ADDPRC,y
        sta     FACMO
        lda     FACMOH
        adc     FOUTBL+1,y
        sta     FACMOH
        lda     FACHO
        adc     FOUTBL,y
        sta     FACHO
        inx                             ; it was done yet another time.
        bcs     FOUT41
        bpl     FOUT2
        bmi     FOUT40
FOUT41: bmi     FOUT2
FOUT40: txa
        bcc     FOUTYP                  ; can use acca as is.
        eor     #255                    ; find 11.-[a].
        adc     #10                     ; c is still on to complete negation.
        ; and will always be on after.
FOUTYP: adc     #'0'-1                  ; get a character to print.
        iny                             ; bump pointer up.
        iny
        iny
        iny
        sty     FDECPT
        ldy     FBUFPT
        iny                             ; point to place to store output.
        tax
        and     #127                    ; get rid of msb.
        sta     FBUFFR-1,y
        dec     DECCNT
        bne     STXBUF                  ; not time for dp yet.
        lda     #'.'
        iny
        sta     FBUFFR-1,y              ; store dp.
STXBUF: sty     FBUFPT                  ; store pntr for later.
        ldy     FDECPT
FOUTCM: txa                             ; complement accx
        eor     #255                    ; complement acca.
        and     #128                    ; save only msb.
        tax
        cpy     #FDCEND-FOUTBL
        beq     FOULDY
        cpy     #TIMEND-FOUTBL
        bne     FOUT2                   ; continue with output.
FOULDY: ldy     FBUFPT                  ; get back output pntr.
FOUT11: lda     FBUFFR-1,y              ; remove trailing zeroes.
        dey
        cmp     #'0'
        beq     FOUT11
        cmp     #'.'
        beq     FOUT12                  ; run into dp. stop.
        iny                             ; something else. save it.
FOUT12: lda     #'+'
        ldx     TENEXP
        beq     FOUT17                  ; no exponent to output.
        bpl     FOUT14
        lda     #0
        sec
        sbc     TENEXP
        tax
        lda     #'-'                    ; exponent is negative.
FOUT14: sta     FBUFFR-1+2,y            ; store sign of exp
        lda     #'E'
        sta     FBUFFR-1+1,y            ; store the "e" character.
        txa
        ldx     #'0'-1
        sec
FOUT15: inx                             ; move closer to output value.
        sbc     #10                     ; subtract 10.
        bcs     FOUT15                  ; not negative yet.
        adc     #'0'+10                 ; get second output character.
        sta     FBUFFR-1+4,y            ; store high digit.
        txa
        sta     FBUFFR-1+3,y            ; store low digit.
        lda     #0                      ; put in terminator.
        sta     FBUFFR-1+5,y
        beq     FOUT20                  ; return. (always branches).
FOUT19: sta     FBUFFR-1,y              ; store the character.
FOUT17: lda     #0                      ; a terminator.
        sta     FBUFFR-1+1,y
FOUT20: ldwdi   FBUFFR
FPWRRT: rts                             ; all done.
        .segment "TABLES"
FHALF:        ; 1/2
        .byte   $80, $00
ZERO:
        .byte   $00, $00, $00
; power of ten table
FOUTBL:        ; -100,000,000
        .byte   $FA, $0A, $1F, $00, $00
        .byte   $98, $96, $80, $FF, $F0
        .byte   $BD, $C0, $00, $01, $86
        .byte   $A0, $FF, $FF, $D8, $F0
        .byte   $00, $00, $03, $E8, $FF
        .byte   $FF, $FF, $9C, $00, $00
        .byte   $00, $0A, $FF, $FF, $FF
        .byte   $FF
FDCEND:
        .byte   $FF, $DF, $0A, $80, $00
        .byte   $03, $4B, $C0, $FF, $FF
        .byte   $73, $60, $00, $00, $0E
        .byte   $10, $FF, $FF, $FD, $A8
        .byte   $00, $00, $00, $3C
TIMEND:
        .segment "BASIC"

; --- Exponentiation and square root function --------------------------
        ; square root function --- sqr(a)
        ; use sqr(x)=x^.5
SQR:    jsr     MOVAF                   ; move fac into arg.
        ldwdi   FHALF
        jsr     MOVFM                   ; put memory into fac.
        ; last thing fetched is facexp. into accx.
; jmp	fpwrt		;fall into fpwrt.
        ; exponentiation ---  x^y.
        ; n.b.  0^0=1
        ; first check if y=0. if so, the result is 1.
        ; next check if x=0. if so the result is 0.
        ; then check if x.gt.0. if not check that y is an integer.
        ; if so, negate x, so that log doesn't give fcerr.
        ; if x is negative and y is odd, negate the result
        ; returned by exp.
        ; to compute the result use x^y=exp((y*log(x)).
FPWRT:  beq     EXP                     ; if fac=0, just exponentiate that.
        lda     ARGEXP                  ; is x=0?
        bne     FPWRT1
        jmp     ZEROF1                  ; zero fac.
FPWRT1: ldxyi   TEMPF3                  ; save for later in a temp.
        jsr     MOVMF
        ; y=0 already. good in case no one calls int.
        lda     ARGSGN
        bpl     FPWR1                   ; no problems if x.gt.0.
        jsr     INT                     ; integerize the fac.
        ldwdi   TEMPF3                  ; get addr of comperand.
        jsr     FCOMP                   ; equal?
        bne     FPWR1                   ; leave x neg. log will blow him out.
        ; a=-1 and y is irrelevant.
        tya                             ; negate x. make positive.
        ldy     INTEGR                  ; get evenness.
FPWR1:  jsr     MOVFA1                  ; alternate entry point.
        tya
        pha                             ; save evenness for later.
        jsr     LOG                     ; find log.
        ldwdi   TEMPF3                  ; multiply fac times log(x).
        jsr     FMULT
        jsr     EXP                     ; exponentiate the fac.
        pla
        lsr                             ; is it even?
        bcc     NEGRTS                  ; yes. or x.gt.0.
        ; negate the number in fac.
NEGOP:  lda     FACEXP
        beq     NEGRTS
        com     FACSGN
NEGRTS: rts

; --- Exponentiation function ------------------------------------------
        ; first save the original argument and multiply the fac by
        ; log2(e). the result is used to determine if overflow
        ; will occur since exp(x)=2^(x*log2(e)) where
        ; log2(e)=log(e) base 2. then save the integer part of
        ; this to scale the answer at the end. since
        ; 2^y=2^int(y)*2^(y-int(y)) and 2^int(y) is easy to compute.
        ; now compute 2^(x*log2(e)-int(x*log2(e)) by
        ; p(ln(2)*(int(x*log2(e))+1)-x) where p is an approximation
        ; polynomial. the result is then scaled by the power of 2
        ; previously saved.
        .segment "TABLES"
LOGEB2:        ; log(e) base 2.
        .byte   $81, $38, $AA, $3B, $29
EXPCON:        ; degree-1
        .byte   $07, $71, $34, $58, $3E
        .byte   $56, $74, $16, $7E, $B3
        .byte   $1B, $77, $2F, $EE, $E3
        .byte   $85, $7A, $1D, $84, $1C
        .byte   $2A, $7C, $63, $59, $58
        .byte   $0A, $7E, $75, $FD, $E7
        .byte   $C6, $80, $31, $72, $18
        .byte   $10, $81, $00, $00, $00
        .byte   $00
        .segment "BASIC"
EXP:
        ldwdi   LOGEB2                  ; multiply by log(e) base 2.
        jsr     FMULT
        lda     FACOV
        adc     #80
        bcc     STOLD
        jsr     INCRND
STOLD:  sta     OLDOV
        jsr     MOVEF                   ; to save in arg without round.
        lda     FACEXP
        cmp     #136                    ; if abs(fac) .ge. 128, too big.
        bcc     EXP1
GOMLDV: jsr     MLDVEX                  ; overflow or overflow.
EXP1:   jsr     INT
        lda     INTEGR                  ; get low part.
        clc
        adc     #129
        beq     GOMLDV                  ; overflow or overflow !!
        sec
        sbc     #1                      ; subtract 1.
        pha                             ; save a while.
        ldx     #4+ADDPRC               ; prep to swap fac and arg.
SWAPLP: lda     ARGEXP,x
        ldy     FACEXP,x
        sta     FACEXP,x
        sty     ARGEXP,x
        dex
        bpl     SWAPLP
        lda     OLDOV
        sta     FACOV
        jsr     FSUBT
        jsr     NEGOP                   ; negate fac.
        ldwdi   EXPCON
        jsr     POLY
        clr     ARISGN                  ; multiply by positive 1.0.
        pla                             ; get scale factor.
        jsr     MLDEXP                  ; modify facexp and check for overflow.
        rts                             ; has to do jsr due to pulas in muldiv.

; --- Polynomial evaluator and the random number generator -------------
        ; evaluate p(x^2)*x
        ; pointer to degree is in [y,a].
        ; the constants follow the degree.
        ; for x=fac, compute:
        ; c0*x+c1*x^3+c2*x^5+c3*x^7+...+c(n)*x^(2*n+1)
POLYX:  stwd    POLYPT                  ; retain polynomial pointer for later.
        jsr     MOV1F                   ; save fac in factmp.
        ldwdi   TEMPF1
        jsr     FMULT                   ; compute x^2.
        jsr     POLY1                   ; compute p(x^2).
        ldwdi   TEMPF1
        jmp     FMULT                   ; multiply by fac again.
        ; polynomial evaluator.
        ; pointer to degree is in [y,a].
        ; compute:
        ; c0+c1*x+c2*x^2+c3*x^3+c4*x^4+...+c(n-1)*x^(n-1)+c(n)*x^n.
POLY:   stwd    POLYPT
POLY1:  jsr     MOV2F                   ; save fac.
        lda     (POLYPT),y
        sta     DEGREE
        ldy     POLYPT
        iny
        tya
        bne     POLY3
        inc     POLYPT+1
POLY3:  sta     POLYPT
        ldy     POLYPT+1
POLY2:  jsr     FMULT
        ldwd    POLYPT                  ; get current pointer.
        clc
        adc     #4+ADDPRC
        bcc     POLY4
        iny
POLY4:  stwd    POLYPT
        jsr     FADD                    ; add in constant.
        ldwdi   TEMPF2                  ; multiply the original fac.
        dec     DEGREE                  ; done?
        bne     POLY2
RANDRT: rts                             ; yes.
        ; psuedo-random number generator.
        ; if arg=0, the last random number generated is returned.
        ; if arg .lt. 0, a new sequence of random numbers is
        ; started using the argument.
        ; to form the next random number in the sequence,
        ; multiply the previous random number by a random constant
        ; and add in another random constant. the then ho
        ; and lo bytes are switched, the exponent is put where
        ; it will be shifted in by normal, and the exponent in the fac
        ; is set to 200 so the result will be less than 1. this
        ; is then normalized and saved for the next time.
        ; the ho and low bytes were switched so there will be a
        ; random chance of getting a number less than or greater
        ; than .5 .
        .segment "TABLES"
RMULZC:
        .byte   $98, $35, $44, $7A, $00
RADDZC:
        .byte   $68, $28, $B1, $46, $00
        .segment "BASIC"
RND:    jsr     SIGN                    ; get sign into accx.
        ; get into accx, since "movfm" uses accx.
        bmi     RND1                    ; start new sequence if negative.
        bne     QSETNR
        ; zero: take timers and video line, which run freely.
        lda     f:$00DC04
        sta     FACHO
        lda     f:$00D002
        sta     FACMOH
        lda     f:$00DC05
        sta     FACMO
        lda     f:$00DC04
        sta     FACLO
        jmp     STRNEX
QSETNR: ldwdi   RNDX                    ; get last one into fac.
        jsr     MOVFM
        ; restore last one.
        ldwdi   RMULZC                  ; multiply by random constant.
        jsr     FMULT
        ldwdi   RADDZC
        jsr     FADD                    ; add random constant.
RND1:   ldx     FACLO
        lda     FACHO
        sta     FACLO
        stx     FACHO                   ; reverse ho and lo.
        ldx     FACMOH
        lda     FACMO
        sta     FACMOH
        stx     FACMO
STRNEX: clr     FACSGN                  ; make number positive.
        lda     FACEXP                  ; put exp where it will
        sta     FACOV                   ; be shifted in by normal.
        lda     #128
        sta     FACEXP                  ; make result between 0 and 1.
        jsr     NORMAL                  ; normalize.
        ldxyi   RNDX
GMOVMF: jmp     MOVMF                   ; put new one into memory.

; --- Sine, cosine and tangent functions -------------------------------
        ; cosine function.
        ; use cos(x)=sin(x+pi/2)
COS:    ldwdi   PI2                     ; pntr to pi/2.
        jsr     FADD                    ; add it in.
        ; fall into sin.
        ; sine function.
        ; use identities to get fac in quadrants i or iv.
        ; the fac is divided by 2*pi and the integer part is ignored
        ; because sin(x+2*pi)=sin(x). then the argument can be compared
        ; with pi/2 by comparing the result of the division
        ; with pi/2/(2*pi)=1/4.
        ; identities are then used to get the result in quadrants
        ; i or iv. an approximation polynomial is then used to
        ; compute sin(x).
SIN:    jsr     MOVAF
        ldwdi   TWOPI                   ; get pntr to divisor.
        ldx     ARGSGN                  ; get sign of result.
        jsr     FDIVF
        jsr     MOVAF                   ; get result into arg.
        jsr     INT                     ; integerize fac.
        clr     ARISGN                  ; always have the same sign.
        jsr     FSUBT                   ; keep only the fractional part.
        ldwdi   FR4                     ; get pntr to 1/4.
        jsr     FSUB                    ; compute 1/4-fac.
        lda     FACSGN                  ; save sign for later.
        pha
        bpl     SIN1                    ; first quadrant.
        jsr     FADDH                   ; add 1/2 to fac.
        lda     FACSGN                  ; sign is negative?
        bmi     SIN2
        com     TANSGN                  ; quadrants ii and iii come here.
SIN1:   jsr     NEGOP                   ; if positive, negate it.
SIN2:   ldwdi   FR4                     ; pointer to 1/4.
        jsr     FADD                    ; add it in.
        pla                             ; get original quadrant.
        bpl     SIN3
        jsr     NEGOP                   ; if negative, negate result.
SIN3:   ldwdi   SINCON
GPOLYX: jmp     POLYX                   ; do approximation polynomial.
        ; tangent function.
TAN:    jsr     MOV1F                   ; move fac into temporary.
        clr     TANSGN                  ; remember whether to negate.
        jsr     SIN                     ; compute the sin.
        ldxyi   TEMPF3
        jsr     GMOVMF                  ; put sign into other temp.
        ldwdi   TEMPF1
        jsr     MOVFM                   ; put this memory loc into fac.
        clr     FACSGN                  ; start off positive.
        lda     TANSGN
        jsr     COSC                    ; compute cosine.
        ldwdi   TEMPF3                  ; address of sine value.
GFDIV:  jmp     FDIV                    ; divide sine by cosine and return.
COSC:   pha
        jmp     SIN1
        .segment "TABLES"
PI2:        ; pi/2
        .byte   $81, $49, $0F, $DA, $A2
TWOPI:        ; 2*pi.
        .byte   $83, $49, $0F, $DA, $A2
FR4:        ; 1/4
        .byte   $7F, $00, $00, $00, $00
SINCON:        ; degree-1.
        .byte   $05, $84, $E6, $1A, $2D
        .byte   $1B, $86, $28, $07, $FB
        .byte   $F8, $87, $99, $68, $89
        .byte   $01, $87, $23, $35, $DF
        .byte   $E1, $86, $A5, $5D, $E7
        .byte   $28, $83, $49, $0F, $DA
        .byte   $A2
        .segment "BASIC"

; --- Arctangent function ----------------------------------------------
        ; use identities to get arg between 0 and 1 and then use an
        ; approximation polynomial to compute arctan(x).
ATN:    lda     FACSGN                  ; what is sign?
        pha                             ; (meanwhile save for later.)
        bpl     ATN1
        jsr     NEGOP                   ; if negative, negate fac.
        ; use arctan(x)=-arctan(-x) .
ATN1:   lda     FACEXP
        pha                             ; save this too for later.
        cmp     #129                    ; see if fac .ge. 1.0 .
        bcc     ATN2                    ; it is less than 1.
        ldwdi   FONE                    ; get pntr to 1.0 .
        jsr     FDIV                    ; compute reciprocal.
        ; use arctan(x)=pi/2-arctan(1/x) .
ATN2:   ldwdi   ATNCON                  ; pntr to arctan constants.
        jsr     POLYX
        pla
        cmp     #129                    ; was original argument .lt. 1 ?
        bcc     ATN3                    ; yes.
        ldwdi   PI2
        jsr     FSUB                    ; subtract arctagn from pi/2.
ATN3:   pla                             ; was original argument positive?
        bpl     ATN4                    ; yes.
        jmp     NEGOP                   ; if negative, negate result.
ATN4:   rts                             ; all done.
        .segment "TABLES"
ATNCON:        ; degree-1.
        .byte   $0B, $76, $B3, $83, $BD
        .byte   $D3, $79, $1E, $F4, $A6
        .byte   $F5, $7B, $83, $FC, $B0
        .byte   $10, $7C, $0C, $1F, $67
        .byte   $CA, $7C, $DE, $53, $CB
        .byte   $C1, $7D, $14, $64, $70
        .byte   $4C, $7D, $B7, $EA, $51
        .byte   $7A, $7D, $63, $30, $88
        .byte   $7E, $7E, $92, $44, $99
        .byte   $3A, $7E, $4C, $CC, $91
        .byte   $C7, $7F, $AA, $AA, $AA
        .byte   $13, $81, $00, $00, $00
        .byte   $00
        .segment "BASIC"
