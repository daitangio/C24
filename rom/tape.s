; Tape recorder, in the C64 format. Included by kernal.s.
;
; A pulse is a whole wave, short, medium or long. Two pulses make a bit: short and medium 0,
; medium and short 1. A byte is long and medium, 8 bits from the lowest and one of parity. A
; block is a stretch of short pulses (the leader), the bytes from $89 to $81, the data, their
; XOR, and the pair long and short; a second copy follows, counting from $09 to $01.
;
; When reading, a bit is recognized by comparing its two pulses, so the speed of the tape does
; not matter. The thresholds are used only for the markers and follow the speed, first on the
; initial short pulses and then on every byte. The time between two markers tells how many
; bytes were lost at a damaged point. Wrong bytes are noted down and taken from the second
; copy.
;
; Timer B of CIA 1 measures the pulses. Interrupts are suspended, but the clock keeps going,
; because whoever waits for a pulse also watches timer A.

TAPE_BUFFER      = $0340        ; 192 bytes: header or data block
BUFFER_LENGTH   = 192
ERRORS        = W_BANK * $10000 + W_MAP + ROWS * ROW_BYTES     ; positions of the wrong bytes
MAX_ERRORS    = 48

MOTOR_OFF  = $04                ; CIA 2, port A: bit 2 motor (0 = on), 1 key, 0 write
KEY_DOWN     = $02

; Half waves in CIA cycles, minus 1: 176, 256 and 336 µs
HALF_SHORT   = 179
HALF_MEDIUM   = 261
HALF_LONG   = 343
HEADER_SHORTS = 28000           ; about 10 seconds
DATA_SHORTS    = 5600           ; about 2 seconds
COPY_SHORTS   = 60
END_SHORTS    = 78

T_RELOCATABLE  = 1              ; kinds of block
T_DATA        = 2
T_ABSOLUTE    = 3
T_FILE        = 4
T_END        = 5

; --- Keys and motor ---------------------------------------------------------------
; From the 60 Hz interrupt: with a key pressed the motor runs, so the tape can be rewound.
; After reading or writing it stays stopped until the key goes up.
recorder:
        lda     CIA2_PRA
        and     #KEY_DOWN
        bne     @up
        lda     t_locked
        bne     :+
        sep     #$20
        .a8
        stz     CIA2_PRA
        rep     #$20
        .a16
:       rts
@up:    stz     t_locked
stop_motor:
        sep     #$20
        .a8
        lda     #MOTOR_OFF
        sta     CIA2_PRA
        rep     #$20
        .a16
        rts

; If no key is pressed shows message X and waits. C = 1 with STOP.
wait_tape_key:
        lda     CIA2_PRA
        and     #KEY_DOWN
        beq     @ready
        jsr     message
:       jsr     stop_pressed
        beq     @stop
        lda     CIA2_PRA
        and     #KEY_DOWN
        bne     :-
        ldx     #.loword(m_ok)
        jsr     message
@ready:
        clc
        rts
@stop:  sec
        rts

; Prepares the CIA and starts the motor. If STOP is then pressed, the routine that called
; this one returns at once, with C = 1 and A = 0.
begin_tape:
        sei
        tsc
        inc
        inc
        sta     t_sp
        stz     t_limit
        lda     #1
        sta     t_locked
        sep     #$20
        .a8
        lda     #$7F                    ; line of RUN/STOP
        sta     CIA1_PRA
        stz     CIA1_CRB
        stz     CIA2_PRA                ; motor on, write at 0
        rep     #$20
        .a16
        ldx     #20                     ; a third of a second to get up to speed
:       jsr     wait_icr
        and     #$0001
        beq     :-
        dex
        bne     :-
        rts

end_tape:                               ; preserves A and C
        php
        pha
        jsr     stop_motor
        pla
        plp
        rts

interrupted:                            ; from "pass_time"
        rep     #$30
        ldx     t_sp
        txs
        jsr     stop_motor
        stz     n_keys
        lda     #0
        sec
        rts

; A = flags of CIA 1 since the last read. Meanwhile it keeps the clock.
wait_icr:
        lda     CIA1_ICR
        bit     #$0001
        beq     :+
        jsr     pass_time
