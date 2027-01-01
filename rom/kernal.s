; C24 Kernal: startup, screen, keyboard, clock and interrupts.
;
; Programs call it with JSL to the jump table from $00:FE00, from any bank and with
; registers of any width. Each entry preserves all registers, except those in which it
; returns a result.
;
; The code runs in bank $80, with 16-bit registers, data bank 0 and its own direct
; page at $0200. The zero page is left to programs.

        .p816
        .smart  off
        .macpack longbranch
        .include "data/kernal.inc"
        .include "data/basic.inc"
        .import error_base, main_base, crunch_base, list_base, gone_base, eval_base, usr_base
        .import ROM_BASE                  ; defined in c24.cfg

; Video chip
PPU_CONTROL = $D000
PPU_STATUS     = $D001
PPU_BANK     = $D003
PPU_MAP     = $D004
PPU_CHARS    = $D006
PPU_SPRITE    = $D008
PPU_PALETTE   = $D00A
PPU_COLOR    = $D00B

; CIA and SID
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

MAP         = W_BANK * $10000 + W_MAP
TABLE       = W_BANK * $10000 + W_SPRITE
CARTRIDGE     = $400000

PAGE        = $0200             ; direct page of the Kernal
STACK          = $1FFF          ; top of the stack

ROWS         = 25
COLUMNS       = 80
ROW_BYTES     = COLUMNS * 2
LAST_ROW        = ROWS - 1

; Timer A of CIA 1 gives 60 interrupts per second in NTSC and PAL.
TIMER_NTSC    = 17044           ; 1,022,727 Hz / 60 - 1
TIMER_PAL     = 16307           ; 978,454 Hz / 60 - 1
DAY        = 24 * 60 * 60 * 60

BLINK     = 20                  ; times in sixtieths of a second
REPEAT_DELAY       = 24         ; before repeating a key
REPEAT_EVERY          = 4       ; between one repetition and the next
MAX_KEYS     = 10
MAX_FILES      = 10

; ---------------------------------------------------------------------------
        .segment "PAGE" : zeropage

stop_key:  .res 2               ; K_STKEY: bit 7 is 1 while RUN/STOP is pressed
out_device:      .res 2         ; K_DFLTO: output device, 0 or 3 for the screen
in_device:     .res 2           ; K_DFLTN: input device
        .assert in_device + PAGE = K_DFLTN, lderror, "K_DFLTN out of place"
        .assert stop_key + PAGE = K_STKEY, lderror, "K_STKEY out of place"
        .assert out_device + PAGE = K_DFLTO, lderror, "K_DFLTO out of place"

screen:                         ; cleared by CINT
character:   .res 2
column: .res 2
row:    .res 2
attribute:   .res 2             ; high byte of the written cells
reverse:     .res 2             ; $80 after RVS ON
quotes: .res 2                 ; 1 inside quotes: controls are visible
inserts: .res 2                 ; spaces opened with INST
editor: .res 2             ; 1 while a line is being typed in CHRIN
reading:     .res 2             ; 1 while CHRIN returns the line
read_pos:   .res 2
read_end:  .res 2
start_r:    .res 2              ; where typing started
start_c:    .res 2
cur_on: .res 2
cur_shown:   .res 2             ; 1 if the cursor cell is reversed
cur_count:   .res 2
cur_cell:   .res 2              ; original cell under the cursor
pointer:   .res 4               ; cursor row in the map, 24 bits
continued:    .res (ROWS + 1) * 2 ; 1 if the row continues the one above
screen_end:

keys:                           ; cleared by IOINIT
now:    .res 8                ; one bit per pressed key
before: .res 8            ; previous reading
fresh:  .res 2
layer:  .res 2              ; 0, 64, 128 or 192: code table
mode:   .res 2             ; 1 = letters swapped
both_shifts:     .res 2         ; 1 if C= and SHIFT were already pressed
rep_key:   .res 2               ; key to repeat, $FFFF if none
rep_count:   .res 2
n_keys: .res 2
head:   .res 2
queue:  .res 16
keys_end:

jiffies:    .res 4              ; sixtieths of a second
tmp:    .res 2
tmp2:   .res 2
tmp3:   .res 2
text:   .res 4
text2:  .res 4

; Files
status: .res 2            ; READST
messages:    .res 2
n_files:      .res 2
f_numbers:    .res MAX_FILES
f_devices:      .res MAX_FILES
lfs_file:    .res 2
lfs_device:    .res 2
lfs_sec:     .res 2
name:   .res 4
name_len:      .res 2

