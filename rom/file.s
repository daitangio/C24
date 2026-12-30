; Files and channels: each file corresponds to a device. Included by kernal.s.
;
; The devices are 0 keyboard, 1 tape and 3 screen. In case of error the entries return with
; C = 1 and the error number in A, the same as in the BASIC messages; 0 means that STOP was
; pressed.

f_secondary         = $0330     ; MAX_FILES bytes, after the vectors

E_TOO_MANY      = 1
E_OPEN      = 2
E_NOT_OPEN  = 3
E_NOT_FOUND = 4
E_NOT_PRESENT     = 5
E_NOT_INPUT = 6
E_NOT_OUTPUT  = 7
E_DEVICE = 9
E_QUANTITY    = 14
E_MEMORY     = 16

ST_SHORT      = 4               ; bits of READST
ST_LONG      = 8
ST_READ    = 16
ST_CHECKSUM      = 32
ST_END       = 64

        .a16
        .i16
leave_ok:
        lda     S_P,s
        and     #$FFFE
        sta     S_P,s
        jmp     leave
leave_error:
        sta     S_A,s
        lda     S_P,s
        ora     #$0001
        sta     S_P,s
        jmp     leave

; SETLFS: file A, device X, secondary address Y.
k_setlfs:
        enter
        and     #$00FF
        sta     lfs_file
        txa
        and     #$00FF
        sta     lfs_device
        tya
        and     #$00FF
        sta     lfs_sec
        jmp     leave

; SETNAM: name of A characters at address X of bank Y.
k_setnam:
        enter
        and     #$00FF
        sta     name_len
        stx     name
        sty     name + 2
        jmp     leave

; SETMSG: A = 0 removes the messages, except those that ask to press a key.
k_setmsg:
        enter
        and     #$00FF
        sta     messages
        jmp     leave

; READST: status of the last read or write.
k_readst:
        enter
        lda     status
        sta     S_A,s
        jmp     leave

; Looks for file A. C = 1 if it is open, and X is its slot.
find_file:
        and     #$00FF
        sta     tmp
        ldx     n_files
@loop:  dex
        bmi     @no
        lda     f_numbers,x
        and     #$00FF
        cmp     tmp
        bne     @loop
        sec
        rts
@no:    clc
        rts

; OPEN: opens the file of SETLFS and SETNAM.
k_open:
        enter
        lda     lfs_file
        bne     :+
        lda     #E_NOT_INPUT            ; file 0 does not exist
        bra     @error
:       jsr     find_file
        lda     #E_OPEN
        bcs     @error
        ldx     n_files
        cpx     #MAX_FILES
        lda     #E_TOO_MANY
        bcs     @error
        stz     status
        lda     lfs_device
        beq     @mark
        cmp     #3
        beq     @mark
        cmp     #1
        beq     @tape
        lda     #E_NOT_PRESENT
@error:
        jmp     leave_error
@tape:
        jsr     open_tape
        bcs     @error
@mark:  ldx     n_files
        sep     #$20
        .a8
        lda     lfs_file
        sta     f_numbers,x
        lda     lfs_device
        sta     f_devices,x
        lda     lfs_sec
        sta     a:f_secondary,x
        rep     #$20
        .a16
        inc     n_files
        jmp     leave_ok

; CLOSE: closes file A. It is not an error if it is not open.
k_close:
        enter
        jsr     find_file
        bcc     @done
        lda     f_devices,x
        and     #$00FF
        pha
        lda     a:f_secondary,x
        and     #$00FF
        pha
        dec     n_files
        sep     #$20
        .a8
:       cpx     n_files                 ; the others shift by one slot
        beq     :+
        lda     f_numbers + 1,x
        sta     f_numbers,x
        lda     f_devices + 1,x
        sta     f_devices,x
        lda     a:f_secondary + 1,x
        sta     a:f_secondary,x
        inx
        bra     :-
:       rep     #$20
        .a16
        ply
        pla
        cmp     #1
        bne     @done
        tya
        jsr     close_tape
        bcs     @error
@done:  jmp     leave_ok
@error:
        jmp     leave_error

; CHKIN and CHKOUT: CHRIN and GETIN read from file X, CHROUT writes to file X.
k_chkin:
        enter
        jsr     channel
        bcs     @error
        cpx     #1
        bne     :+
        cpy     #0
        beq     :+
        lda     #E_NOT_INPUT
        bra     @error
:       stx     in_device
        jmp     leave_ok
@error:
        jmp     leave_error
k_chkout:
        enter
        jsr     channel
        bcs     @error
        lda     #E_NOT_OUTPUT
        cpx     #0
        beq     @error
        cpx     #1
        bne     :+
        cpy     #0
        beq     @error
:       stx     out_device
        jmp     leave_ok
@error:
        jmp     leave_error

channel:                                ; X = device and Y = secondary address of file X
        txa
        jsr     find_file
        bcc     @no
        lda     a:f_secondary,x
        and     #$00FF
        tay
        lda     f_devices,x
        and     #$00FF
        tax
        clc
        rts
@no:    lda     #E_NOT_OPEN
        sec
        rts

; CLRCHN: back to keyboard and screen. CLALL: also all files closed, without finishing them.
k_clall:
        enter
        stz     n_files
        bra     :+
k_clrchn:
        enter
:       stz     in_device
        stz     out_device
        jmp     leave

        .include "tape.s"