:       rts

; A sixtieth of a second: clock, STOP and maximum time. Preserves A.
pass_time:
        pha
        jsr     advance_clock
        lda     CIA1_PRB
        and     #$0080
        beq     interrupted
        lda     t_limit
        beq     :+
        dec     t_limit
        beq     timed_out
:       pla
        rts
timed_out:                              ; returns to whoever called "with_limit"
        ldx     t_sp2
        txs
        sec
        rts

; Like "find_leader", but gives up after 3 seconds, with C = 1.
with_limit:
        tsc
        sta     t_sp2
        lda     #180
        sta     t_limit
        jsr     find_leader
        stz     t_limit
        clc
        rts

; --- Writing -----------------------------------------------------------------------------
; One pulse; X = 0 short, 2 medium, 4 long. The timer loads the new duration by itself at the
; end of the current one: the times stay exact even if the CPU arrives late.
write_pulse:
        lda     f:half_waves,x
        sta     CIA1_TB
        jsr     wait_half
        sep     #$20
        .a8
        lda     #$01
        sta     CIA2_PRA
        rep     #$20
        .a16
        jsr     wait_half
        sep     #$20
        .a8
        stz     CIA2_PRA
        rep     #$20
        .a16
        rts
wait_half:
        jsr     wait_icr
        and     #$0002
        beq     wait_half
        rts
half_waves:
        .word   HALF_SHORT, HALF_MEDIUM, HALF_LONG

write_shorts:                           ; Y short pulses
        ldx     #0
        jsr     write_pulse
        dey
        bne     write_shorts
        rts

write_byte:                             ; low byte of A; preserves Y
        and     #$00FF
        sta     t_byte
        ldx     #4
        jsr     write_pulse
        ldx     #2
        jsr     write_pulse
        lda     #$0100                  ; odd parity: bit 8 is 1 XOR all the others
        ldx     #8
        pha
        lda     t_byte
@parity:
        lsr
        bcc     :+
        pha
        lda     3,s
        eor     #$0100
        sta     3,s
        pla
:       dex
        bne     @parity
        pla
        tsb     t_byte
        lda     #9
        sta     t_count
@bit:   lsr     t_byte
        bcs     @loop
        ldx     #0
        jsr     write_pulse
        ldx     #2
        bra     :+
@loop:  ldx     #2
        jsr     write_pulse
        ldx     #0
:       jsr     write_pulse
        dec     t_count
        bne     @bit
        rts

; Writes t_length bytes from t_where, in two copies, after X short pulses. C = 1 with STOP.
write_block:
        stx     t_checksum
        jsr     begin_tape
        lda     #HALF_SHORT
        sta     CIA1_TB
        sep     #$20
        .a8
        lda     #$11
        sta     CIA1_CRB
        rep     #$20
        .a16
        ldy     t_checksum
        jsr     write_shorts
        lda     #$0089
        jsr     @copy
        ldy     #COPY_SHORTS
        jsr     write_shorts
        lda     #$0009
        jsr     @copy
        ldy     #END_SHORTS
        jsr     write_shorts
        clc
        jmp     end_tape

@copy:  ldy     #9
:       pha
        jsr     write_byte
        pla
        dec
        dey
        bne     :-
        stz     t_checksum
@byte:  lda     [t_where],y
        and     #$00FF
        pha
        eor     t_checksum
        sta     t_checksum
        pla
        jsr     write_byte
        iny
        cpy     t_length
        bne     @byte
        lda     t_checksum
        jsr     write_byte
        ldx     #4
        jsr     write_pulse
        ldx     #0
        jmp     write_pulse

; --- Reading -----------------------------------------------------------------------------
; Waits for the next pulse. A = duration in CIA cycles. t_time accumulates the time since the
; last marker, in units of 4 cycles and up to $FFFF. Preserves X and Y.
read_pulse:
        stz     t_icr
:       jsr     wait_icr
        tsb     t_icr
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
        lda     t_icr                   ; has the timer passed through zero?
        and     #$0002
        beq     :+
        pla
        lda     #$FFFF
        pha