; Tape
t_locked:    .res 2             ; motor stopped until the key goes up
t_sp:   .res 2             ; stack to go back to on STOP...
t_sp2:  .res 2             ; ...and when t_limit expires
t_limit:    .res 2
t_where:      .res 4            ; data of the block and its length
t_length:      .res 2
t_verify:  .res 2
t_hurry:    .res 2
t_search:     .res 2
t_state:     .res 2
t_copy: .res 2
t_pos:  .res 2
t_threshold0:   .res 2          ; minimum difference between the two pulses of a bit
t_byte_time:     .res 2         ; time of one byte
tf_pos: .res 2               ; next character of the data file
t_counts:                       ; cleared for each block
t_errors:    .res 2
t_next: .res 2
t_left: .res 2
t_different:   .res 2
t_excess:   .res 2
t_pass: .res 2
t_checksum:     .res 2          ; check byte
t_xor:  .res 2             ; XOR of those read so far
t_counts_end:

; While the tape is moving nothing is written to the screen: these use its variables.
t_byte       = tmp
t_count      = tmp2
t_icr        = tmp3
t_time      = text
t_short      = text + 2
t_threshold1    = text2
t_threshold2    = text2 + 2

; ---------------------------------------------------------------------------
; Entering and leaving the entries. After "enter" the registers of the caller are on the
; stack at these distances: to return a value, write it there.
S_Y = 1
S_X = 3
S_A = 5
S_P = 10

.macro kernal_page
        pea     PAGE
        pld
        pea     $0000
        plb
        plb
.endmacro

.macro enter
        php
        rep     #$38
        .a16
        .i16
        phb
        phd
        pha
        phx
        phy
        kernal_page
.endmacro

.macro entry name, routine
        .assert * = name, lderror, "entry out of place in the jump table"
        jml     routine
.endmacro
.macro vector_entry name, vector
        .assert * = name, lderror, "entry out of place in the jump table"
        jml     [vector]
        nop
.endmacro

        .segment "JUMPS"
        entry    K_CINT, k_cint
        entry    K_IOINIT, k_ioinit
        entry    K_RESTOR, k_restor
        vector_entry K_CHROUT, V_CHROUT
        vector_entry K_CHRIN, V_CHRIN
        vector_entry K_GETIN, V_GETIN
        vector_entry K_STOP, V_STOP
        entry    K_STROUT, k_strout
        entry    K_PLOT, k_plot
        entry    K_CURSOR, k_cursor
        entry    K_COLOR, k_color
        entry    K_RDTIM, k_rdtim
        entry    K_SETTIM, k_settim
        entry    K_SETLFS, k_setlfs
        entry    K_SETNAM, k_setnam
        entry    K_SETMSG, k_setmsg
        entry    K_READST, k_readst
        entry    K_OPEN, k_open
        entry    K_CLOSE, k_close
        entry    K_CHKIN, k_chkin
        entry    K_CHKOUT, k_chkout
        entry    K_CLRCHN, k_clrchn
        entry    K_CLALL, k_clall
        entry    K_LOAD, k_load
        entry    K_SAVE, k_save
        .repeat 64 - N_ENTRIES
        jml     missing
        .endrepeat

; Interrupt entry. The vector in RAM comes before any register is saved: a program can
; therefore answer a line interrupt within HBlank.
        .segment "LOW"
        .a8
        .i8
power_on:
        sei
        clc
        xce
        jml     startup
native_irq:     jml     [V_IRQ]
native_nmi:     jml     [V_NMI]
native_brk:     jml     [V_BRK]
nothing:         rti

        .segment "VECTORS"
; Native mode: COP, BRK, ABORT, NMI, reserved, IRQ
        .addr   nothing, native_brk, nothing, native_nmi, nothing, native_irq
        .res    4, $FF
; Emulation mode: COP, reserved, ABORT, NMI, RESET, IRQ/BRK
        .addr   nothing, nothing, nothing, nothing, power_on, nothing

; ---------------------------------------------------------------------------
; Startup
        .segment "KERNAL"
        .a16
        .i16
startup:
        rep     #$38
        ldx     #STACK
        txs
        kernal_page
        sep     #$20
        .a8
        stz     PPU_CONTROL
        rep     #$20
        .a16
        ldx     #$01FE                  ; Kernal page and vectors
:       stz     a:PAGE,x
        dex
        dex
        bpl     :-
        jsr     vectors
        jsr     inputs
        jsr     video

        lda     f:CARTRIDGE
        cmp     #$4143                  ; "CA"
        bne     @basic
        lda     f:CARTRIDGE + 2
        cmp     #$5452                  ; "RT"
        bne     @basic
        jsl     CARTRIDGE + 4
        rep     #$38
        kernal_page
@basic:
        jsr     turn_on
        cli
        jml     B_COLD

; STOP + RESTORE and BRK: restart without touching the programs in memory.
restart:
        sei
        rep     #$38
        ldx     #STACK
        txs
        kernal_page
        jsr     vectors
        jsr     inputs
        jsr     video
        jsr     turn_on
        stz     n_files
        stz     in_device
        stz     out_device
        cli
        jml     B_WARM

