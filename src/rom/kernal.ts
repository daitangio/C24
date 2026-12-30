// The public part of the Kernal: jump table, vectors and memory usage.
//
// Both the assembly constants (rom/data/kernal.inc) and those used by the tests come from
// here. A new entry is added at the end, so that the others do not change address.

// Entries of 4 bytes from $00:FE00, to be called with JSL.
export const JUMP_TABLE = 0xfe00;
export const ENTRIES = [
  'CINT', 'IOINIT', 'RESTOR', 'CHROUT', 'CHRIN', 'GETIN', 'STOP', 'STROUT',
  'PLOT', 'CURSOR', 'COLOR', 'RDTIM', 'SETTIM', 'SETLFS', 'SETNAM', 'SETMSG',
  'READST', 'OPEN', 'CLOSE', 'CHKIN', 'CHKOUT', 'CLRCHN', 'CLALL', 'LOAD', 'SAVE',
] as const;
export type Entry = typeof ENTRIES[number];
export const entryAddress = (entry: Entry): number => JUMP_TABLE + ENTRIES.indexOf(entry) * 4;

// Vectors in RAM of 3 bytes. The first three serve the interrupts, the others allow
// replacing a routine of the Kernal or, from ERROR on, of BASIC.
export const VECTORS = 0x0300;
export const VECTOR_NAMES = [
  'IRQ', 'NMI', 'BRK', 'CHROUT', 'CHRIN', 'GETIN', 'STOP',
  'ERROR', 'MAIN', 'CRUNCH', 'LIST', 'GONE', 'EVAL', 'USR',
] as const;
export const vectorAddress = (name: typeof VECTOR_NAMES[number]): number => VECTORS + VECTOR_NAMES.indexOf(name) * 3;

// Table of the keywords added by a cartridge (3 bytes, zero if there is none).
export const EXTENSION_TABLE = VECTORS + VECTOR_NAMES.length * 3;

// A byte anyone can read: bit 7 is 1 while RUN/STOP is pressed.
export const STOP_KEY = 0x0200;
// Devices CHROUT writes to and CHRIN and GETIN read from: 1 is the tape. With 0, as at
// power-on, they are the screen and the keyboard.
export const OUTPUT_DEVICE = 0x0202;
export const INPUT_DEVICE = 0x0204;

// Video window in bank $01.
export const WINDOW = { BANK: 0x01, MAP: 0x0000, CHARACTERS: 0x1000, SPRITE: 0x3000, IMAGES: 0x3400 } as const;