:       lda     1,s
        lsr
        lsr
        clc
        adc     t_time
        bcc     :+
        lda     #$FFFF
:       sta     t_time
        pla
        rts

; Looks for at least 32 short pulses followed by a long one, and derives the thresholds.
find_leader:
        lda     #$FFFF
        sta     CIA1_TB
        sep     #$20
        .a8
        lda     #$11
        sta     CIA1_CRB
        rep     #$20
        .a16
@fresh: jsr     read_pulse
@base:  sta     t_short
        stz     t_count
@loop:  lda     t_short
        lsr
        lsr
        sta     t_threshold1            ; for now it is the tolerance
        jsr     read_pulse
        tax
        sec
        sbc     t_short
        bcs     @greater
        eor     #$FFFF
        inc
        cmp     t_threshold1
        bcs     @different
        lsr                             ; follows the speed, an eighth at a time
        lsr
        lsr
        eor     #$FFFF
        sec
        bra     :+
@greater:
        cmp     t_threshold1
        bcs     @different
        lsr
        lsr
        lsr
        clc
:       adc     t_short
        sta     t_short
        cmp     #250                    ; it cannot be a short pulse
        bcc     @fresh
        cmp     #600
        bcs     @fresh
        inc     t_count
        bra     @loop
@different:
        lda     t_count
        cmp     #32
        txa
        bcc     @base
        jsr     thresholds
        cmp     t_threshold2
        bcc     @base
        lsr     a                       ; a long one lasts less than 3 short ones
        cmp     t_threshold2
        bcs     @fresh
        lda     t_byte_time
        sta     t_time
        rts

; From the duration of a short pulse derives the thresholds between short and medium (19/16)
; and between medium and long (51/32), and the time of a byte (24.5 short ones, in units of 4
; cycles). Preserves A.
thresholds:
        pha
        lda     t_short
        lsr
        sta     t_threshold2            ; 1/2
        lsr
        lsr
        sta     t_threshold1            ; 1/8
        sta     t_byte_time
        lsr
        sta     t_threshold0            ; 1/16
        pha
        lsr
        adc     1,s
        adc     t_threshold2
        adc     t_short
        sta     t_threshold2
        pla
        clc
        adc     t_threshold1
        adc     t_short
        sta     t_threshold1
        lda     t_short
        asl
        adc     t_short
        asl
        adc     t_byte_time
        sta     t_byte_time
        pla
        rts

; Reads a copy, after "find_leader". t_state is 1 during the countdown, 2 in the data, 0 if
; what is being read is not the start of a copy. t_pos is the number of the countdown or the
; position of the byte that follows the last marker. t_copy is 0 for the first copy, $80 for
; the second.
read_copy:
        lda     #1
        sta     t_state
        lda     #10
        sta     t_pos
        lda     #$FFFF                  ; still unknown
        sta     t_copy
        bra     :+
@longpulse: lsr                             ; more than 2.4 short ones: a gap, not a long pulse
        cmp     t_threshold1
        jcs     @search
:       jsr     read_pulse
        cmp     t_threshold2
        bcs     @longpulse
        cmp     t_threshold1
        jcc     @end
; Marker: how many bytes after the previous one?
        lda     t_byte_time
        lsr
        clc
        adc     t_time
        bcc     :+
        lda     #$FFFF
:       stz     t_time
        sec
        sbc     t_byte_time
        bcc     @read                   ; too early: it is still the same one
@forward:
        jsr     advance_pos
        ldx     t_state
        beq     @nothing
        sec
        sbc     t_byte_time
        bcc     @read
        pha
        jsr     note_error              ; completely lost
        pla
        bra     @forward

@read:  stz     t_byte
        stz     t_count                 ; doubtful bits
        ldx     #9
        ldy     #0                      ; bits at 1
@bit:   jsr     read_pulse
        cmp     t_threshold2
        bcs     @cut
        pha
        jsr     read_pulse
        cmp     t_threshold2
        bcs     @cutshort
        sec
        sbc     1,s
        bcs     @zero
        eor     #$FFFF                  ; the first is longer: 1
        inc
        cmp     t_threshold0
        bcs     :+
        inc     t_count
:       iny
        sec
        bra     :++