missing:                                ; free entries of the jump table
        sec
        rtl

; Common exit of the entries.
leave:
        ply
        plx
        pla
        pld
        plb
        plp
        rtl

; Like "leave", with Z = 1 if the low byte of A is zero: the two XBA set the flags on 8
; bits whatever the width of A.
leave_z:
        ply
        plx
        pla
        pld
        plb
        plp
        xba
        xba
        rtl

; RESTOR: puts the vectors back in RAM.
k_restor:
        enter
        jsr     vectors
        bra     leave

vectors:
        php
        sei
        sep     #$20
        .a8
        ldx     #rom_vectors_end - rom_vectors - 1
:       lda     f:rom_vectors,x
        sta     a:V_IRQ,x
        dex
        bpl     :-
        plp
        .a16
        rts

rom_vectors:
        .faraddr irq_base, nmi_base, restart
        .faraddr k_chrout, k_chrin, k_getin, k_stop
        .faraddr error_base, main_base, crunch_base, list_base, gone_base, eval_base, usr_base
rom_vectors_end:

; IOINIT: CIA, SID and keyboard. Starts the 60 Hz interrupt.
k_ioinit:
        enter
        jsr     inputs
        jmp     leave

inputs:
        php
        sei
        ldx     #keys_end - keys - 2
:       stz     keys,x
        dex
        dex
        bpl     :-
        dec     rep_key                 ; none

        ldx     #$3E                    ; silent SIDs
:       stz     SID,x
        dex
        dex
        bpl     :-

        lda     #$0000
        sta     CIA1_CRA                ; timers stopped
        sta     CIA2_CRA
        lda     #MOTOR_OFF
        sta     CIA2_PRA
        lda     #$00FF                  ; A as output, B as input
        sta     CIA1_DDRA
        lda     #$0005                  ; tape: write and motor as outputs
        sta     CIA2_DDRA
        sep     #$20
        .a8
        lda     #$7F
        sta     CIA1_ICR
        sta     CIA2_ICR
        lda     CIA1_ICR
        lda     CIA2_ICR
        lda     PPU_STATUS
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
; CINT: puts the screen back as it is at power-on.
k_cint:
        enter
        sei
        jsr     video
        jsr     turn_on
        jmp     leave

video:
        sep     #$20
        .a8
        stz     PPU_CONTROL
        lda     #W_BANK
        sta     PPU_BANK
        rep     #$20
        .a16
        lda     #W_MAP
        sta     PPU_MAP
        lda     #W_CHARS
        sta     PPU_CHARS
        lda     #W_SPRITE
        sta     PPU_SPRITE

        ldx     #screen_end - screen - 2
:       stz     screen,x
        dex
        dex
        bpl     :-
        lda     #W_BANK
        sta     pointer + 2
        sta     text + 2
        sta     text2 + 2
        lda     #$0100                  ; palette 1, white
        sta     attribute

; Palettes: color 0 is the background, the others are the 8 inks starting from that of
; the palette.
        sep     #$20
        .a8
        stz     PPU_PALETTE
        rep     #$20
        .a16
        ldy     #0
@color:
        tya
        and     #$0007
        beq     @background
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
        lda     f:inks,x
        bra     :+
@background:
        lda     f:background
:       sep     #$20
        .a8
        sta     PPU_COLOR
        xba
        sta     PPU_COLOR
        rep     #$20
        .a16
        iny
        cpy     #128
        bne     @color

; Font: from 1 to 3 bits per pixel. Each row has 4 bytes and the first is enough. Glyphs
; from 128 to 255 are the same with background and ink swapped.
        lda     #W_CHARS
        sta     text
        lda     #W_CHARS + 128 * 32
        sta     text2
        ldx     #0
        ldy     #0
:       lda     f:font,x
        and     #$00FF
        sta     [text],y
        eor     #$00FF
        sta     [text2],y
        iny
        iny
        lda     #0
        sta     [text],y
        sta     [text2],y
        iny
        iny
        inx
        cpx     #128 * 8
        bne     :-

; Sprites hidden below the screen.
        ldx     #0
:       lda     #0
        sta     f:TABLE,x
        sta     f:TABLE + 4,x
        lda     #200
        sta     f:TABLE + 2,x
        txa
        clc
        adc     #6
        tax
        cpx     #128 * 6
        bne     :-
        jmp     clear_screen

; Turns the video on at the start of a VBlank. This way the chip has time to read the
; sprite table and the first row, and the first frame is already right.
turn_on:
        sep     #$20
        .a8
:       lda     PPU_STATUS
        lsr
        bcs     :-
