// The parts of BASIC used from outside: jump table for cartridges and memory.
//
// As for the Kernal, both the assembly constants (rom/data/basic.inc) and those used by the
// tests come from here. A new entry goes at the end.

// 16 entries of 4 bytes at the start of the ROM, to be called with JSL. The first two are
// used by the Kernal for cold and warm start.
export const JUMP_TABLE_BASIC = 0x800000;
export const BASIC_ENTRIES = [
  'COLD', 'WARM', 'EXTEND', 'CHRGET', 'CHRGOT', 'FRMEVL', 'FRMNUM', 'GETBYT',
  'GETADR', 'SYNCHR', 'PTRGET', 'GETSTR', 'PUTNUM', 'PUTSTR', 'ERROR',
] as const;
export type BasicEntry = typeof BASIC_ENTRIES[number];
export const basicEntryAddress = (entry: BasicEntry): number => JUMP_TABLE_BASIC + BASIC_ENTRIES.indexOf(entry) * 4;

// The program is in one bank, variables and strings in another. The third is used only
// during string garbage collection and RENUMBER, and its contents are lost.
export const BASIC_MEMORY = {
  PROGRAM: 0x020801,
  PROGRAM_END: 0x02fff0,
  VARIABLES: 0x030c00,
  STRINGS_END: 0x03ffff,
  WORK: 0x0f0000,
} as const;