@zero:  cmp     t_threshold0
        bcs     :+
        inc     t_count
:       clc
:       pla
        ror     t_byte
        dex
        bne     @bit
        lda     t_count
        bne     @wrong
        tya
        lsr
        bcc     @wrong                  ; parity
        lda     t_time                  ; 18 pulses: the speed at this point
        lsr
        lsr
        lsr
        sta     t_threshold1
        lsr
        adc     t_threshold1
        sta     t_threshold1
        lda     t_short
        asl
        adc     t_short
        adc     t_threshold1
        lsr
        lsr
        sta     t_short
        jsr     thresholds
        lda     t_byte                  ; bits 7 to 14
        asl
        xba
        and     #$00FF
        jsr     put_byte
        lda     t_state
        bne     @search
@nothing:
        rts
@cutshort:
        plx
@cut:
        pha
        jsr     note_error
        pla
        jmp     @longpulse
@wrong:
        jsr     note_error
@search: stz     t_count
@short: jsr     read_pulse
        cmp     t_threshold2
        jcs     @longpulse
        cmp     t_threshold1
        bcs     @search
        inc     t_count                 ; 16 short ones in a row: the other copy is already starting
        lda     t_count
        cmp     #16
        bne     @short

@end:   lda     t_pass                   ; are there bytes missing?
        bne     @finished
        lda     t_state
        lsr
        beq     @countdown
:       lda     t_pos
        cmp     t_length
        bcs     @finished
        lda     t_errors
        cmp     #MAX_ERRORS + 1
        bcs     @finished
        inc     t_pos
        jsr     note_error
        bra     :-
@countdown: stz     t_state             ; interrupted during the countdown
@finished:
        rts

advance_pos:                            ; preserves A
        ldx     t_state
        dex
        beq     :+
        inc     t_pos
        rts
:       dec     t_pos                   ; after the 1 comes the data, from position 0
        bne     :++
        ldx     t_copy
        bpl     :+
        dec     t_state                 ; nothing of the countdown was understood
        rts
:       inc     t_state
:       rts

; Notes down byte t_pos as wrong, if this is the first copy.
note_error:
        phx
        lda     t_state
        cmp     #2
        bne     @no
        lda     t_pass
        bne     @no
        lda     t_pos
        cmp     t_length
        beq     :+
        bcs     @no
:       lda     t_errors
        cmp     #MAX_ERRORS
        bcs     :+
        asl
        tax
        lda     t_pos
        sta     f:ERRORS,x
:       inc     t_errors
@no:    plx
        rts

; A right byte, in A.
put_byte:
        ldy     t_pos
        ldx     t_state
        dex
        bne     @data
        pha                             ; $89-$81 or $09-$01: the countdown must match
        and     #$007F
        cmp     t_pos
        beq     :+
        stz     t_state
:       pla
        and     #$0080
        eor     #$0080
        sta     t_copy
        rts
@data:  ldx     t_pass
        bne     :+
        pha
        eor     t_xor
        sta     t_xor
        pla
        bra     @write
:
; Second copy: needed only for the noted bytes. If it is the first copy of another block
; there is nothing to take.
        ldx     t_copy
        beq     @exit
@compare:
        ldx     t_next
        cpx     t_errors
        beq     @exit
        pha
        txa
        asl
        tax
        lda     f:ERRORS,x
        cmp     t_pos
        beq     @correct
        pla
        bcs     @exit                 ; the next wrong one is further on
        inc     t_next                  ; lost here too
        inc     t_left
        bra     @compare
@correct:
        pla
        inc     t_next
@write:
        cpy     t_length
        beq     @sum
        bcs     @too_many
        sep     #$20
        .a8
        ldx     t_verify
        bne     :+
        sta     [t_where],y
:       cmp     [t_where],y
        rep     #$20
        .a16
        beq     @exit
        inc     t_different
@exit:  rts
@sum:   sta     t_checksum
        rts
@too_many:
        inc     t_excess
        rts

; Reads a block of t_length bytes into t_where, or compares it if t_verify is not 0. With X = 1
; the second copy is read only if needed. Puts the errors in "status". C = 1 with STOP.
read_block:
        stx     t_hurry
        jsr     begin_tape