:       lda     PPU_STATUS
        lsr
        bcc     :-
        lda     #$03                    ; video and sprites
        sta     PPU_CONTROL
        rep     #$20
        .a16
        rts

.macro rgb red, green, blue
        .word   (red >> 3) | ((green >> 3) << 5) | ((blue >> 3) << 10)
.endmacro
background:         rgb $10, $40, $50
inks:   rgb $08, $10, $18             ; black
                rgb $F8, $F0, $D8       ; white
                rgb $F0, $60, $58       ; red
                rgb $70, $D8, $D0       ; cyan
                rgb $D0, $90, $E8       ; purple
                rgb $80, $D0, $68       ; green
                rgb $68, $A0, $F8       ; blue
                rgb $F8, $D0, $50       ; yellow

; COLOR: color A (15 bits) in entry X of the palette, from 0 to 127. From 128 up it changes
; the background, that is, color 0 of the 8 text palettes.
k_color:
        enter
        cpx     #128
        bcs     @background
        jsr     put_color
        jmp     leave
@background:
        ldx     #0
:       jsr     put_color
        pha
        txa
        clc
        adc     #8
        tax
        pla
        cpx     #64
        bne     :-
        jmp     leave

put_color:                              ; preserves A and X
        php
        sei
        pha
        txa
        asl
        sep     #$20
        .a8
        sta     PPU_PALETTE
        lda     1,s
        sta     PPU_COLOR
        lda     2,s
        sta     PPU_COLOR
        rep     #$20
        .a16
        pla
        plp
        rts

; ---------------------------------------------------------------------------
; CHROUT: writes character A to the output device.
k_chrout:
        enter
        and     #$00FF
        ldx     out_device
        dex
        beq     @tape
        jsr     write_one
        ldx     out_device
        beq     :+
        jmp     leave_ok
:       jmp     leave
@tape:
        jsr     write_char
        bcs     :+
        jmp     leave_ok
:       jmp     leave_error

; STROUT: writes the text at address A of bank X, up to a zero.
k_strout:
        enter
        txy
        tax
:       sty     text + 2                ; CHROUT may change the pointer
        stx     text
        lda     [text]
        and     #$00FF
        beq     :+
        jsl     K_CHROUT
        inx
        bne     :-
        iny                             ; the text continues in the next bank
        bra     :-
:       jmp     leave

; Removes the cursor before writing and puts it back afterwards.
write_one:
        ldx     reading                 ; writing interrupts reading by CHRIN
        beq     :+
        stz     reading
        stz     quotes
:       ldx     cur_on
        beq     print
        pha
        jsr     remove_cursor
        pla
        jsr     print
        jmp     cursor_up

print:
        sta     character
        cmp     #13
        beq     @return
        cmp     #141
        bne     :+
@return:
        jmp     return
:       bit     #$0060                  ; 32-127 and 160-255 are visible
        bne     normal

; Control code. Inside quotes and in the spaces opened with INST it is shown instead of
; executed. DEL still acts inside quotes, INST after another INST.
        cmp     #20
        beq     @del
        cmp     #148
        beq     @inst
        ldx     quotes
        bne     show
@del:   ldx     inserts
        bne     show
        bra     execute
@inst:  ldx     quotes
        bne     show
execute:
        cmp     #$0080
        bcc     :+
        sbc     #$0060                  ; 128-159 follow 0-31
:       asl
        tax
        jmp     (controls-ROM_BASE,x)  ; offset within bank $80, see ROM_BASE in c24.cfg

; A control appears as a reversed letter: 0-31 from "@", 128-159 from "`".
show:
        cmp     #$0080
        and     #$001F
        bcc     :+
        ora     #$0020
:       ora     #$00C0
        bra     put

normal:
        cmp     #$22                    ; quotes
        bne     :+
        lda     quotes
        eor     #$0001
        sta     quotes
        lda     #$22
:       cmp     #127
        bcc     @glyph
        bne     :+
        lda     #223                    ; 127 is the same as 223, as in the C64
:       tax
        lda     f:high_glyphs - 160,x
        and     #$00FF
@glyph: ora     reverse

put:                                    ; glyph A in the cursor cell
        ora     attribute
        pha
        lda     column
        asl
        tay
        pla
        sta     [pointer],y
        lda     inserts
        beq     advance
        dec     inserts

; A line of text can take two rows of the screen, that is, 160 characters.
advance:
        inc     column
        lda     column
        cmp     #COLUMNS
        bcc     @done
        stz     column
        lda     row
        asl
        tax
        lda     continued + 2,x
        ora     continued,x
        bne     go_down
        lda     editor
        beq     :+
        jsr     extend_text
        bra     go_down
:       jsr     go_down
        lda     row
        asl
        tax
        lda     #1
        sta     continued,x
        stz     continued + 2,x
@done:  rts

