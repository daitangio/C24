// Writes the chip formats to RAM: pixels, cells, sprites and colors.

import { COLUMNS, SPRITE, type Size } from './parameters.ts';
import { WORD0, REG, type PPU } from './ppu.ts';

// Color of a pixel, from 0 to 7.
export type Drawing = (x: number, y: number) => number;

// Writes 8 pixels to 3 bytes, one for each bit of the color.
function writeEight(ram: Uint8Array, address: number, color: (k: number) => number): void {
  let p0 = 0, p1 = 0, p2 = 0;
  for (let k = 0; k < 8; k++) {
    const c = color(k);
    p0 = (p0 << 1) | (c & 1);
    p1 = (p1 << 1) | ((c >> 1) & 1);
    p2 = (p2 << 1) | ((c >> 2) & 1);
  }
  ram[address] = p0;
  ram[address + 1] = p1;
  ram[address + 2] = p2;
}

// Writes a character or a sprite.
export function writeImage(ram: Uint8Array, address: number, size: Size, color: Drawing): void {
  const rowBytes = SPRITE.accesses[size] * 4;
  for (let y = 0; y < size; y++) {
    for (let group = 0; group < size / 8; group++) {
      writeEight(ram, address + y * rowBytes + group * 3, (k) => color(group * 8 + k, y));
    }
  }
}

export function writeCell(ram: Uint8Array, map: number, column: number, row: number, character: number, attributes = 0): void {
  const i = map + (row * COLUMNS + column) * 2;
  ram[i] = character;
  ram[i + 1] = attributes;
}

export interface Sprite {
  x: number;
  y: number;
  // Offset in the window, a multiple of 4.
  image: number;
  large?: boolean;
  flipX?: boolean;
  flipY?: boolean;
  palette?: number;
}

export function writeSprite(ram: Uint8Array, table: number, index: number, sprite: Sprite): void {
  const { x, y, image, large = false, flipX = false, flipY = false, palette = 0 } = sprite;
  const i = table + index * SPRITE.tableBytes;
  const word = (x & 0x3ff)
    | (large ? WORD0.LARGE : 0)
    | (flipX ? WORD0.FLIP_X : 0)
    | (flipY ? WORD0.FLIP_Y : 0)
    | (palette << WORD0.PALETTE);
  ram[i] = word;
  ram[i + 1] = word >> 8;
  ram[i + 2] = y;
  ram[i + 3] = 0;
  ram[i + 4] = image;
  ram[i + 5] = image >> 8;
}

// From "#rrggbb" to the 15-bit color.
export function color(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const five = (v: number) => Math.round((v & 255) * 31 / 255);
  return five(n >> 16) | (five(n >> 8) << 5) | (five(n) << 10);
}

export function writeColors(ppu: PPU, first: number, colors: Iterable<number>): void {
  ppu.write(REG.PALETTE, first * 2);
  for (const c of colors) {
    ppu.write(REG.PALETTE_DATA, c);
    ppu.write(REG.PALETTE_DATA, c >> 8);
  }
}