@before: jsr     clear_counts
        jsr     find_leader
        jsr     read_copy
        lda     t_state
        beq     @before                 ; it was something else
        lda     t_copy
        bne     @check                  ; the first copy is gone: this one is left
        lda     t_errors
        cmp     #MAX_ERRORS + 1
        bcs     @again
        lda     t_errors
        bne     :+
        lda     t_xor                   ; including the check byte it must give 0
        bne     @again                  ; there is an error, but no one knows where
        lda     t_hurry
        bne     @check
:       inc     t_pass
        jsr     with_limit
        bcs     @left
        jsr     read_copy
@left:
        lda     t_errors                ; those the second copy did not correct
        sec
        sbc     t_next
        clc
        adc     t_left
        sta     t_errors
        bra     @check
@again: jsr     clear_counts            ; first copy unreadable: only the second counts
        jsr     find_leader
        jsr     read_copy
        lda     t_state
        beq     @again
        lda     t_copy
        bne     @check
        inc     t_errors
@check:
        lda     t_excess
        beq     :+
        lda     #ST_LONG
        tsb     status
:       lda     t_errors
        ora     t_different
        beq     :+
        lda     #ST_READ
        tsb     status
:       lda     t_verify
        bne     :+
        jsr     check_sum
        beq     :+
        lda     #ST_CHECKSUM
        tsb     status
:       clc
        jmp     end_tape

clear_counts:
        ldx     #t_counts_end - t_counts - 2
:       stz     t_counts,x
        dex
        dex
        bpl     :-
        rts

check_sum:                              ; Z = 1 if the XOR of the data is the one on the tape
        ldy     #0
        lda     t_checksum
:       eor     [t_where],y
        iny
        cpy     t_length
        bne     :-
        and     #$00FF
        rts

; --- Headers ------------------------------------------------------------------------------
into_buffer:                            ; the next block uses the buffer
        lda     #TAPE_BUFFER
        sta     t_where
        stz     t_where + 2
        lda     #BUFFER_LENGTH
        sta     t_length
        stz     t_verify
        rts

; Looks for the header of file "name": a program if X = 0, a data file if X = 1. C = 1 and
; A = error if it is not there or STOP is pressed.
find_header:
        stx     t_search
        ldx     #.loword(m_play)
        jsr     wait_tape_key
        jcs     @stop
        ldx     #.loword(m_searching)
        jsr     notice
        lda     name_len
        beq     @another
        ldx     #.loword(m_for)
        jsr     notice
        jsr     notice_name
@another: jsr     into_buffer
        stz     status
        ldx     #0
        jsr     read_block
        bcs     @error
        lda     status
        stz     status
        cmp     #0
        bne     @another                ; damaged header, or piece of a program
        lda     TAPE_BUFFER
        and     #$00FF
        cmp     #T_END
        beq     @end
        cmp     #T_RELOCATABLE
        beq     @program
        cmp     #T_ABSOLUTE
        beq     @program
        cmp     #T_FILE
        bne     @another
        lda     #1
        bra     :+
@program:
        lda     #0
:       pha
        ldx     #.loword(m_found)
        jsr     notice
        lda     messages
        beq     :++
        ldx     #0
:       lda     TAPE_BUFFER + 5,x
        jsl     K_CHROUT
        inx
        cpx     #16
        bne     :-
:       pla
        cmp     t_search
        bne     @another
        ldy     #0                      ; compares the name, for as long as it is
        sep     #$20
        .a8
:       cpy     name_len
        beq     @found
        lda     [name],y
        cmp     TAPE_BUFFER + 5,y
        bne     :+
        iny
        cpy     #16
        bne     :-
@found:
        rep     #$21                    ; also C = 0
        .a16
        rts
:       rep     #$20
        .a16
        bra     @another
@stop:  lda     #0
@error:
        rts
@end:   lda     #E_NOT_FOUND
        sec
        rts

; Writes a header of kind A with addresses X and Y and the name of the file.
write_header:
        jsr     fill_header
        ldx     #HEADER_SHORTS
        jmp     write_block