return:
        stz     inserts
        stz     reverse
        stz     quotes
        stz     column
        jsr     last_row
        sta     row

go_down:
        lda     row
        cmp     #LAST_ROW
        bcc     :+
        jsr     scroll
        bra     compute
:       inc     row

compute:                                ; address of the cursor row
        lda     row
        jsr     times_row
        sta     pointer
        rts

times_row:                              ; A = A * 160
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

last_row:                               ; last row of the text under the cursor
        lda     row
        asl
        tax
        lda     row
        ldy     continued + 2,x
        beq     :+
        inc
:       rts

first_row:                              ; first row of the text that goes through A
        asl
        tax
        lsr
        ldy     continued,x
        beq     :+
        dec
:       rts

text_end:                               ; distance of the last cell of the text
        jsr     last_row
        inc
        jsr     times_row
        dec
        dec
        rts

cursor_cell:                            ; X = distance of the cursor cell
        lda     column
        asl
        clc
        adc     pointer
        tax
        rts

; Moves everything up by one row.
scroll:
        lda     #LAST_ROW * ROW_BYTES - 1
        ldx     #W_MAP + ROW_BYTES
        ldy     #W_MAP
        mvn     #W_BANK, #W_BANK
        pea     $0000                   ; MVN has changed the data bank
        plb
        plb
        ldx     #0
:       lda     continued + 2,x
        sta     continued,x
        inx
        inx
        cpx     #LAST_ROW * 2
        bne     :-
        stz     continued,x
        stz     continued
        lda     start_r
        bne     :+
        stz     start_c
        bra     :++
:       dec     start_r
:       lda     #LAST_ROW

clear_row:                              ; row A
        jsr     times_row
        tax
        ldy     #COLUMNS
        lda     #' '
        ora     attribute
:       sta     f:MAP,x
        inx
        inx
        dey
        bne     :-
        rts

; Gives the text under the cursor a second, empty row.
extend_text:
        lda     row
        cmp     #LAST_ROW
        bcc     :+
        jsr     scroll
        dec     row
        jsr     compute
        bra     @mark
:       jsr     open_row
@mark:  lda     row
        asl
        tax
        lda     #1
        sta     continued + 2,x
        rts

; Opens an empty row below the cursor row, which cannot be the last one.
open_row:
        lda     #LAST_ROW - 1
        sec
        sbc     row
        beq     @signs
        jsr     times_row
        dec
        ldx     #W_MAP + LAST_ROW * ROW_BYTES - 1
        ldy     #W_MAP + ROWS * ROW_BYTES - 1
        mvp     #W_BANK, #W_BANK
        pea     $0000
        plb
        plb
@signs: lda     row
        asl
        sta     tmp
        ldx     #(LAST_ROW - 1) * 2
:       cpx     tmp
        beq     :+
        lda     continued,x
        sta     continued + 2,x
        dex
        dex
        bra     :-
:       stz     continued + 2,x
        lda     row
        cmp     start_r
        bcs     :+
        inc     start_r
:       inc
        bra     clear_row

; --- Control codes ----------------------------------------------------------
right:
        lda     column
        cmp     #COLUMNS - 1
        bcs     :+
        inc     column
        rts
:       stz     column
        jmp     go_down

left:
        lda     column
        beq     :+
        dec     column
        rts
:       lda     row
        beq     no_op
        dec     row
        lda     #COLUMNS - 1
        sta     column
        jmp     compute

up:
        lda     row
        beq     no_op
        dec     row
        jmp     compute

clear_screen:
        lda     #' '
        ora     attribute
        ldx     #ROWS * ROW_BYTES - 2
:       sta     f:MAP,x
        dex
        dex
        bpl     :-
        ldx     #ROWS * 2
:       stz     continued,x
        dex
        dex
        bpl     :-
home:
        stz     row
        stz     column
        jmp     compute

reverse_on:
        lda     #$0080
        sta     reverse
        rts
reverse_off:
        stz     reverse
no_op:  rts

lowercase:                              ; as in the C64: CHR$(14) and CHR$(142)
        lda     #1
        sta     mode
        rts
uppercase:
        stz     mode
        rts

; The 16 colors of the C64 become the 8 text palettes.
color:
        ldx     #15
        sep     #$20
        .a8
        lda     character
:       cmp     f:color_codes,x
        beq     :+
        dex
        bne     :-
:       lda     f:palette_colors,x
        rep     #$20
        .a16
        and     #$0007
        xba
        sta     attribute
        rts

; DEL: moves everything that follows in the text back by one place.
delete:
        lda     row
        ora     column
        beq     no_op
        jsr     left
        jsr     text_end
        sta     tmp2
        jsr     cursor_cell
:       cpx     tmp2
        bcs     blank_cell
        lda     f:MAP + 2,x
        sta     f:MAP,x
        inx
        inx
        bra     :-
