# C24

An imaginary computer from 1988, derived from a Commodore later than the C64. Its video chip, the Reduced PPU, is inspired by the S-PPU of the Super Nintendo. This repository contains the specification and, one step at a time, the emulator.

## The machine in brief

| Item | Value |
| --- | --- |
| CPU | WDC 65C816 at 2.86 MHz |
| Memory | 1 MB of RAM shared with the video chip, 64 KB of ROM |
| Text | 80×25 cells of 8×8 pixels, programmable characters |
| Sprites | 128, of 8×8 or 32×32, at most 32 per line |
| Audio | 2 SID 8580 in stereo |
| Software | Kernal and BASIC 2.5, compatible with the BASIC V2 of the C64 |

All the details are in [docs/specifications.md](docs/specifications.md).

## Status

The specification is at version 0.20. The emulator grows one step at a time:

- [x] Video chip: text, sprites and counting of memory accesses
- [x] 65C816 CPU, memory map and interrupts
- [x] Minimal Kernal: startup, screen, keyboard, clock
- [x] BASIC 2.5
- [x] Tape recorder, with `LOAD`, `SAVE` and data files
- [x] Two SID 8580, with stereo audio
- [x] Joysticks and paddles, also with a gamepad or from a phone
- [ ] Cartridge and complete PAL

BASIC 2.5 is V2 with `DO`/`LOOP`, `ELSE`, `BEGIN`/`BEND`, hexadecimal numbers, `RENUMBER` and keywords added by cartridges. `SYS $804400` starts a machine language demo.

The tape uses the same format as the C64: the page opens `.tap` and `.prg` files and downloads the recorded ones. `LOAD` corrects a damaged byte with the second copy that `SAVE` always writes. The devices are 0 keyboard, 1 tape and 3 screen; the others answer `?DEVICE NOT PRESENT ERROR`.

SID 1 is at `$D400`, as on the C64, and plays on the left; SID 2 is at `$D420` and plays on the right. From BASIC they are controlled with `POKE`: [examples/canon.bas](examples/canon.bas) makes four voices sing.

The two ports for joysticks and paddles are read with `PEEK`: `$DD01` (bits 0-4) for port 1 and `$DD00` (bits 3-7) for port 2, where a closed contact clears its bit; `$D419-$D41A` and `$D439-$D43A` for the paddles. [examples/wall.bas](examples/wall.bas) is a game that uses either one. On the page the stick moves with a finger, the mouse, the arrows and space, or a gamepad.

## Trying it

The emulator is written in TypeScript. It needs Node.js 22.18 or later, which runs `.ts` files directly.

```sh
npm install   # only the first time: installs the TypeScript compiler
npm start     # builds the page, then open http://localhost:8024
npm test      # checks the types and runs the tests
npm run build # only builds the page, in the dist/ folder
npm run basic -- program.bas # runs a BASIC program in the terminal, without a screen
```

A program can also be pasted into the page. For example [examples/balls.bas](examples/balls.bas) moves four sprites. Those in `examples/` are already on the tape of the page: after changing one, `npm run examples` rebuilds it.

Changing the ROM also needs the assembler of the [cc65](https://cc65.github.io) project:

```sh
npm run rom   # assembles the sources in rom/ and rewrites src/rom/rom.ts
```

To check the CPU against all 5 million public test cases (about 3 GB):

```sh
git clone https://github.com/SingleStepTests/65816 ../65816
npm run check-cpu -- ../65816/v1
```

The 264 differences that remain are all in emulation mode, with `(dp,X)` addressing, an unaligned direct page and the pointer straddling two pages.

## Structure

- `docs/specifications.md`: the complete specification
- `src/cpu/`: the 65C816 CPU
- `src/chip/`: the video chip, one line at a time, the writing of its formats, the CIA and the SID
- `src/machine/`: the computer, that is, bus, memory, interrupts, keyboard, joystick ports and recorder, and the tape files
- `src/rom/`: the font, the public part of Kernal and BASIC, the assembled ROM
- `src/demo/`: the test scenes of the video chip and the programs of the example tape
- `src/page/`: the page, with the audio output and the recorder and joystick panels
- `rom/`: the assembly sources
  - `kernal.s`: the Kernal, which includes `file.s` (channels and files) and `tape.s` (recorder)
  - `basic.s`: the interpreter, which includes `basic-data.s` (memory and tables), `additions.s` (the new parts of 2.5) and `floats.s` (floating point numbers)
  - `demo.s`: the machine language demo
  - `example.s`: a cartridge that adds four keywords to BASIC, to be used as a template
- `examples/`: BASIC programs
- `tools/`: building the page and the ROM, example tape, local server, BASIC in the terminal, complete CPU check
- `test/`: the tests. Those of `basic`, `kernal`, `tape`, `c24`, `examples` and `scenes` use the whole computer, the others one component at a time
- `dist/`: the built page, not included in the repository

Whoever changes the code, person or agent, finds the rules in [AGENTS.md](AGENTS.md).

## License and third-party code

The project is under the [MIT](LICENSE) license. It also uses, again under the MIT license:

- the 65C816 CPU of [nes-emu](https://github.com/lmajamaa/nes-emu), Copyright (c) 2019-2026 lmajamaa: [license text](src/cpu/LICENSE-nes-emu.txt)
- the BASIC 1.1 for the 6502 by [Microsoft](https://github.com/microsoft/BASIC-M6502), from which BASIC 2.5 derives, Copyright (c) Microsoft Corporation: [license text](rom/LICENSE-Microsoft-BASIC.txt)
- the CIA 6526 and the SID of [ChronoCoders/C64](https://github.com/ChronoCoders/C64), translated from C, Copyright (c) 2026 Altug Tatlisu: [license text](src/chip/LICENSE-ChronoCoders-C64.txt)
- the reading and writing of tapes from [c64util](https://github.com/shayanoh/c64util), adapted: [license text](src/machine/LICENSE-c64util.txt)
- a sample of the test cases of [SingleStepTests/65816](https://github.com/SingleStepTests/65816), Copyright (c) Thomas Harte et al.: [license text](test/data/LICENSE-SingleStepTests.txt)

The SID becomes an 8580 with the combined waveforms, the resonance and some measurements from [jsSID](https://github.com/og2t/jsSID) by Mihaly Horvath (Hermit), under a free license (WTF license): [text](src/chip/LICENSE-jsSID.txt).
