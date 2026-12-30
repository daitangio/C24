// Parameters of the video chip, from specification 0.15 (docs/specifications.md).

export const WIDTH = 640;
export const HEIGHT = 200;
export const COLUMNS = 80;
export const ROWS = 25;

// A chip access to RAM lasts 5 pixel cycles and reads 32 bits.
export const CYCLES_PER_LINE = 910;
export const CYCLES_PER_ACCESS = 5;
export const BYTES_PER_ACCESS = 4;
export const ACCESSES_PER_LINE = CYCLES_PER_LINE / CYCLES_PER_ACCESS;

export type Standard = 'NTSC' | 'PAL';
export const LINES: Record<Standard, number> = { NTSC: 262, PAL: 312 };

// Fixed accesses of every visible line.
export const MAP_ACCESSES = 5;
export const CHARACTER_ACCESSES = 80;
export const REFRESH_ACCESSES = 5;
export const SPRITE_ACCESSES =
  ACCESSES_PER_LINE - MAP_ACCESSES - CHARACTER_ACCESSES - REFRESH_ACCESSES;

// Width and height of a sprite, in pixels.
export type Size = 8 | 32;

export const SPRITE = {
  total: 128,
  perLine: 32,
  tableBytes: 6,
  // Accesses needed to load one line of a sprite.
  accesses: { 8: 1, 32: 3 },
  imageBytes: { 8: 32, 32: 384 },
} as const;

export const WINDOW = 64 * 1024;
export const MAP_BYTES = COLUMNS * ROWS * 2;
export const CHARACTER_BYTES = 256 * 32;
export const SPRITE_TABLE_BYTES = SPRITE.total * SPRITE.tableBytes;