blank_cell:
        lda     #' '
        ora     attribute
        sta     f:MAP,x
        rts

; INST: opens a space under the cursor. If the text is full it takes a second row; if it
; already has one, it does nothing.
insert:
        jsr     text_end
        sta     tmp2
        tax
        lda     f:MAP,x
        and     #$00FF
        cmp     #' '
        beq     @place
        lda     row
        asl
        tax
        lda     continued,x
        ora     continued + 2,x
        bne     no_op
        jsr     extend_text
        bra     insert
@place: jsr     cursor_cell
        cpx     tmp2
        beq     @done
        stx     tmp3
        ldx     tmp2
:       lda     f:MAP - 2,x
        sta     f:MAP,x
        dex
        dex
        cpx     tmp3
        bne     :-
        inc     inserts
        bra     blank_cell
@done:  rts

; ---------------------------------------------------------------------------
; PLOT: with C = 1 reads the cursor position, with C = 0 changes it. X is the row, Y the
; column. A position outside the screen is ignored.
k_plot:
        enter
        lda     S_P,s
        lsr
        bcs     @read
        cpx     #ROWS
        bcs     @done
        cpy     #COLUMNS
        bcs     @done
        jsr     remove_cursor
        sta     tmp3
        lda     S_X,s
        sta     row
        lda     S_Y,s
        sta     column
        jsr     compute
        lda     tmp3
        beq     @done
        jsr     cursor_up
@done:  jmp     leave
@read:  lda     row
        sta     S_X,s
        lda     column
        sta     S_Y,s
        jmp     leave

; CURSOR: A = 0 turns the cursor off, any other value turns it on.
k_cursor:
        enter
        and     #$00FF
        bne     :+
        jsr     remove_cursor
        jmp     leave
:       jsr     cursor_up
        jmp     leave

cursor_up:
        lda     cur_on
        bne     :+
        inc
        sta     cur_count               ; it appears at the next interrupt
        sta     cur_on
:       rts

remove_cursor:                          ; returns the previous state in A
        php
        sei
        lda     cur_shown
        beq     :+
        stz     cur_shown
        lda     column
        asl
        tay
        lda     cur_cell
        sta     [pointer],y
:       lda     cur_on
        stz     cur_on
        plp
        rts

blink:                                  ; from the interrupt
        lda     cur_on
        beq     @done
        dec     cur_count
        bne     @done
        lda     #BLINK
        sta     cur_count
        lda     column
        asl
        tay
        lda     cur_shown
        bne     @remove
        inc     cur_shown
        lda     [pointer],y
        sta     cur_cell
        and     #$00FF
        eor     #$0080
        ora     attribute
        sta     [pointer],y
@done:  rts
@remove: stz     cur_shown
        lda     cur_cell
        sta     [pointer],y
        rts

; ---------------------------------------------------------------------------
; CHRIN: the first call lets a line be typed on the screen, until RETURN. This call and the
; following ones return its characters one at a time; the last is 13. The cursor stays on
; the line: it is up to the caller to go to a new line.
k_chrin:
        enter
        lda     in_device
        beq     @keyboard
        lsr
        bne     @screen
        jsr     read_char
        bcc     :+
        jmp     leave_error
:       sta     S_A,s
        jmp     leave_ok
@screen:                                ; from the cursor to the end of the text
        lda     reading
        bne     @nextkey
        jsr     cursor_cell
        stx     read_pos
        inc     reading
        bra     @limit
@keyboard:
        lda     reading
        bne     @nextkey
        lda     row
        sta     start_r
        lda     column
        sta     start_c
        inc     editor
        cli                             ; the keyboard lives on interrupts
@key:   jsr     wait_key
        cmp     #13
        beq     @written
        cmp     #141
        beq     @written
        jsr     print
        bra     @key

; The whole text under the cursor is read. If it is the one where typing started, reading
; starts from there, so a prompt already on the line is left out.
@written:
        stz     editor
        stz     quotes
        stz     inserts
        inc     reading
        lda     row
        jsr     first_row
        sta     tmp3
        lda     start_r
        jsr     first_row
        cmp     tmp3
        bne     @whole
        lda     start_r
        jsr     times_row
        sta     read_pos
        lda     start_c
        asl
        adc     read_pos
        bra     :+
@whole:
        lda     tmp3
        jsr     times_row
:       sta     read_pos
@limit:
        jsr     text_end                ; without the trailing spaces
        tax
:       lda     f:MAP,x
        and     #$00FF
        cmp     #' '
        bne     :+
        cpx     read_pos
        beq     @empty
        dex
        dex
        bra     :-
:       inx
        inx
@empty: stx     read_end

@nextkey:
        ldx     read_pos
        cpx     read_end
        beq     @finished
        jsr     read_back
        inc     read_pos
        inc     read_pos
        bra     :+