fill_header:
        pha
        phx
        ldx     #BUFFER_LENGTH - 2
        lda     #$2020
:       sta     TAPE_BUFFER,x
        dex
        dex
        bpl     :-
        pla
        sta     TAPE_BUFFER + 1
        sty     TAPE_BUFFER + 3
        pla
        sep     #$20
        .a8
        sta     TAPE_BUFFER
        ldy     #0
:       cpy     name_len
        beq     :+
        lda     [name],y
        sta     TAPE_BUFFER + 5,y
        iny
        cpy     #BUFFER_LENGTH - 5
        bne     :-
:       rep     #$20
        .a16
        jmp     into_buffer

; --- Programs -------------------------------------------------------------------------------
; LOAD: A = 0 reads, 1 compares. A relocatable program goes to address X of bank Y; the
; others, or all of them if the secondary address is 1, to the one written in the header. The
; bank is Y if it matches X, otherwise 0. Returns the end in X and the bank in Y.
k_load:
        enter
        and     #$00FF
        pha
        stz     status
        jsr     tape_only
        plx
        jcs     @error
        phx
        ldx     #0
        jsr     find_header
        plx
        bcs     @error
        stx     t_verify
        lda     TAPE_BUFFER + 3
        sec
        sbc     TAPE_BUFFER + 1
        beq     @none
        sta     t_length
        lda     S_X,s
        sta     t_where
        lda     S_Y,s
        sta     t_where + 2
        lda     TAPE_BUFFER
        and     #$00FF
        cmp     #T_RELOCATABLE
        bne     @absolute
        lda     lfs_sec
        lsr
        bcc     @place
@absolute:
        lda     TAPE_BUFFER + 1
        cmp     t_where
        beq     @place
        sta     t_where
        stz     t_where + 2
; In bank 0 it can write only where Kernal and BASIC do not work.
        cmp     #$0400
        bcc     @memory
        clc
        adc     t_length
        bcs     @memory
        cmp     #$1201
        bcc     @place
        cmp     #$D001
        bcs     @memory
        lda     t_where
        cmp     #$2000
        bcc     @memory
@place: lda     t_where
        clc
        adc     t_length
        bcs     @memory
        sta     S_X,s
        lda     t_where + 2
        sta     S_Y,s
        ldx     #.loword(m_loading)
        lda     t_verify
        beq     :+
        ldx     #.loword(m_verifying)
:       jsr     notice
        ldx     #1
        jsr     read_block
        bcs     @error
        jmp     leave_ok
@none:  lda     #ST_SHORT
        sta     status
        jmp     leave_ok
@memory:
        lda     #E_MEMORY
@error:
        jmp     leave_error

; SAVE: writes from A up to X excluded, in bank Y.
k_save:
        enter
        stz     status
        jsr     tape_only
        bcs     @error
        lda     S_A,s
        cmp     S_X,s
        lda     #E_QUANTITY             ; nothing to record
        bcs     @error
        ldx     #.loword(m_record)
        jsr     wait_tape_key
        lda     #0
        bcs     @error
        ldx     #.loword(m_saving)
        jsr     notice
        jsr     notice_name
        lda     S_X,s
        tay
        lda     S_A,s
        tax
        lda     lfs_sec
        and     #1
        asl
        inc                             ; kind 1, or 3 if the address matters
        jsr     write_header
        bcs     @error
        lda     S_A,s
        sta     t_where
        lda     S_X,s
        sec
        sbc     t_where
        sta     t_length
        lda     S_Y,s
        sta     t_where + 2
        ldx     #DATA_SHORTS
        jsr     write_block
        bcs     @error
        jsr     maybe_end
        bcs     @error
        jmp     leave_ok
@error:
        jmp     leave_error

; With secondary address 2 or 3 marks the end of the tape.
maybe_end:
        lda     lfs_sec
        and     #2
        bne     :+
        clc
        rts
:       lda     #T_END
        ldx     #0
        txy
        jsr     fill_header
        ldx     #DATA_SHORTS
        jmp     write_block

