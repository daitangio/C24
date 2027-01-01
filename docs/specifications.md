# Reduced PPU: knowledge base

Version 0.20, English translation of the working document (in Italian) exported on December 29, 2026.

## In brief

The Reduced PPU is an imaginary graphics chip inspired by the S-PPU of the Super Nintendo, with a single mode: 80×25 text plus 128 sprites. It is part of the C24, a computer derived from a Commodore later than the C64, with a WDC 65C816 CPU, 1 MB of RAM and 64 KB of ROM, expandable to 8 MB. It is an outline design, version 0.20: the numbers add up on paper, and video chip, CPU, Kernal, BASIC, tape and sound run in an emulator. The joysticks are still missing.

The components must be from the period: the earliest possible date is 1988. The next step is the rest of the machine: joysticks and paddles.

## Current specification (v0.20)

The chip shows 80×25 characters on 640×200 pixels, with 128 overlapping sprites that use the same pixels as the text.

| Item            | Value                                                                                                            |
| --------------- | ---------------------------------------------------------------------------------------------------------------- |
| CPU             | WDC 65C816 at 2.86 MHz                                                                                           |
| RAM and ROM     | 1 MB of RAM, 64 KB of 200 ns ROM in an 8 MB space                                                                |
| Software in ROM | Kernal and BASIC 2.5, compatible with the V2 of the C64                                                          |
| Cartridge       | ROM from 64 KB to 4 MB, started by the Kernal                                                                    |
| Tape            | Port identical to that of the C64                                                                                |
| Video outputs   | Analog RGB on DB9, monochrome composite                                                                          |
| Audio           | 2 SID 8580 in stereo, 6 voices                                                                                   |
| Controls        | Keyboard with the C64 matrix, 2 joystick ports                                                                   |
| Text            | 80×25 cells of 8×8 pixels, programmable characters                                                               |
| Clock           | 28.636 MHz crystal, pixels at 14.318 MHz (910 cycles per line), CPU at 2.86 MHz. In PAL the CPU runs at 2.84 MHz |
| Frame           | 200 visible lines. NTSC: 262 lines at 60 Hz. PAL: 312 lines at 50 Hz                                             |
| Sprites         | 128, at most 32 per line, of which 30 of 32×32                                                                   |
| Sprite sizes    | 8×8 or 32×32, chosen sprite by sprite                                                                            |
| Colors          | 8 palettes for text and 8 for sprites, of 8 colors with 15 bits                                                  |
| Transparency    | Color 0 of the sprites, so 7 are visible                                                                         |
| Memory          | 64 KB window in the RAM shared with the CPU, in a 24-bit space                                                   |
| Data bus        | 32 bits for the chip, 8 bits for the CPU                                                                         |
| Internal memory | Sprite table 768 bytes, palettes 240 bytes, line buffers 960 bytes, map buffer 320 bytes                         |
| Collision       | A single flag, between sprite and sprite                                                                         |

### Block diagram

*Diagram: CPU and chip use the RAM in turns, with 182 accesses each per line (block diagram of the video chip · version 0.20)*

Chip\
65C816 CPU · writes graphics and registers\
Shared 1 MB RAM: 64 KB window · map, characters, sprite table, images\
Registers · 12, from \$00 to \$0B\
Memory access: 182 reads of 32 bits per line · bank (8 bits) + offset (16 bits) = 24-bit address\
Text · 80 cells per line, buffer of 2 map rows · character, palette, flips, priority\
Sprites · internal table: 128 sprites of 6 bytes · loads up to 32 per line, 30 if 32×32\
Priority · chooses text or sprite for each pixel · according to the bit of the cell\
Two line buffers · 640 × 6 bits each, used in turns · collision is detected here\
Palettes · 16 of 8 colors, 15 bits per color\
Video output · 640×200, RGB, 60 Hz NTSC or 50 Hz PAL

CPU and chip have 182 accesses each per line. Text and sprites come together only in the priority block, before the palette.

## Memory and data formats

### Memory map (proposal)

The 2 highest bits of the address are enough to tell internal ROM, cartridge and the rest apart. The RAM takes the first 16 banks.

| Addresses           | Contents                                 | Size |
| ------------------- | ---------------------------------------- | ---- |
| `$00:0000-$0F:FFFF` | Shared RAM                               | 1 MB |
| `$10:0000-$3F:FFFF` | Free                                     | 3 MB |
| `$40:0000-$7F:FFFF` | Cartridge ROM                            | 4 MB |
| `$80:0000-$FF:FFFF` | Space for the internal ROM, 64 KB fitted | 8 MB |

In bank `$00` the CPU sees the I/O at `$D000-$DFFF` and 8 KB of ROM at `$E000-$FFFF`, because the 65C816 reads the interrupt vectors from there. The rest of the bank is still RAM, needed for stack and direct page.

The chip reads only the RAM, so the window can be in any of the 16 banks from `$00` to `$0F`. The bank register is still 8 bits, so the RAM can be expanded without changing the chip.

### RAM usage (proposal)

| Banks     | Use                                                                 | Size   |
| --------- | ------------------------------------------------------------------- | ------ |
| `$00`     | System: direct page, stack, Kernal variables                        | 64 KB  |
| `$01`     | Default video window                                                | 64 KB  |
| `$02`     | BASIC program                                                       | 64 KB  |
| `$03`     | BASIC variables and strings                                         | 64 KB  |
| `$04-$0E` | Data, machine language and other video windows                      | 704 KB |
| `$0F`     | BASIC work area, only during string garbage collection and RENUMBER | 64 KB  |

### Addressing

The chip sees a 64 KB window, relocatable in steps of 64 KB in a 16 MB space. The 24-bit address is made of the bank (8 bits, register `$03`) followed by the offset (16 bits). A new bank takes effect from the next VBlank, so all the graphics can be replaced at once.

### Contents of the window

| Area          | Calculation                   | Bytes            |
| ------------- | ----------------------------- | ---------------- |
| Text map      | 80 × 25 × 2                   | 4,000            |
| Characters    | 256 × 32                      | 8,192            |
| Sprite table  | 128 × 6                       | 768              |
| Sprite images | 136 of 32×32 (384 bytes each) | 52,576 available |

The position of map, characters and sprite table is chosen with the offset registers, in multiples of 4.

### Pixels

Each pixel uses 3 bits, so 8 pixels take 3 bytes. In characters and 8×8 sprites each row is aligned to 4 bytes, so it is read in a single access: the image takes 32 bytes and the fourth byte of each row stays free. A 32×32 one takes 384, in consecutive rows of 12 bytes, that is, 3 accesses per row.

### Text cell (16 bits)

| Field                 | Bits |
| --------------------- | ---- |
| Character             | 8    |
| Palette               | 3    |
| Horizontal flip       | 1    |
| Vertical flip         | 1    |
| Priority over sprites | 1    |
| Free                  | 2    |

### Sprite (6 bytes)

| Word | Contents                                                                   |
| ---- | -------------------------------------------------------------------------- |
| 0    | X (10 bits), size (1), horizontal flip (1), vertical flip (1), palette (3) |
| 1    | Y (8 bits), free (8)                                                       |
| 2    | Offset of the image (16 bits), a multiple of 4                             |

## Line timing and memory accesses