@finished:
        stz     reading
        stz     quotes
        lda     #13
:       sta     S_A,s
        jmp     leave_ok

; Code of the character in cell X. Reversed letters inside quotes become control codes
; again.
read_back:
        lda     f:MAP,x
        and     #$00FF
        cmp     #$0080
        bcc     @direct
        and     #$007F
        ldy     quotes
        beq     @direct
        cmp     #64
        bcc     @direct
        cmp     #96
        and     #$001F
        bcc     @done
        ora     #$0080
        rts
@direct:
        cmp     #$22
        bne     :+
        lda     quotes
        eor     #$0001
        sta     quotes
        lda     #$22
        rts
:       cmp     #127
        beq     @pi
        cmp     #32
        bcc     @graphic
        cmp     #97                     ; lowercase: from 193 to 218
        bcc     @done
        cmp     #123
        bcs     @done
        adc     #96
@done:  rts
@pi:    lda     #255
        rts
@graphic:
        phx
        tax
        lda     f:graphics_codes,x
        and     #$00FF
        plx
        rts

; GETIN: takes a character from the keyboard buffer. A = 0 and Z = 1 if it is empty.
k_getin:
        enter
        lda     in_device
        dec
        beq     @tape
        jsr     take
        sta     S_A,s
        jmp     leave_z
@tape:
        jsr     read_char
        bcc     :+
        jmp     leave_error
:       sta     S_A,s
        lda     S_P,s
        and     #$FFFE
        sta     S_P,s
        jmp     leave_z

wait_key:
        jsr     cursor_up
:       lda     n_keys
        bne     :+
        wai
        bra     :-
:       jsr     remove_cursor
take:
        lda     n_keys
        beq     @none
        php
        sei
        ldx     head
        lda     queue,x
        and     #$00FF
        pha
        txa
        inc
        and     #$000F
        sta     head
        dec     n_keys
        pla
        plp
@none:  rts

; STOP: Z = 1 if RUN/STOP is pressed, and in that case it empties the buffer. It reads the
; keyboard directly, so it works even with interrupts disabled.
k_stop:
        enter
        jsr     stop_pressed
        bne     @no
        stz     n_keys
        lda     S_P,s
        ora     #$0002
        bra     :+
@no:    lda     S_P,s
        and     #$FFFD
:       sta     S_P,s
        jmp     leave

stop_pressed:
        php
        sei
        sep     #$20
        .a8
        lda     CIA1_PRA                ; an NMI may interrupt the scan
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
; RDTIM and SETTIM: clock in sixtieths of a second, low 16 bits in A and the rest in X.
; At midnight it restarts from zero.
k_rdtim:
        enter
        php
        sei
        lda     jiffies
        ldx     jiffies + 2
        plp
        sta     S_A,s
        txa
        sta     S_X,s
        jmp     leave

k_settim:
        enter
        sei
        sta     jiffies
        stx     jiffies + 2
        jmp     leave

; ---------------------------------------------------------------------------
; 60 Hz interrupt: clock, cursor and keyboard.
irq_base:
        rep     #$30
        pha
        phx
        phy
        phb
        phd
        kernal_page
        sep     #$20
        .a8
        lda     CIA1_ICR
        lsr
        rep     #$20
        .a16
        bcc     @other
        jsr     advance_clock
        jsr     blink
        jsr     keyboard
        jsr     recorder
        bra     end_interrupt
@other: sep     #$20                    ; video chip: reading cancels the request
        .a8
        lda     PPU_STATUS
        rep     #$20
        .a16
end_interrupt:
        pld
        plb
        ply
        plx
        pla
        rti

advance_clock:                          ; preserves X and Y
        inc     jiffies
        bne     :+
        inc     jiffies + 2
:       lda     jiffies + 2
        cmp     #.hiword(DAY)
        bcc     :+
        lda     jiffies
        cmp     #.loword(DAY)
        bcc     :+
        stz     jiffies
        stz     jiffies + 2
:       rts

; RESTORE: with RUN/STOP it restarts, alone it does nothing.
nmi_base:
        rep     #$30
        pha
        phx
        phy
        phb
        phd
        kernal_page
        sep     #$20
        .a8
        lda     CIA2_ICR
        rep     #$20
        .a16
        jsr     stop_pressed
        bne     end_interrupt
        jmp     restart

; Keyboard scan. Every newly pressed key goes into the buffer, even if others are still
; down; the last one repeats.
keyboard:
        sep     #$20
        .a8
        ldx     #0
        lda     #$FE
:       sta     CIA1_PRA
        pha
        lda     CIA1_PRB
        eor     #$FF
        sta     now,x
        pla
        sec
        rol
        inx
        cpx     #8
        bne     :-