tape_only:                              ; C = 1 and A = error if the device is not the tape
        ldx     lfs_device
        cpx     #1
        clc
        beq     @done
        lda     #E_DEVICE               ; keyboard and screen have no programs
        txy
        beq     :+
        cpx     #3
        beq     :+
        lda     #E_NOT_PRESENT
:       sec
@done:  rts

; --- Data files --------------------------------------------------------------------------------
; Blocks of 191 characters. A zero marks the end.
open_tape:                              ; C = 1 and A = error
        lda     lfs_sec
        bne     @writes
        ldx     #1
        jsr     find_header
        bcs     @done
        lda     #BUFFER_LENGTH
        sta     tf_pos
@done:  rts
@writes:
        ldx     #.loword(m_record)
        jsr     wait_tape_key
        lda     #0
        bcs     @done
        ldx     #0
        txy
        lda     #T_FILE
        jsr     write_header
        bcs     @done
new_block:
        lda     #1
        sta     tf_pos
        sep     #$20
        .a8
        lda     #T_DATA
        sta     TAPE_BUFFER
        rep     #$20
        .a16
        clc
        rts

write_char:                             ; A to the file; C = 1 and A = 0 with STOP
        ldx     tf_pos
        sep     #$20
        .a8
        sta     TAPE_BUFFER,x
        rep     #$20
        .a16
        inx
        stx     tf_pos
        cpx     #BUFFER_LENGTH
        bcs     flush_block
        rts
flush_block:
        jsr     into_buffer
        ldx     #DATA_SHORTS
        jsr     write_block
        bcc     new_block
        rts

close_tape:                             ; the file has secondary address A
        sta     lfs_sec
        cmp     #0
        beq     @done
        lda     #0
        jsr     write_char
        bcs     @error
        ldx     tf_pos
        cpx     #1
        beq     :+
        jsr     flush_block
        bcs     @error
:       stz     name_len
        jmp     maybe_end
@done:  clc
@error:
        rts

read_char:                              ; A from the file; C = 1 and A = 0 with STOP
        lda     status
        and     #ST_END
        beq     :+
        lda     #13
        clc
        rts
:       jsr     @ready
        bcs     @stop
        ldx     tf_pos
        lda     TAPE_BUFFER,x
        and     #$00FF
        pha
        inc     tf_pos
        jsr     @ready                  ; is the final zero next?
        plx
        bcs     @stop
        phx
        ldx     tf_pos
        lda     TAPE_BUFFER,x
        and     #$00FF
        bne     :+
        lda     #ST_END
        tsb     status
:       pla
        clc
@stop:  rts
@ready:                                 ; if the buffer is finished reads the next block
        lda     tf_pos
        cmp     #BUFFER_LENGTH
        bcc     @ok
        jsr     into_buffer
        ldx     #0
        jsr     read_block
        bcs     @stop
        lda     #1
        sta     tf_pos
        lda     TAPE_BUFFER
        and     #$00FF
        cmp     #T_DATA
        beq     @ok
        stz     TAPE_BUFFER + 1         ; it is not a data block: the file ends here
        lda     #ST_END
        tsb     status
@ok:    clc
        rts

; --- Messages ---------------------------------------------------------------------------------
; "notice" writes only if SETMSG asks for it, "message" always. Always on the screen.
notice: lda     messages
        beq     :+
message:                                ; text X of bank $80
        lda     out_device
        pha
        stz     out_device
        txa
        ldx     #^m_ok
        jsl     K_STROUT
        pla
        sta     out_device
:       rts
notice_name:
        lda     messages
        beq     @done
        ldy     #0
:       cpy     name_len
        beq     @done
        lda     [name],y
        jsl     K_CHROUT
        iny
        bra     :-
@done:  rts

m_play: .byte   13, "PRESS PLAY ON TAPE", 0
m_record:       .byte   13, "PRESS RECORD & PLAY ON TAPE", 0
m_ok:   .byte   13, "OK", 0
m_searching:        .byte   13, "SEARCHING", 0
m_for:  .byte   " FOR ", 0
m_found:      .byte   13, "FOUND ", 0
m_loading:        .byte   13, "LOADING", 0
m_verifying:    .byte   13, "VERIFYING", 0
m_saving:       .byte   13, "SAVING ", 0