CPU and chip take turns on the RAM every half cycle, so neither waits for the other. With the CPU at 2.86 MHz, each line offers 182 accesses to the CPU and 182 to the chip, of about 175 ns each. It is the speed of the [Apple IIGS](https://en.wikipedia.org/wiki/Apple_IIGS) of 1986, which uses the same CPU.

1. **PHI2 low:** the chip reads 32 bits from the RAM. Meanwhile the CPU drives the bank number on the data bus, which must be isolated with a latch and a transceiver.
2. **PHI2 high:** the CPU reads or writes 8 bits, that is, one of the 4 bytes of the word.

In the worst case, a line with 30 sprites of 32×32 and 2 of 8×8, the chip uses all of its 182 accesses. The CPU never stops.

| Use           | Calculation                     | Accesses |
| ------------- | ------------------------------- | -------- |
| Text map      | 40 accesses spread over 8 lines | 5        |
| Characters    | 80 × 1                          | 80       |
| 32×32 sprites | 30 × 3                          | 90       |
| 8×8 sprites   | 2 × 1                           | 2        |
| DRAM refresh  | 5 rows                          | 5        |
| Total         | 910 cycles / 5                  | 182      |

The chip reads the next text row ahead, 5 accesses per line, and keeps it in a two-row buffer (320 bytes). This leaves 92 accesses per line for sprites: 3 for each 32×32 sprite and 1 for each 8×8 sprite.

The RAM must complete an access every 174.6 ns. The 85 ns DRAM needs 165, so the margin is 9.6 ns.

In the 62 lines of VBlank the chip has 11,284 accesses. It uses 192, a little more than one line, to copy the sprite table into itself, 310 for refresh, 40 for the first text row and up to 92, on the last line, for the sprites of the first visible line. At least 10,650 are left.

HBlank offers 54 accesses, while sprites ask for up to 92. That is why they are also loaded in the 48 free turns of the visible part, into a second buffer: one is filled while the other goes to the screen.

### Clock generation

The highest frequency to generate is 28.636 MHz, that is, 10 times the CPU and 2 times the pixels. A crystal with a few dividers is enough, without multipliers: it is the same frequency as the [main clock of the NTSC Amiga](https://discmaster.textfiles.com/view/18/Amiga%20Developer%20CD%20v2.1.iso/Reference/Amiga_Mail_Vol2/Archives/Plain/jf90.lha/GenlokXII-26.ascii).

| Signal      | Frequency  | Multiple of the CPU | How it is obtained |
| ----------- | ---------- | ------------------- | ------------------ |
| Crystal     | 28.636 MHz | 10                  | Oscillator         |
| Pixel       | 14.318 MHz | 5                   | Crystal / 2        |
| CPU         | 2.864 MHz  | 1                   | Crystal / 10       |
| SID and CIA | 1.023 MHz  | 1 / 2.8             | Crystal / 28       |

For the DRAM signals the chip uses both edges of the crystal, in steps of 17.5 ns. In each turn of 10 steps RAS stays low for 5 (87.3 ns, minimum 85) and high for 5 (87.3 ns, minimum 70). The tightest margin is 2.3 ns, so the clock must have a duty cycle very close to 50%.

## Registers

12 registers of 8 bits are enough, because the CPU writes map, characters and sprites directly to memory. The proposed base is `$00:D000`, where the C64 has its video chip; the table gives the distance from the base.

| Register  | Function                                                                                            |
| --------- | --------------------------------------------------------------------------------------------------- |
| `$00`     | Control: video, sprites, interrupts, ninth bit of the interrupt line                                |
| `$01`     | Status: VBlank, too many sprites on the line, collision, PAL or NTSC, ninth bit of the current line |
| `$02`     | Current line / interrupt line, 8 low bits                                                           |
| `$03`     | Bank: 8 high bits of the address                                                                    |
| `$04-$05` | Offset of the text map                                                                              |
| `$06-$07` | Offset of the characters                                                                            |
| `$08-$09` | Offset of the sprite table                                                                          |
| `$0A-$0B` | Palette address and data                                                                            |

### Details used by the emulator (proposal)

| Bit | Control `$00`                   | Status `$01`                  |
| --- | ------------------------------- | ----------------------------- |
| 0   | Video on                        | VBlank                        |
| 1   | Sprites on                      | Too many sprites on the line  |
| 2   | VBlank interrupt                | Collision                     |
| 3   | Line interrupt                  | PAL                           |
| 4   | Ninth bit of the interrupt line | Ninth bit of the current line |

- **Status:** reading clears the flags for too many sprites and collision and the interrupt requests.
- **Palette:** `$0A` is the address in bytes, from 0 to 255, and advances by itself on every write to `$0B`. A color takes 2 bytes, with red in the 5 low bits, then green and blue.
- **Frame preparation:** the last 4 lines of VBlank copy the sprite table (2 lines), read the first text row and load the sprites of the first line. A program can therefore update the table for almost the whole VBlank.
- **Beyond the limit:** the chip skips the sprites that do not fit and keeps looking for smaller ones. Those horizontally outside the screen do not count.
- **Power-on:** a sprite table full of zeros shows 128 sprites in the top left corner, so the Kernal must hide them before turning the video on.

Other details concern the CPU and the memory map:

- **Interrupts:** they arrive at the start of the line, which begins with HBlank. The CPU has 54 cycles to change the registers before the line becomes visible.
- **Internal ROM:** the 64 KB chip repeats in all banks `$80-$FF`, because the decoder looks at a single bit.
- **RAM under the ROM:** at `$00:E000-$FFFF` CPU writes reach the RAM, as in the C64, but reads give the ROM. The video chip sees the RAM.
- **Empty banks:** they read as the bank number, which the CPU has just put on the data bus. Without a cartridge, therefore, the `CART` signature cannot appear.

## ROM, Kernal and BASIC

For now the ROM contains the Kernal and BASIC 2.5. Together with the font they fit in a single 64 KB bank, so only one chip is fitted. The rest of the 8 MB is just address space, for future uses.

The ROM is 200 ns, like that of the cartridge. At 2.86 MHz a CPU cycle lasts 349 ns: 149 are left for the address output, the decoding and reading the data. The CPU timings must be checked against a data sheet of the period.

### Layout in bank `$80` (proposal)

| Addresses        | Contents              | Size  |
| ---------------- | --------------------- | ----- |
| `$80:0000-$3FFF` | BASIC                 | 16 KB |
| `$80:4000-$43FF` | Font, 1 bit per pixel | 1 KB  |
| `$80:4400-$BFFF` | Free                  | 31 KB |
| `$80:C000-$FFFF` | Kernal                | 16 KB |

The sizes are design limits. Today BASIC takes 11.4 KB and the Kernal 5.8. In the free space there is a machine language demo of about 10 KB, started with `SYS $804400`.

### Kernal

- **Startup:** it sets the video registers, expands the font from 1 to 3 bits per pixel and copies it to RAM, because the chip does not read the ROM.
- **Bank 0:** the last 8 KB are also visible at `$00:E000-$FFFF`.
- **Vectors and jump table:** the [native vectors of the 65C816](https://snes.nesdev.org/wiki/CPU_vectors) stay at `$FFE4-$FFEF`. The jump table does not follow that of the C64. Proposal: 64 entries of 4 bytes at `$00:FE00-$FEFF`, to be called with `JSL` from any bank.

#### Routines (proposal)

Each entry is called with `JSL` and with 8-bit or 16-bit registers. It preserves all registers, except those in which it returns a value. Free entries return with C = 1. The file entries also give C = 1 in case of error, with the number of the BASIC message in A, or 0 if RUN/STOP was pressed.

| Address | Name     | Function                                                                                                               |
| ------- | -------- | ---------------------------------------------------------------------------------------------------------------------- |
| `$FE00` | `CINT`   | Puts screen, font, palettes and sprites back as at power-on                                                            |
| `$FE04` | `IOINIT` | Prepares CIA, SID and keyboard and starts the 60 Hz interrupt                                                          |
| `$FE08` | `RESTOR` | Puts the vectors back in RAM                                                                                           |
| `$FE0C` | `CHROUT` | Writes the character in A to the screen, or to the file chosen with CHKOUT                                             |
| `$FE10` | `CHRIN`  | Lets a line be typed, then returns it in A one character at a time. The last is 13. After CHKIN it reads from the file |
| `$FE14` | `GETIN`  | Takes a key from the buffer. Gives A = 0 if it is empty                                                                |
| `$FE18` | `STOP`   | Gives Z = 1 if RUN/STOP is pressed                                                                                     |
| `$FE1C` | `STROUT` | Writes the text at address A of bank X, up to a zero                                                                   |
| `$FE20` | `PLOT`   | Moves the cursor to row X and column Y. With C = 1 it reads them                                                       |
| `$FE24` | `CURSOR` | Turns the cursor on. With A = 0 it turns it off                                                                        |
| `$FE28` | `COLOR`  | Puts color A in entry X of the palette. With X = 128 it changes the background                                         |
| `$FE2C` | `RDTIM`  | Reads the clock in sixtieths of a second: 16 low bits in A, the rest in X                                              |
| `$FE30` | `SETTIM` | Sets the clock                                                                                                         |
| `$FE34` | `SETLFS` | Chooses file A, device X and secondary address Y                                                                       |
| `$FE38` | `SETNAM` | Chooses the name: A characters at address X of bank Y                                                                  |
| `$FE3C` | `SETMSG` | With A = 0 it removes the messages, except those that ask to press a key                                               |
| `$FE40` | `READST` | Gives the status in A, with the same bits as ST                                                                        |
| `$FE44` | `OPEN`   | Opens the file of SETLFS and SETNAM                                                                                    |
| `$FE48` | `CLOSE`  | Closes file A                                                                                                          |
| `$FE4C` | `CHKIN`  | Makes CHRIN and GETIN read from file X                                                                                 |
| `$FE50` | `CHKOUT` | Makes CHROUT write to file X                                                                                           |
| `$FE54` | `CLRCHN` | Goes back to keyboard and screen                                                                                       |
| `$FE58` | `CLALL`  | Like CLRCHN, and forgets the open files                                                                                |
| `$FE5C` | `LOAD`   | Loads at address X of bank Y and returns the end there. With A = 1 it only compares                                    |
| `$FE60` | `SAVE`   | Records the bytes from A to X, excluded, of bank Y                                                                     |

#### Memory and interrupts (proposal)

- **Bank** `$00`**:** the Kernal has its own direct page at `$0200-$02FF`, the vectors and the list of open files at `$0300-$033F` and the tape buffer at `$0340-$03FF`. The stack goes down from `$1FFF`. The zero page is left to BASIC and to programs. Byte `$0200` has bit 7 set while RUN/STOP is pressed: reading it is enough, without calling `STOP`.
- **Bank** `$01`**:** map at `$0000`, characters at `$1000`, sprite table at `$3000`, images from `$3400`. Between the map and the characters, at `$0FA0-$0FFF`, the tape notes down the wrong bytes.
- **Vectors in RAM:** 3 bytes each, in the order IRQ, NMI, BRK, `CHROUT`, `CHRIN`, `GETIN`, `STOP` for the Kernal and `ERROR`, `MAIN`, `CRUNCH`, `LIST`, `GONE`, `EVAL`, `USR` for BASIC. Interrupts go through them before the registers are saved, so a line interrupt can still act within HBlank. The pointer to the table of the BASIC extensions follows, at `$032A`.
- **60 Hz:** timer A of CIA 1 gives 60 interrupts per second in NTSC and PAL, for clock, cursor and keyboard. The flags of the video chip, such as the collision one, are left to programs.
- **RUN/STOP with RESTORE:** puts the Kernal back in order and returns to BASIC without touching the program. `BRK` does the same.

#### Screen and keyboard (proposal)

- **Codes:** those of the C64 for letters, movements, colors, reverse, DEL and INST. Inside quotes the controls are visible, as in the C64.
- **Lowercase:** SHIFT with a letter gives the lowercase one, with codes from 193 to 218. On the C64 at power-on it gives a graphics character. C= with SHIFT swaps uppercase and lowercase.
- **Glyphs:** there are 128, that is, ASCII, 27 graphics characters and 6 accented letters. Those from 128 to 255 are the same in reverse, for the cursor and RVS ON.
- **Colors:** there are 8 text palettes, so the 16 color codes of the C64 give 8 colors.
- **Rows:** a text can take two rows of the screen, that is, 160 characters.
- **Added keys:** C= with `.` `,` `/` `:` `;` `=` gives è à é ì ò ù. CTRL with `,` `.` `/` `-` `*` gives the ASCII signs missing from the C64 keyboard.

### BASIC

BASIC 2.5 is the BASIC V2 of the C64 plus 10 new keywords. It is in the ROM of the emulator. Decided so far are the compatibility with V2, the floating point numbers, the new control structures with `BEGIN`/`BEND` blocks, the hexadecimal numbers, `RENUMBER`, the 24-bit addresses, the two memory banks and the cartridge extensions. The other details are proposals to be confirmed.

#### New keywords

| Keyword    | Token     | Use                                                   |
| ---------- | --------- | ----------------------------------------------------- |
| `DO`       | `$EB`     | Starts a loop, with optional `WHILE` or `UNTIL`       |
| `LOOP`     | `$EC`     | Closes the loop, with optional `WHILE` or `UNTIL`     |
| `EXIT`     | `$ED`     | Leaves the loop at once                               |
| `WHILE`    | `$FD`     | Repeats while the condition is true                   |
| `UNTIL`    | `$FC`     | Repeats while the condition is false                  |
| `ELSE`     | `$D5`     | Alternative of `IF`                                   |
| `BEGIN`    | `$FE $18` | Opens a block of several lines after `THEN` or `ELSE` |
| `BEND`     | `$FE $19` | Closes the block                                      |
| `HEX$`     | `$D2`     | Converts a number to hexadecimal text                 |
| `RENUMBER` | `$F8`     | Renumbers the program                                 |

The tokens are those of [BASIC 3.5 and 7.0](https://www.commodore.ca/manuals/funet/cbm/programming/cbm-basic-tokens.txt), used by the Plus/4 and the C128; BEGIN and BEND exist only in 7.0. All 76 tokens of V2, from $80 to $CB, are still there too.

```
10 DO
20 INPUT A
30 IF A<0 THEN BEGIN
40 PRINT "NEGATIVE"
50 BEND: ELSE BEGIN
60 PRINT HEX$(A), SQR(A)
70 BEND
80 LOOP UNTIL A=0
```

#### Rules

- **Numbers:** as in V2, 5-byte floating point, 16-bit integers with `%` and strings with `$`.
- **IF on one line:** `IF … THEN … : ELSE …`. `ELSE` belongs to the nearest `IF` on the same line.
- **Block IF:** `IF … THEN BEGIN … BEND`, [as in the C128](https://www.manualslib.com/manual/826608/Commodore-128.html?page=248). `ELSE` goes on the same line as `BEND`, after the colon, and can open another block. The other statements on the `BEND` line are executed only if the condition is true.
- **Hexadecimal:** constants such as `$D020` are valid in any expression, up to `$FFFFFF`. `VAL` accepts them too. The digits after `$` do not become tokens, otherwise `$DEF0` would contain the keyword `DEF`. A space is needed between the constant and a keyword that starts with a letter from A to F.
- **Addresses:** `PEEK`, `POKE`, `WAIT` and `SYS` accept 24 bits. Below 65536 they refer to bank `$00`, as in V2, so `BANK` is no longer needed.
- **RENUMBER:** `RENUMBER start, step, from line`, with default values 10, 10 and first line. It updates `GOTO`, `GOSUB`, `THEN`, `ELSE`, `RUN` and `ON`. If a referenced line does not exist, it reports the error and changes nothing.
- **Memory:** program in bank `$02`, variables and strings in bank `$03`, 64 KB each. The pointers stay 16-bit, so the code is compact and fast.
- **Room for machine language:** BASIC does not touch the zero page from `$80`, `$00:0400-$11FF`, `$03:0000-$00FF` and the banks from `$04` to `$0E`.
- **SYS:** the program starts with 16-bit registers, direct page and data bank 0. It returns to BASIC with `RTL`.
- **Peripherals:** the devices are 0 keyboard, 1 tape and 3 screen; the others give `?DEVICE NOT PRESENT ERROR`. The file commands, from `LOAD` to `GET#`, work as in V2.
- **LOAD:** BASIC programs go to bank `$02`, even those recorded with a C64. Inside a program, `LOAD` starts the new one and keeps the variables.
- **Machine language from tape:** `LOAD "NAME",1,1` puts it in bank `$00` at the address written on the tape, but only in `$0400-$11FF` or `$2000-$CFFF`. Elsewhere it gives `?OUT OF MEMORY ERROR`.
- **New errors:** 31 `LOOP WITHOUT DO`, 32 `LOOP NOT FOUND`, 33 `BEND NOT FOUND`, 34 `LINE NUMBER TOO LARGE`.
- **Speed:** in the emulator the Creative Computing Benchmark lasts 41 seconds, against 1 minute and 53 [on the C64](https://awesome.ecosyste.ms/projects/github.com%2Frprouse%2F8bit-benchmarks), and gives the same numerical error, about 0.00104. A cache outside the text remembers the jump targets, and string garbage collection takes linear time.

#### Compatibility with C64 programs

- **Format:** lines and tokens are the same, so V2 programs load from tape without conversion.
- **They run:** programs that use only BASIC, even with `POKE` to the SID, which is at the same address `$D400`.
- **They do not run:** those that use `POKE` on the VIC-II, screen memory or zero page, and those that call machine language with `SYS`.
- **Names:** the 10 new keywords can no longer be used as variables in typed lines, for example `DO=5`.

#### Space in the 16 KB

| Part                                          | Bytes      |
| --------------------------------------------- | ---------- |
| Interpreter and V2 functions                  | 6,916      |
| Floating point numbers                        | 2,582      |
| `DO`, `LOOP`, `EXIT`, `ELSE`, `BEGIN`, `BEND` | 435        |
| `RENUMBER`                                    | 644        |
| Files and tape                                | 450        |
| Cartridge extensions                          | 287        |
| String garbage collection                     | 173        |
| Hexadecimal                                   | 143        |
| **Total**                                     | **11,630** |
| Free                                          | 4,754      |

These are measurements on the ROM of the emulator. Commands for sprites and sound are missing: `POKE` or a cartridge is used instead.

## Expansion cartridge

The cartridge contains from 64 KB to 4 MB of ROM and takes banks `$40-$7F`. At power-on the Kernal looks for a signature and, if it finds it, hands over control.

### Contents

| Address          | Contents                             |
| ---------------- | ------------------------------------ |
| `$40:0000-$0003` | `CART` signature (`$43 $41 $52 $54`) |
| `$40:0004`       | First instruction of the program     |

The sizes are powers of 2: 64, 128, 256 and 512 KB, 1, 2 and 4 MB. Cartridges smaller than 4 MB repeat by themselves in the free space, so the signature is always at `$40:0000`.

### Startup

1. The Kernal initializes CPU, RAM, video chip and BASIC vectors.
2. It reads the 4 bytes at `$40:0000`.
3. If it finds the signature, it executes `JSL $40:0004`.
4. If the signature is missing, or if the cartridge ends with `RTL`, it starts BASIC.

```
    REP #$30        ; 16-bit registers
    LDA $400000
    CMP #$4143      ; "CA"
    BNE BASIC
    LDA $400002
    CMP #$5452      ; "RT"
    BNE BASIC
    JSL $400004     ; control to the cartridge
BASIC:
```

The cartridge starts in native mode, with 16-bit registers, interrupts disabled and the screen off. It can use the Kernal routines.

### BASIC extensions (proposal)

A cartridge can add up to 128 keywords to BASIC, as the Super Expander did, but with less code: a table is enough.

1. The cartridge starts with the usual signature and calls the `EXTEND` routine of BASIC, giving the address of its own table.
2. It ends with `RTL` and BASIC starts with the new keywords.
3. BASIC recognizes them, shows them with `LIST` and calls the routines of the cartridge.

- **Table:** number of commands and number of functions, 1 byte each; address of each routine, 3 bytes; names in the V2 format, with bit 7 set in the last letter, ended by a zero.
- **Tokens:** each keyword takes 2 bytes, `$FE` followed by a number between `$80` and `$FF`. The lower numbers are left to BASIC, which uses `$18` and `$19` for `BEGIN` and `BEND`. The Super Expander used [`$CC-$DD`](https://www.commodore.ca/manuals/funet/cbm/programming/cbm-basic-tokens.txt), which here would clash with `HEX$` and `ELSE`.
- **THEN:** on the C64 a new keyword right after `THEN` [gave an error](https://en.wikipedia.org/wiki/Super_Expander_64), because there BASIC did not go through the vectors. Here `THEN` and `ELSE` take the same path as the other commands.
- **Vectors:** those of V2 are in RAM too, for more complex extensions. The Kernal sets them before looking for the cartridge.
- **Registers:** the routines start with 8-bit registers, direct page 0 and data bank `$03`, and must return them that way. A holds the character that follows the keyword. They return with `RTL` after reading their arguments.
- **Without the cartridge:** the program stays in memory, but `LIST` skips the new keywords and executing them gives `?SYNTAX ERROR`.

BASIC offers these routines to cartridges, to be called with `JSL`. [A complete example](../rom/example.s) adds two commands and two functions.

| Address    | Name     | Function                                                                        |
| ---------- | -------- | ------------------------------------------------------------------------------- |
| `$80:0000` | `COLD`   | Cold start, for the Kernal                                                      |
| `$80:0004` | `WARM`   | Return to READY, for the Kernal                                                 |
| `$80:0008` | `EXTEND` | Receives the keyword table: address in A, bank in X                             |
| `$80:000C` | `CHRGET` | Moves to the next character and gives it in A                                   |
| `$80:0010` | `CHRGOT` | Gives the current character in A again                                          |
| `$80:0014` | `FRMEVL` | Evaluates an expression. A = 0 if it is a number, 255 if it is a string         |
| `$80:0018` | `FRMNUM` | Evaluates a numeric expression                                                  |
| `$80:001C` | `GETBYT` | Evaluates an expression from 0 to 255 and gives it in X                         |
| `$80:0020` | `GETADR` | Gives the result as a 24-bit integer: A low, Y middle, X high                   |
| `$80:0024` | `SYNCHR` | Requires the character in A, for example a parenthesis, and moves past it       |
| `$80:0028` | `PTRGET` | Reads the name of a variable and gives its address in bank `$03`: A low, Y high |
| `$80:002C` | `GETSTR` | Gives the evaluated string: length in A, address in X and Y                     |
| `$80:0030` | `PUTNUM` | Returns an integer: A low, Y middle, X high                                     |
| `$80:0034` | `PUTSTR` | Returns the text of bank `$03` at A and Y, ended by a zero                      |
| `$80:0038` | `ERROR`  | Stops the program with error number X                                           |

### Hardware

- **Signals:** 22 address lines, 8 data lines, select, read and power, about 38 contacts in all.
- **ROM:** 200 ns or faster. Up to 512 KB one chip is enough; beyond that, a small decoder is needed. 4 MB takes 8 chips of 4 Mbit, already in the [Toshiba catalog of 1987](http://bitsavers.trailing-edge.com/components/toshiba/_dataBook/1987_Toshiba_MOS_Memory.pdf).
- **Graphics:** the video chip reads only the RAM, so graphics must be copied too.
- **Insertion:** only with the computer off.

## Peripherals and video standards

The computer has a tape port identical to that of the C64, an analog RGB output, a monochrome composite one, two SIDs in stereo, the keyboard and two joystick ports. It exists in NTSC and PAL versions; where not stated, the values are NTSC.

*Diagram: The RAM depends on the video chip, everything else on the CPU bus (diagram of the computer · version 0.20)*

65C816 CPU · 2.86 MHz\
Internal ROM · 64 KB: Kernal and BASIC\
Cartridge · from 64 KB to 4 MB\
CPU bus: 24-bit addresses, 8-bit data\
Video chip · 80×25 text and 128 sprites · controls the shared RAM\
2 CIA 6526 · tape and controls · at 1.023 MHz\
2 SID 8580 · 3 voices each · at 1.023 MHz\
RAM · 1 MB, 32-bit bus\
Video output · RGB and composite\
Tape and controls · keyboard, 2 joysticks\
Stereo audio · one SID per channel

The CPU reaches the RAM only in the turns granted by the video chip; ROM, cartridge and peripherals are on its bus.

### I/O map in bank `$00`

| Addresses     | Device               | Clock     |
| ------------- | -------------------- | --------- |
| `$D000-$D00B` | Video chip           | CPU       |
| `$D400-$D41F` | SID 1, left channel  | 1.023 MHz |
| `$D420-$D43F` | SID 2, right channel | 1.023 MHz |
| `$DC00-$DC0F` | CIA 1                | 1.023 MHz |
| `$DD00-$DD0F` | CIA 2                | 1.023 MHz |

SID and CIA use the same clock as the NTSC C64, obtained from the crystal divided by 28. The CPU synchronizes on every access: it takes from 3 to 6 cycles.

### Tape port

Connector, voltages, signals and data format are those of the C64, so the same recorder can be plugged in ([pinout](https://www.c64-wiki.com/wiki/Cassette_Port)).

| Contact | Signal           | Connection                                      |
| ------- | ---------------- | ----------------------------------------------- |
| A-1     | Ground           | Power                                           |
| B-2     | +5 V             | Power                                           |
| C-3     | Motor, about 6 V | CIA 2, PA2, through a transistor: 0 turns it on |
| D-4     | Read             | CIA 1, FLAG                                     |
| E-5     | Write            | CIA 2, PA0                                      |
| F-6     | Key pressed      | CIA 2, PA1: 0 if pressed                        |

On the C64 motor, write and key go through the internal port of the 6510. The 65C816 does not have one, so CIA 2 handles them.

- **Pulses:** 352, 512 and 672 µs, as [on the C64](https://www.pagetable.com/?p=964). The timers have the same clock, so the same counts apply.
- **Screen:** it can stay on while reading, because the video chip never stops the CPU.
- **Compatibility:** C64 tapes can be read. BASIC V2 programs run if they do not depend on the C64 hardware; those in machine language do not.
- **Duration:** a byte lasts 9 ms and is recorded twice. For 1 KB `SAVE` takes 35 seconds and `LOAD` 26, because it skips the second copy of the data if the first is perfect.
- **Errors:** bytes damaged in the first copy are taken from the second. If they are missing in both, `LOAD` gives `?LOAD ERROR`. With more than 48 damaged bytes the second copy must be whole.
- **Motor:** with a key pressed the Kernal keeps it on, so the tape can be rewound. After `LOAD` or `SAVE` it stays off until the key goes up.

### Video output

The main output is analog RGB at 15.734 kHz and 60.05 Hz, not interlaced, suitable for Commodore 1084S monitors.

| DB9 contact | Signal          |
| ----------- | --------------- |
| 1, 2        | Ground          |
| 3           | Red             |
| 4           | Green           |
| 5           | Blue            |
| 6           | Not connected   |
| 7           | Composite sync  |
| 8           | Horizontal sync |
| 9           | Vertical sync   |

- **Levels:** 0.7 V into 75 ohm for each color, as the [1084S](https://bigbookofamigahardware.com/bboah/product.aspx?id=849) requires.
- **Converter:** 5 bits per color, so 32,768 colors.
- **Composite:** monochrome RCA jack, 1 V into 75 ohm. Color is left out because 640 pixels per line exceed the bandwidth of the NTSC signal and text would be unreadable.
- **Border:** it uses color 0 of the first text palette. With the video off the output is black.

| Part of the line  | Pixels | Duration |
| ----------------- | ------ | -------- |
| Image             | 640    | 44.70 µs |
| Right border      | 57     | 3.98 µs  |
| Pause before sync | 21     | 1.47 µs  |
| Horizontal sync   | 67     | 4.68 µs  |
| Pause after sync  | 68     | 4.75 µs  |
| Left border       | 57     | 3.98 µs  |
| Total             | 910    | 63.56 µs |

| Part of the frame | Lines |
| ----------------- | ----- |
| Image             | 200   |
| Bottom border     | 20    |
| Pause before sync | 3     |
| Vertical sync     | 3     |
| Pause after sync  | 14    |
| Top border        | 22    |
| Total             | 262   |

For memory accesses, the borders are part of HBlank (270 pixels) and VBlank (62 lines).

### Audio

- **Chips:** two SID 8580, the version [fitted from 1986-1987](https://c64-wiki.com/wiki/SID). Together they give 6 voices.
- **Output:** two RCA jacks, one SID per channel. The right jack has a switch: if it is empty, the left one gives the sum of the two SIDs.
- **Pitch:** the same as the NTSC C64, so the same frequency tables apply.
- **Registers:** each SID has the 29 of the C64. Only the two paddles, `OSC3` and `ENV3` can be read.
- **C64 programs:** they usually use only SID 1, so with two cables they play only on the left. On the emulator page the Mono button joins the two channels.
- **Power:** +5 V and +9 V. The 9 V are also used to obtain the 6 V of the recorder motor.

The Commodore 65 also had [two SID 8580](https://en.wikipedia.org/wiki/Commodore_65).

### Keyboard

The keyboard uses the 8×8 matrix of the C64, so the same keyboard can be fitted. It takes the whole of CIA 1: port A for the columns, port B for the rows. The RESTORE key generates an NMI, as on the C64.

### Joysticks

The two ports have the 9-contact connector and the [C64 pinout](https://www.c64-wiki.com/wiki/Controlport), so they accept the same joysticks, paddles and mice.

| Contact | Signal | Port 1     | Port 2     |
| ------- | ------ | ---------- | ---------- |
| 1       | Up     | CIA 2, PB0 | CIA 2, PA3 |
| 2       | Down   | CIA 2, PB1 | CIA 2, PA4 |
| 3       | Left   | CIA 2, PB2 | CIA 2, PA5 |
| 4       | Right  | CIA 2, PB3 | CIA 2, PA6 |
| 5       | POT Y  | SID 1      | SID 2      |
| 6       | Fire   | CIA 2, PB4 | CIA 2, PA7 |
| 7       | +5 V   | Power      | Power      |
| 8       | Ground | Power      | Power      |
| 9       | POT X  | SID 1      | SID 2      |

On the C64 the joysticks share their lines with the keyboard and can cause ghost keys. Here they have their own lines. With two SIDs there is no need for the 4066 switch that the C64 uses for paddles either.

### Use of the CIAs

| Lines     | CIA 1                         | CIA 2                            |
| --------- | ----------------------------- | -------------------------------- |
| Port A    | Keyboard columns              | PA0-PA2 tape, PA3-PA7 joystick 2 |
| Port B    | Keyboard rows                 | PB0-PB4 joystick 1, PB5-PB7 free |
| FLAG      | Tape read                     | Free                             |
| Timer A   | 60 Hz interrupt of the Kernal | Free                             |
| Timer B   | Measuring the tape pulses     | Free                             |
| Interrupt | IRQ                           | NMI                              |

### NTSC and PAL versions

The two versions use the same chips. What changes is the crystal and one contact of the video chip, which selects the number of lines and the divider for SID and CIA.

| Item                 | NTSC                     | PAL                      |
| -------------------- | ------------------------ | ------------------------ |
| Crystal              | 28.636 MHz               | 28.375 MHz               |
| Pixel                | 14.318 MHz               | 14.188 MHz               |
| CPU                  | 2.864 MHz                | 2.838 MHz                |
| SID and CIA          | 1.023 MHz (crystal / 28) | 0.978 MHz (crystal / 29) |
| Pixels per line      | 910                      | 910                      |
| Lines per frame      | 262                      | 312                      |
| Horizontal frequency | 15.734 kHz               | 15.591 kHz               |
| Vertical frequency   | 60.05 Hz                 | 49.97 Hz                 |
| RAM turn             | 174.6 ns                 | 176.2 ns                 |

In PAL the 182 turns per line stay the same, so text and sprites have the same limits. The DRAM has more margin: 11.2 ns instead of 9.6. 5 refresh accesses per line are still enough.

| Part of the PAL frame | Lines |
| --------------------- | ----- |
| Image                 | 200   |
| Bottom border         | 43    |
| Pause before sync     | 3     |
| Vertical sync         | 3     |
| Pause after sync      | 18    |
| Top border            | 45    |
| Total                 | 312   |

- **Borders:** they are taller in PAL, as on the C64, because the image is still 200 lines.
- **Sound:** SID and CIA run only 0.7% slower than on the PAL C64 (0.985 MHz), so its note tables apply.
- **Game speed:** a game synchronized with the frame runs 17% slower in PAL. The program can read the video standard in register `$01`.
- **Televisions:** with a DB9 to SCART cable the RGB input is used.

## Decisions made and reasons

### Requirements set by the author

- 128 sprites, at most 32 per line, of which 30 of 32×32
- Sprites only 8×8 or 32×32
- Palettes of 8 colors instead of 16
- A single mode: 80×25 text plus sprites
- Programmable characters, colored by a palette of 8 colors
- Normal sprite pixels, the same as those of the text
- Up to 64 KB addressable, relocatable in a 24-bit space
- Memory shared with the CPU, a WDC 65C816
- Architecture derived from a Commodore later than the C64, with 1 MB of RAM and 8 MB of address space for the ROM, with a single 64 KB chip fitted
- Internal ROM of 200 ns, like that of the cartridge
- Components faithful to the period
- 32-bit video bus (solution B)
- Motorola RAM chips
- ROM with Kernal and a fast, very compact and structured BASIC (DO/LOOP)
- Minimal BASIC 2.5: compatible with V2, floating point numbers, new control structures, hexadecimal numbers, RENUMBER and cartridge extensions
- BASIC: `BEGIN`/`BEND` blocks as in the C128, 24-bit addresses in `PEEK`, `POKE`, `WAIT` and `SYS`, program in bank `$02` and variables in bank `$03`
- BASIC: bank `$0F` as work area, `SYS` with 16-bit registers and return with `RTL`, `ELSE` tied to the nearest `IF` of the line
- Implementation: start from an emulator
- Sprites: between two overlapping ones the lowest number wins; they are searched for one line before loading and are hidden with Y between 200 and 223
- Color 0 of the text: it is the background of the cell and never covers the sprites, not even with the priority bit
- Data format: fields in the order of the tables starting from bit 0, low byte first. Each group of 8 pixels uses 3 bytes, one for each bit of the color, with the left pixel in bit 7
- Name of the project: C24, with the code on [github.com/daitangio/C24](https://github.com/daitangio/C24)
- 65C816 vectors unchanged and a Kernal jump table different from that of the C64
- Kernal: SHIFT with a letter gives the lowercase one and text has 8 colors; the other 8 colors of the C64 become the nearest one
- Chips of 1988 and CPU slowed to 2.86 MHz (variant 2), with alternating access to the RAM, as on the C64, and text map in a two-row buffer
- ROM cartridge from 64 KB to 4 MB: the Kernal checks for it and hands over control, with a simple design
- Tape port compatible with the C64, with identical specifications
- Tape: motor on with the line at 0, machine language loaded only at `$0400-$11FF` and `$2000-$CFFF`, second copy skipped if the first is perfect
- Audio: right jack with a switch, so with only the left cable both SIDs are heard
- Two SID chips
- Keyboard, two joysticks and PAL version

### Choices proposed by Claude, to be confirmed

| Choice                                             | Reason                                                                                                                                 |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Size chosen sprite by sprite                       | 1 bit is enough and the two sizes can be mixed                                                                                         |
| 8 palettes for characters with 3 bits per pixel    | Same format as the sprites. With 1 bit per pixel and two colors per cell, 256 characters would take 2 KB instead of 8                  |
| The chip acts as the DRAM controller               | It generates the RAS and CAS signals and handles refresh, like the video chip of the C64                                               |
| 6 bytes per sprite                                 | X needs 10 bits and the image offset 16                                                                                                |
| Two line buffers of 640 × 6 bits                   | HBlank offers 54 accesses, against the 92 that sprites can ask for                                                                     |
| Automatic copy of the sprite table in VBlank       | It avoids a separate DMA controller                                                                                                    |
| Collision flag                                     | The Super Nintendo lacks it and it takes little logic: it fires when a pixel falls on an already occupied position of the buffer       |
| RAM in the low banks, ROM in the high ones         | One address bit is enough to recognize the internal ROM; with the cartridge 3 MB stay free                                             |
| Registers at $00:D000                              | Same position as the video chip on the C64                                                                                             |
| CART signature at $40:0000 and program right after | Two comparisons and a jump are enough for the Kernal. The 4 different bytes avoid false matches when the connector is empty            |
| Two CIA 6526                                       | The 65C816 does not have the I/O port of the 6510, which on the C64 controls the recorder. The free lines serve keyboard and joysticks |
| Analog RGB as the main output                      | It makes the 80 columns readable and does not need a color encoder                                                                     |
| SID in its 8580 version                            | Available in 1988 and powered at 9 V instead of 12                                                                                     |
| Joysticks on CIA 2, separate from the keyboard     | It avoids the ghost keys of the C64, without extra chips                                                                               |
| Divider 29 for SID and CIA in PAL                  | With 28 the notes would be almost half a semitone higher than on the PAL C64                                                           |

### Rejected solutions

- **Double-width sprite pixels:** they compensated for the shape of the pixels, but the requirements ask for normal pixels. On a 4:3 screen sprites therefore look about 2.3 times taller than wide in NTSC and 1.9 in PAL, and graphics must be drawn with this in mind.
- **Dedicated 24 KB VRAM on a 24-bit bus:** incompatible with the relocatable 64 KB window.
- **All 8 MB of ROM fitted:** the software takes less than 64 KB and the 16 chips would bring the retail price to about 622 dollars (estimate).

## Why a 32-bit video bus

The solution adopted is B: by reading 32 bits at a time, the chip loads text and sprites without ever stopping the CPU. The DRAMs of 1988 need at least 165 ns for each random access, so each access must yield as much data as possible.

### RAM chips

The RAM uses 8 Motorola MCM514256-85 chips of 256K×4, which form 1 MB in a single 32-bit bank. According to the [Motorola catalog of 1988](https://mirrorservice.org/sites/www.bitsavers.org/components/motorola/_dataBooks/1988_Motorola_Memory_Data.pdf) an access lasts at least 165 ns and refresh needs 512 cycles every 8 ms, that is, 5 per line.

| Chip   | How many | Total RAM | Suitability                                                                                                                                                                  |
| ------ | -------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 256K×4 | 8        | 1 MB      | Adopted: 85 ns in the Motorola catalog of 1988                                                                                                                               |
| 64K×16 | 4        | 512 KB    | Too recent: they appear in the [Micron catalog of 1991](https://kuiper.mirrorservice.org/sites/www.bitsavers.org/components/micron/_dataBooks/1991_Micron_MOS_Data_Book.pdf) |
| 64K×4  | 16       | 512 KB    | Too slow: 100 ns and up in the Motorola catalog of 1988                                                                                                                      |

### Alternatives considered

| Solution                         | 32×32 sprites per line | CPU in the worst case | Price                                                                |
| -------------------------------- | ---------------------- | --------------------- | -------------------------------------------------------------------- |
| A. Cycle stealing                | 32                     | 73%                   | CPU stopped while many sprites are loaded, 106 images instead of 136 |
| B. 32-bit video bus              | 32                     | 100%                  | 32 data lines, characters of 32 bytes                                |
| C. Text with two colors per cell | 22                     | 100%                  | Fewer colors in text, no character flips                             |
| D. SRAM dedicated to text        | 32                     | 100%                  | 2 more chips of 8 KB, text outside the 64 KB window                  |

A, C and D are rejected. The values refer to version 0.4, with the CPU at 3.58 MHz and 70 ns DRAM.

## Earliest possible production date

The system can be produced from 1988. The deciding part is the 85 ns Motorola DRAM, the most recent component.

| Component                  | Available from | Source                                                                                                                                  |
| -------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 65C816 CPU                 | 1985           | [Wikipedia](https://en.wikipedia.org/wiki/WDC_65C816)                                                                                   |
| Motorola 256K×4 85 ns DRAM | 1988           | [Motorola catalog 1988](https://mirrorservice.org/sites/www.bitsavers.org/components/motorola/_dataBooks/1988_Motorola_Memory_Data.pdf) |

The video chip does not move the date. Its internal memory needs about 110,000 transistors, fewer than the 275,000 of the 80386 of 1985. Feasibility in Commodore's factories has not been verified.

### Variants considered for the chips of 1988

The variant adopted is 2. With the Motorola MCM514256-85 DRAM removing sprites is not enough: the way the RAM is shared must change too. An access lasts 165 ns ([1988 catalog](https://mirrorservice.org/sites/www.bitsavers.org/components/motorola/_dataBooks/1988_Motorola_Memory_Data.pdf)), while at 3.58 MHz each turn lasts 140 ns. Alternating access therefore does not work even without sprites.

| Variant                             | CPU                                 | 32×32 sprites per line | What changes                                                                  |
| ----------------------------------- | ----------------------------------- | ---------------------- | ----------------------------------------------------------------------------- |
| 1. Longer turns                     | 2.86 MHz fixed                      | 19                     | Only the clock, no spare access                                               |
| 2. Longer turns and map in a buffer | 2.86 MHz fixed                      | 30                     | 320 more bytes in the chip                                                    |
| 3. Everything loaded in HBlank      | 3.58 MHz, at 71% on the worst lines | 32                     | CPU stopped in HBlank, font reordered by rows, no vertical flip of characters |

In all three variants there are still 32 8×8 sprites per line.

**Variants 1 and 2.** The CPU runs at 28.636 MHz / 10 and each line has 910 pixel cycles, that is, 182 turns of 174.6 ns. Text and refresh use 125 of them, so 57 are left, that is, 19 sprites of 3 accesses. If the chip keeps two map rows in a buffer, text and refresh go down to 90 and sprites go up to 30, with 2 more turns for as many 8×8 sprites.

**Variant 3.** The chip reads in bursts in page mode, one word per pixel cycle after the first 3 cycles. Map 7, characters 82, sprites 160 and refresh 15 make 264 cycles out of the 272 of HBlank. Without sprites the CPU works at 89%. This variant also tolerates 100 ns DRAM.

## Costs and break-even price in 1988 (estimate)

With 1 million units, producing a machine costs about 264 dollars. Break-even is at 304 dollars for the retailer, that is, about 380 for the public, taxes excluded.

It is an estimate by Claude, in 1988 dollars. The price of the DRAM and the real costs of C64, C128 and Amiga 500 are documented; the other items are assumptions. The machine has a single ROM chip, the one that contains Kernal, BASIC and font.

### Production cost per unit

| Item                                            | Low       | Base    | High      | Origin of the estimate                                                                                                                                              |
| ----------------------------------------------- | --------- | ------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 8 DRAMs of 1 Mbit                               | 120       | 144     | 200       | [From 15 to 18 dollars each from the manufacturer](https://www.atarimagazines.com/startv3n3/newsnotesquotes.php), in 1988. Base at 18 because fast chips are needed |
| Video chip                                      | 15        | 25      | 40        | Assumption: the chips of the Amiga 500 cost [from 5 to 8 dollars](https://www.everand.com/book/429204019/Commodore-The-Final-Years), but this one is much larger    |
| 65C816 CPU                                      | 4         | 5       | 8         | Assumption: Commodore paid 5 dollars for the 68000                                                                                                                  |
| 64 KB ROM                                       | 2         | 2.5     | 3.5       | Assumption                                                                                                                                                          |
| 2 SIDs and 2 CIAs                               | 4         | 5       | 8         | Assumption: all the chips of the C64 cost [8.61 dollars in 1986](https://archive.org/details/costcomparisons19860205)                                               |
| Support logic                                   | 3         | 4       | 6         | Assumption                                                                                                                                                          |
| Connectors, video converter, passive components | 9         | 12      | 16        | Assumption                                                                                                                                                          |
| Printed circuit board                           | 12        | 14      | 18        | C128 in 1986: 12.85                                                                                                                                                 |
| Keyboard                                        | 6.5       | 7.5     | 9         | C64 in 1986: 7.50                                                                                                                                                   |
| Power supply                                    | 10        | 14      | 20        | C64: 7.35. C128: about 20                                                                                                                                           |
| Case, box and manual                            | 10        | 12      | 16        | Assumption                                                                                                                                                          |
| Labor and factory costs                         | 6         | 7       | 10        | C128 in 1986: 5.42                                                                                                                                                  |
| Shipping, duties, scrap and warranty            | 8         | 12      | 18        | Assumption                                                                                                                                                          |
| **Total**                                       | **209.5** | **264** | **372.5** |                                                                                                                                                                     |

The RAM is 55% of the cost. Without RAM 120 dollars are left, in line with the roughly 115 of the C128 in 1986. The Amiga 500 cost 230 dollars in 1987, with half the RAM but with the disk drive.

### From cost to price

| Item                                   | Low   | Base | High  |
| -------------------------------------- | ----- | ---- | ----- |
| Production                             | 209.5 | 264  | 372.5 |
| Fixed costs divided by 1 million       | 25    | 40   | 70    |
| Break-even price for the retailer      | 235   | 304  | 443   |
| Retail price, with 20% to the retailer | 293   | 380  | 553   |

The base fixed costs are 40 million: launch and advertising 20, structure 8, video chip 5, molds and testing 3, design and certifications 2, software 2. They are assumptions. The 20% is the margin of department stores planned for the Amiga 500: bought at 460 dollars, sold at 575.

### What moves the price

| Case                                                                                                                                           | Production | Break-even for the retailer | Retail price |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | --------------------------- | ------------ |
| Base                                                                                                                                           | 264        | 304                         | 380          |
| 8 MB of ROM fitted, 16 chips at 12 dollars (assumption)                                                                                        | 458        | 498                         | 622          |
| DRAM at 15 dollars                                                                                                                             | 240        | 280                         | 350          |
| DRAM at 25 dollars                                                                                                                             | 320        | 360                         | 450          |
| DRAM at 9.29 dollars, [forecast for the end of 1989](http://archive.computerhistory.org/resources/access/text/2013/04/102723393-05-01-acc.pdf) | 194        | 234                         | 293          |
| 500,000 units instead of 1 million                                                                                                             | 264        | 344                         | 430          |

- **DRAM:** each extra dollar per chip adds 8 dollars to the cost and 10 to the retail price. The 32-bit bus needs 8 chips, so with these chips it is not possible to go below 1 MB.
- **Supply:** 8 million DRAMs are needed, about 23% of a month of world production at the end of 1988 according to Merrill Lynch. Motorola [announced its return to the market only in March 1988](https://www.csmonitor.com/1988/0328/fchip.html), so other suppliers would probably be needed.
- **Volume:** 1 million units is what Commodore sold in total [between C64 and C128 in fiscal year 1988](https://commodore.international/2021/07/05/how-many-c64-and-c128-were-actually-sold/).

## Emulator

The emulator is a web page written in TypeScript, which opens on phones and computers without installing anything. It starts from the video chip, the original part of the project.

| Step                                 | Result                                                                                                                 | Verification                                                                        |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 1. Video chip (done)                 | 80×25 text and 128 moving sprites, read from a 64 KB window                                                            | Accesses per line (maximum 182), limit of 30 32×32 sprites, collisions              |
| 2. CPU and memory map (done)         | 65C816, RAM, ROM, registers and interrupts                                                                             | [Public tests](https://github.com/SingleStepTests/65816) instruction by instruction |
| 3. Minimal Kernal (done)             | Startup, screen, keyboard and new font                                                                                 | Test programs in machine language                                                   |
| 4. BASIC 2.5 (done)                  | V2 from the [Microsoft code](https://github.com/microsoft/BASIC-M6502) under the MIT license, then the 10 new keywords | Test programs and comparison of the calculations                                    |
| 5. Rest of the machine (in progress) | Tape and SID (done), joysticks, cartridge and PAL                                                                      | Tests for each peripheral                                                           |

- **Time:** it advances one line at a time, with 182 CPU cycles and then the drawing of the line. It is enough because CPU and chip never get in each other's way.
- **Structure:** the core is separate from the page, so the automatic tests can test it alone.
- **ROM:** Kernal and font are written from scratch, because the original Commodore ROMs are not free.
- **Limit:** the emulator does not verify the electrical timings, such as the 2.3 ns margin of the DRAM.

Step 1 confirms the figures on the number of accesses: 30 sprites of 32×32 and 2 of 8×8 on the same line use 182 accesses and none is lost. The code is on [GitHub](https://github.com/daitangio/C24).

Step 2 uses a CPU that was already written: the 65C816 core of [nes-emu](https://github.com/lmajamaa/nes-emu), under the MIT license. Out of 5,080,400 public test cases it passes 5,080,136. The other 264 are all the same rare case of emulation mode, which the C24 uses only at power-on.

A test program in ROM moves 128 sprites and changes a color on every line. With the Kernal of step 3 it takes 83% of the CPU time in NTSC and 70% in PAL, and writes each color within 44 cycles from the start of the line.

Step 3 adds a Kernal written from scratch, because the existing ones cannot be reused: that of the [Commander X16](https://github.com/X16Community/x16-rom) contains Commodore code under a commercial license, that of the [MEGA65](https://github.com/MEGA65/open-roms) is LGPL. It takes about 3 KB of the 16 planned, starts in about 50 ms and at rest uses 2-3% of the CPU. Keyboard and clock go through an emulated CIA, translated from the [ChronoCoders/C64](https://github.com/ChronoCoders/C64) project under the MIT license.

Step 4 brings [Microsoft's BASIC for the 6502](https://github.com/microsoft/BASIC-M6502) to the 65C816, under the MIT license, and adds the new keywords. On 4,000 random pairs of numbers the four operations are off by at most half a unit of the last bit. The first `RND(1)` after power-on gives .185564016, as on the C64. More than 5,000 randomly generated expressions give the same result as JavaScript.

Step 5 starts from the tape. The page has a recorder with its keys, opens C64 `.tap` tapes and `.prg` programs and downloads the recorded ones. `LOAD` succeeds even with the tape up to a quarter slower or faster, with speed wobbling by 8%, with pulses shifted by 45 µs and with pieces missing in one of the two copies. A tape written by the emulator can also be read with [c64util](https://github.com/shayanoh/c64util), from which the file reading derives, under the MIT license.

The sound uses the SID of [ChronoCoders/C64](https://github.com/ChronoCoders/C64), under the MIT license, translated and moved from the 6581 to the 8580. The combined waveforms and the resonance come from [jsSID](https://github.com/og2t/jsSID), under a free license. In 24,000 random comparisons with the original code, on triangle, sawtooth and noise, oscillators and envelopes always match. The exception is the fall of the envelope, corrected on purpose. The filter goes from 30 Hz to 12 kHz linearly, as in the data sheet. Distortion, the external audio input and the sound obtained by writing to the volume register are missing.

## Open questions

None of these questions blocks step 5 of the emulator, that is, the rest of the machine.

- [ ] Which Commodore does the architecture derive from? Proposal: the C256, successor of the C128 that was never produced, for which [Dave Haynie hoped to use the 65816](https://dfarq.homeip.net/65c816-cpu-the-chip-in-the-apple-iigs-snes-and-more/).
- [ ] Is a disk drive needed? CIA 2 has 3 free lines left, but the serial bus of the C64 [uses 5](https://www.commodore.ca/manuals/funet/cbm/schematics/computers/c64/manual-html/Page_13.html): ATN as an output, CLK and DATA both as outputs and inputs.
- [ ] Should the chip also act as a DMA in VBlank? It has at least 10,650 free accesses left per frame, about 21 KB copied from RAM to RAM. The CPU alone takes almost 10 frames to copy 64 KB.
- [ ] Should the 2 free bits of the cell be used to reach 1,024 characters?
- [ ] Are the details of the cartridge extensions fine: keyword table, `$FE` prefix and the 15 routines offered by BASIC?
- [ ] Are the names and the order of the Kernal routines fine?

## Reference: the S-PPU of the Super Nintendo

The S-PPU is a pair of chips, PPU1 (5C77) and PPU2 (5C78), and serves as the starting model. The technical data in the table come from Claude's knowledge and have not been verified against documentation.

| Item                        | S-PPU                            | Reduced PPU                      |
| --------------------------- | -------------------------------- | -------------------------------- |
| Background modes            | 8, up to 4 layers                | 1, text only                     |
| Typical resolution          | 256×224                          | 640×200                          |
| Sprites                     | 128, 32 per line                 | 128, 32 per line                 |
| Limit of 8×8 tiles per line | 34                               | 122                              |
| Sprite sizes                | Two at a time, from 8×8 to 64×64 | 8×8 and 32×32                    |
| Colors per sprite           | 15 plus the transparent one      | 7 plus the transparent one       |
| Palettes                    | 256 entries of 15 bits           | 128 entries of 15 bits           |
| Video memory                | 64 KB dedicated                  | 64 KB relocatable, in shared RAM |
| Sprite table                | 544 bytes                        | 768 bytes                        |
| Collisions                  | No flag                          | Flag in register `$01`           |

The design period, between 1986 and 1988, is an estimate. [NamuWiki](https://en.namu.wiki/w/%EC%8A%88%ED%8D%BC%20%ED%8C%A8%EB%AF%B8%EC%BB%B4) places the start of the design of the console in 1986. The graphics features were shown to the Japanese press [on November 21, 1988](https://www.chrismcovell.com/secret/SFC_1988Q4.html).

## Version history

| Version | Date              | Contents                                                                                                                                                                 |
| ------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0.20    | December 29, 2026 | Confirmed the right audio jack with a switch: with only the left cable the sum of the two SIDs comes out                                                                 |
| 0.19    | December 29, 2026 | Two SID 8580 in the emulator, with stereo audio. Confirmed the three choices about the tape: motor, machine language addresses, second copy                              |
| 0.18    | December 29, 2026 | Tape in the emulator: 12 Kernal routines, LOAD, SAVE and data files, error correction, motor. Confirmed bank $0F for BASIC, SYS with RTL and ELSE tied to the nearest IF |
| 0.17    | December 29, 2026 | BASIC 2.5 in the emulator: measurements of space and speed, memory usage, routines for cartridges. Confirmed lowercase with SHIFT and 8 colors for text                  |
| 0.16    | December 29, 2026 | Minimal Kernal in the emulator: routines, vectors, memory usage, character codes and keyboard. 1 KB font in ROM                                                          |
| 0.15    | December 29, 2026 | Emulator with CPU and memory map, first program in ROM. Proposed the details on interrupts, repeated ROM and empty banks                                                 |
| 0.14    | December 29, 2026 | Name C24 and repository on GitHub. Emulator of the video chip; confirmed the choices on sprites, color 0 and data format, proposed the register bits                     |
| 0.13    | December 28, 2026 | BASIC 2.5 in place of the integer BASIC: V2 of the C64 with floating point numbers, 10 new keywords, cartridge extensions. Emulator as the first implementation          |
| 0.12    | December 28, 2026 | Internal ROM: a single 64 KB, 200 ns chip fitted, the 8 MB stay as address space                                                                                         |
| 0.11    | December 28, 2026 | Removed turbo mode: CPU always at 2.86 MHz, no copy of Kernal and BASIC in RAM, bank $0F free for programs. Consistency fixes and cost estimate                          |
| 0.10    | December 28, 2026 | Keyboard, 2 joysticks, PAL version, 9-bit line number                                                                                                                    |
| 0.9     | December 28, 2026 | C64 tape port, RGB and composite outputs, 2 SID 8580, 2 CIA 6526, I/O map                                                                                                |
| 0.8     | December 28, 2026 | ROM cartridge from 64 KB to 4 MB in banks $40-$7F, recognized and started by the Kernal                                                                                  |
| 0.7     | December 28, 2026 | Chips of 1988: 85 ns DRAM, CPU at 2.86 MHz, 30 32×32 sprites per line, map buffer, turbo at 5.73 MHz on request with the screen off, 7 MHz CPU                           |
| 0.6     | December 28, 2026 | 16-bit integers, new jump table, 28.636 MHz crystal, earliest possible date 1989                                                                                         |
| 0.5     | December 28, 2026 | 1 MB of RAM with 8 Motorola MCM514256A-70 chips, ROM with Kernal and structured integer BASIC                                                                            |
| 0.4     | December 28, 2026 | Period components: 32-bit video bus, CPU at 3.58 MHz, 512 KB of RAM, lines of 912 cycles, characters of 32 bytes                                                         |
| 0.3     | December 28, 2026 | 65C816 CPU at 7.16 MHz, shared RAM with alternating access, 4 MB of RAM and 8 MB of ROM, memory map                                                                      |
| 0.2     | December 28, 2026 | Sprites with normal pixels, 64 KB window in a 24-bit space, 16-bit bus, sprites of 6 bytes, two line buffers                                                             |
| 0.1     | December 28, 2026 | First design: sprites with double pixels, dedicated 24 KB VRAM on a 24-bit bus, sprites of 4 bytes, one line buffer                                                      |