; SHIFT, C= and CTRL select the code table.
        ldy     #0
        lda     now + 1
        and     #$80                    ; left SHIFT
        sta     fresh
        lda     now + 6
        and     #$10                    ; right SHIFT
        ora     fresh
        sta     fresh
        beq     :+
        ldy     #64
:       lda     now + 7
        and     #$20                    ; C=
        beq     @separate
        ldy     #128
        lda     fresh
        beq     @separate
        lda     both_shifts             ; C= and SHIFT together swap the letters
        bne     @ctrl
        inc     both_shifts
        lda     mode
        eor     #1
        sta     mode
        bra     @ctrl
@separate:
        stz     both_shifts
@ctrl:  lda     now + 7
        and     #$04
        beq     :+
        ldy     #192
:       sty     layer
        lda     now + 1
        and     #$7F
        sta     now + 1
        lda     now + 6
        and     #$EF
        sta     now + 6
        lda     now + 7
        sta     stop_key
        and     #$DB
        sta     now + 7

        dec     rep_count
        ldx     #0
@line:  lda     before,x
        eor     #$FF
        and     now,x
        sta     fresh
        lda     now,x
        sta     before,x
        lda     fresh
        beq     @after
        rep     #$20
        .a16
        txa
        asl
        asl
        asl
        tay                             ; position of the first key of the line
        sep     #$20
        .a8
@bit:   lsr     fresh
        bcc     :+
        sty     rep_key
        lda     #REPEAT_DELAY
        sta     rep_count
        phx
        jsr     enqueue
        plx
:       iny
        lda     fresh
        bne     @bit
@after: inx
        cpx     #8
        bne     @line

        rep     #$20
        .a16
        lda     rep_key
        bmi     @done
        lsr
        lsr
        lsr
        tax
        lda     rep_key
        and     #$0007
        tay
        lda     now,x
:       dey
        bmi     :+
        lsr
        bra     :-
:       lsr
        bcs     :+
        lda     #$FFFF                  ; released
        sta     rep_key
        rts
:       lda     rep_count
        and     #$00FF
        bne     @done
        lda     #REPEAT_EVERY
        sta     rep_count
        ldy     rep_key
        sep     #$20
        .a8
        jsr     enqueue
        rep     #$20
        .a16
@done:  rts

enqueue:                                ; key at position Y; 8-bit A
        .a8
        rep     #$20
        .a16
        lda     n_keys
        cmp     #MAX_KEYS
        bcs     @done
        tya
        ora     layer
        tax
        lda     f:key_codes,x
        and     #$00FF
        cmp     #$00FF
        beq     @done
        ldx     mode
        beq     @ready
        cmp     #65
        bcc     @ready
        cmp     #91
        bcc     @swap
        cmp     #193
        bcc     @ready
        cmp     #219
        bcs     @ready
@swap:
        eor     #$0080
@ready:
        pha
        lda     head
        clc
        adc     n_keys
        and     #$000F
        tax
        pla
        sep     #$20
        .a8
        sta     queue,x
        rep     #$20
        .a16
        inc     n_keys
@done:  sep     #$20
        .a8
        rts

; ---------------------------------------------------------------------------
        .include "file.s"

; ---------------------------------------------------------------------------
; Tables. Those in data/ are prepared by tools/build-rom.ts.
controls:                               ; codes 0-31, then 128-159
        .addr   no_op, no_op, no_op, no_op, no_op, color, no_op, no_op
        .addr   no_op, no_op, no_op, no_op, no_op, no_op, lowercase, no_op
        .addr   no_op, go_down, reverse_on, home, delete, no_op, no_op, no_op
        .addr   no_op, no_op, no_op, no_op, color, right, color, color
        .addr   no_op, color, no_op, no_op, no_op, no_op, no_op, no_op
        .addr   no_op, no_op, no_op, no_op, no_op, no_op, uppercase, no_op
        .addr   color, up, reverse_off, clear_screen, insert, color, color, color
        .addr   color, color, color, color, color, left, color, color

; Black, white, red, cyan, purple, green, blue, yellow; then orange, brown, light red,
; dark gray, gray, light green, light blue, light gray.
color_codes:
        .byte   144, 5, 28, 159, 156, 30, 31, 158
        .byte   129, 149, 150, 151, 152, 153, 154, 155
palette_colors:
        .byte   0, 1, 2, 3, 4, 5, 6, 7
        .byte   7, 2, 2, 0, 1, 5, 3, 1

high_glyphs:     .incbin "data/glyphs.bin"      ; codes 160-255
graphics_codes: .incbin "data/graphics.bin"     ; glyphs 0-31
key_codes:   .incbin "data/keys.bin"            ; 4 tables of 64

        .export font
        .segment "FONT"
font:   .incbin "data/font.bin"
