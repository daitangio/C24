// Just enough of the machine to try the chip without a CPU: RAM, video chip and a video
// window in bank $01.

import { PPU, REG, CONTROL } from '../chip/ppu.ts';
import { writeCell, writeSprite, writeImage, type Drawing, type Sprite } from '../chip/graphics.ts';
import type { Size } from '../chip/parameters.ts';
import { expandFont, code } from '../rom/font.ts';

export const WINDOW = 0x10000;
export const MAP = 0x0000;
export const CHARACTERS = 0x1000;
export const TABLE = 0x3000;
export const IMAGES = 0x3400;

export class Machine {
  readonly ram = new Uint8Array(1 << 20);
  readonly ppu = new PPU(this.ram);
  // First free area of the window, for the images.
  private free = IMAGES;

  constructor() {
    this.clear();
  }

  clear(): void {
    const { ram, ppu } = this;
    ram.fill(0, WINDOW, WINDOW + 0x10000);
    expandFont(ram, WINDOW + CHARACTERS);
    this.free = IMAGES;
    this.fill(0, 0, 80, 25, ' ');
    for (let i = 0; i < 128; i++) this.hide(i);
    ppu.write(REG.BANK, WINDOW >> 16);
    for (const [r, v] of [[REG.MAP, MAP], [REG.CHARACTERS, CHARACTERS], [REG.SPRITE, TABLE]] as const) {
      ppu.write(r, v);
      ppu.write(r + 1, v >> 8);
    }
    ppu.write(REG.CONTROL, CONTROL.VIDEO | CONTROL.SPRITE);
  }

  cell(column: number, row: number, character: number, attributes = 0): void {
    writeCell(this.ram, WINDOW + MAP, column, row, character, attributes);
  }

  write(column: number, row: number, text: string, attributes = 0): void {
    [...text].forEach((l, i) => this.cell(column + i, row, code(l), attributes));
  }

  fill(column: number, row: number, width: number, height: number, letter: string, attributes = 0): void {
    for (let r = 0; r < height; r++) this.write(column, row + r, letter.repeat(width), attributes);
  }

  // Defines a character and returns its code.
  character(index: number, color: Drawing): number {
    writeImage(this.ram, WINDOW + CHARACTERS + index * 32, 8, color);
    return index;
  }

  // Puts an image in the window and returns its offset.
  image(size: Size, color: Drawing): number {
    const offset = this.free;
    writeImage(this.ram, WINDOW + offset, size, color);
    this.free += size === 32 ? 384 : 32;
    return offset;
  }

  putSprite(index: number, sprite: Sprite): void { writeSprite(this.ram, WINDOW + TABLE, index, sprite); }
  hide(index: number): void { this.putSprite(index, { x: 0, y: 200, image: IMAGES }); }
}
