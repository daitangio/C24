// Reduced PPU: the video chip of the C24, emulated one line at a time.
//
// At the start of a line the chip updates the status and raises the interrupts. The
// CPU then has 182 cycles to change registers and memory; finally runLine() draws the
// line, reads the next text row ahead and loads the sprites of the following line,
// counting every access to RAM.

import {
  WIDTH, HEIGHT, COLUMNS, ROWS, LINES,
  MAP_ACCESSES, CHARACTER_ACCESSES, REFRESH_ACCESSES, SPRITE_ACCESSES,
  BYTES_PER_ACCESS, SPRITE_TABLE_BYTES, SPRITE, type Size, type Standard,
} from './parameters.ts';

export const REG = {
  CONTROL: 0x0, STATUS: 0x1, LINE: 0x2, BANK: 0x3,
  MAP: 0x4, CHARACTERS: 0x6, SPRITE: 0x8,
  PALETTE: 0xa, PALETTE_DATA: 0xb,
} as const;

// Fields in the order of the register table, starting from bit 0.
export const CONTROL = {
  VIDEO: 1, SPRITE: 2, INT_VBLANK: 4, INT_LINE: 8, LINE_BIT8: 16,
} as const;
export const STATUS = {
  VBLANK: 1, TOO_MANY_SPRITES: 2, COLLISION: 4, PAL: 8, LINE_BIT8: 16,
} as const;

// High byte of the text cell and high bits of word 0 of a sprite.
export const CELL = { FLIP_X: 8, FLIP_Y: 16, PRIORITY: 32 } as const;
export const WORD0 = { LARGE: 1 << 10, FLIP_X: 1 << 11, FLIP_Y: 1 << 12, PALETTE: 13 } as const;

const BLACK = 0xff000000;
const MAP_ROW_BYTES = COLUMNS * 2;
const MAP_BYTES_PER_LINE = MAP_ACCESSES * BYTES_PER_ACCESS;
const SPRITE_PALETTES = 64;

export type Usage = 'refresh' | 'map' | 'characters' | 'sprite' | 'table';

const count = () => new Uint8Array(LINES.PAL);

export class PPU {
  readonly reg = new Uint8Array(12);
  readonly palette = new Uint16Array(128);
  readonly rgba = new Uint32Array(128).fill(BLACK);
  readonly pixels = new Uint32Array(WIDTH * HEIGHT).fill(BLACK);

  // When false the chip works as usual but does not compose the image. It lets the
  // computer run fast while it waits for the tape.
  drawing = true;
  line = 0;
  frames = 0;
  lines = LINES.NTSC;
  collision = false;

  // Memory usage in the last frame, line by line. Sprites are counted in the line in
  // which the chip loads them.
  readonly usage: Record<Usage, Uint8Array> = {
    refresh: count(), map: count(), characters: count(), sprite: count(), table: count(),
  };
  // Loaded and skipped sprites, indexed by visible line.
  readonly spritesOnLine = new Uint8Array(HEIGHT);
  readonly skippedOnLine = new Uint8Array(HEIGHT);

  private readonly ram: Uint8Array;
  private readonly mask: number;
  private readonly table = new Uint8Array(SPRITE_TABLE_BYTES);
  private readonly rows = [new Uint8Array(MAP_ROW_BYTES), new Uint8Array(MAP_ROW_BYTES)];
  private readonly spriteBuffers = [new Uint8Array(WIDTH), new Uint8Array(WIDTH)];
  private standardName: Standard = 'NTSC';
  private interruptLine = 0;
  private base = 0;
  private vblank = false;
  private tooManySprites = false;
  private vblankRequest = false;
  private lineRequest = false;

  // The size of the RAM must be a power of 2.
  constructor(ram: Uint8Array, { standard = 'NTSC' }: { standard?: Standard } = {}) {
    this.ram = ram;
    this.mask = ram.length - 1;
    this.standard = standard;
  }

  set standard(name: Standard) {
    this.standardName = name;
    this.lines = LINES[name];
    this.line = 0;
    for (const usage of Object.values(this.usage)) usage.fill(0);
  }

  get standard(): Standard { return this.standardName; }

  get irq(): boolean {
    const c = this.reg[REG.CONTROL];
    return (this.vblankRequest && (c & CONTROL.INT_VBLANK) !== 0)
      || (this.lineRequest && (c & CONTROL.INT_LINE) !== 0);
  }

  read(register: number): number {
    switch (register) {
      case REG.STATUS: {
        const value = (this.vblank ? STATUS.VBLANK : 0)
          | (this.tooManySprites ? STATUS.TOO_MANY_SPRITES : 0)
          | (this.collision ? STATUS.COLLISION : 0)
          | (this.standardName === 'PAL' ? STATUS.PAL : 0)
          | (this.line > 255 ? STATUS.LINE_BIT8 : 0);
        // Reading clears the flags and the interrupt requests.
        this.tooManySprites = this.collision = false;
        this.vblankRequest = this.lineRequest = false;
        return value;
      }
      case REG.LINE: return this.line & 0xff;
      case REG.PALETTE_DATA: {
        const address = this.reg[REG.PALETTE];
        const color = this.palette[address >> 1];
        return address & 1 ? color >> 8 : color & 0xff;
      }
      default: return this.reg[register];
    }
  }

  write(register: number, value: number): void {
    value &= 0xff;
    switch (register) {
      case REG.STATUS: return;
      case REG.LINE:
        this.interruptLine = (this.interruptLine & 0x100) | value;
        return;
      case REG.CONTROL:
        this.interruptLine = (this.interruptLine & 0xff)
          | (value & CONTROL.LINE_BIT8 ? 0x100 : 0);
        this.reg[register] = value;
        return;
      case REG.PALETTE_DATA: {
        const address = this.reg[REG.PALETTE];
        const i = address >> 1;
        this.palette[i] = address & 1
          ? (this.palette[i] & 0x00ff) | ((value & 0x7f) << 8)
          : (this.palette[i] & 0xff00) | value;
        this.rgba[i] = toRgba(this.palette[i]);
        this.reg[REG.PALETTE] = address + 1;
        return;
      }
      default: this.reg[register] = value;
    }
  }

  private offset(register: number): number {
    return (this.reg[register] | (this.reg[register + 1] << 8)) & 0xfffc;
  }

  // RAM address of a byte of the 64 KB window.
  private address(offset: number): number {
    return (this.base | (offset & 0xffff)) & this.mask;
  }

  runLine(): void {
    const y = this.line;
    const enabled = (this.reg[REG.CONTROL] & CONTROL.VIDEO) !== 0;
    const { usage } = this;
    usage.refresh[y] = REFRESH_ACCESSES;
    usage.map[y] = usage.characters[y] = usage.sprite[y] = usage.table[y] = 0;

    if (enabled) {
      if (y < HEIGHT) {
        if (this.drawing) this.drawLine(y);
        usage.characters[y] = CHARACTER_ACCESSES;
        const row = (y >> 3) + 1;
        if (row < ROWS) {
          this.readMap(row, (y & 7) * MAP_BYTES_PER_LINE, MAP_BYTES_PER_LINE);
          usage.map[y] = MAP_ACCESSES;
        }
      } else {
        // The last 4 lines of VBlank prepare the frame: 2 for the sprite table, 1 for the
        // first text row, 1 for the sprites of line 0.
        const remaining = this.lines - y;
        if (remaining === 4 || remaining === 3) {
          const half = SPRITE_TABLE_BYTES / 2;
          this.copyTable(remaining === 4 ? 0 : half, half);
          usage.table[y] = half / BYTES_PER_ACCESS;
        } else if (remaining === 2) {
          this.readMap(0, 0, MAP_ROW_BYTES);
          usage.map[y] = MAP_ROW_BYTES / BYTES_PER_ACCESS;
        }
      }
      const next = (y + 1) % this.lines;
      if (next < HEIGHT) usage.sprite[y] = this.loadSprites(next);
    } else if (y < HEIGHT) {
      this.pixels.fill(BLACK, y * WIDTH, (y + 1) * WIDTH);
    }

    this.startLine((y + 1) % this.lines);
  }

  private startLine(y: number): void {
    this.line = y;
    if (y === 0) {
      this.vblank = false;
      this.frames++;
    }
    if (y === HEIGHT) {
      this.vblank = this.vblankRequest = true;
      this.base = this.reg[REG.BANK] << 16;
    }
    if (y === this.interruptLine) this.lineRequest = true;
  }

  // Runs a whole frame, from line 0. The optional function plays the part of the CPU:
  // it is called before every line.
  runFrame(beforeLine?: (y: number) => void): void {
    do {
      beforeLine?.(this.line);
      this.runLine();
    } while (this.line !== 0);
  }

  private readMap(row: number, from: number, byte: number): void {
    const buffer = this.rows[row & 1];
    const start = this.offset(REG.MAP) + row * MAP_ROW_BYTES + from;
    for (let i = 0; i < byte; i++) buffer[from + i] = this.ram[this.address(start + i)];
  }

  private copyTable(from: number, byte: number): void {
    const start = this.offset(REG.SPRITE) + from;
    for (let i = 0; i < byte; i++) this.table[from + i] = this.ram[this.address(start + i)];
  }

  // Loads the sprites of the given line into the buffer and returns the accesses.
  private loadSprites(y: number): number {
    const buffer = this.spriteBuffers[y & 1].fill(0);
    this.spritesOnLine[y] = this.skippedOnLine[y] = 0;
    if (!(this.reg[REG.CONTROL] & CONTROL.SPRITE)) return 0;

    const { table, ram } = this;
    let accesses = 0;
    let found = 0;
    for (let i = 0; i < SPRITE_TABLE_BYTES; i += SPRITE.tableBytes) {
      const word = table[i] | (table[i + 1] << 8);
      const size: Size = word & WORD0.LARGE ? 32 : 8;
      let row = (y - table[i + 2]) & 0xff;
      if (row >= size) continue;
      const x = word & 0x3ff;
      if (x >= WIDTH && x + size <= 1024) continue;

      const cost = SPRITE.accesses[size];
      if (found === SPRITE.perLine || accesses + cost > SPRITE_ACCESSES) {
        this.tooManySprites = true;
        this.skippedOnLine[y]++;
        continue;
      }
      found++;
      accesses += cost;

      if (word & WORD0.FLIP_Y) row = size - 1 - row;
      const flip = (word & WORD0.FLIP_X) !== 0;
      const palette = (word >> WORD0.PALETTE) << 3;
      const image = (table[i + 4] | (table[i + 5] << 8)) & 0xfffc;
      const data = image + row * cost * BYTES_PER_ACCESS;
      for (let group = 0; group < size / 8; group++) {
        const p0 = ram[this.address(data + group * 3)];
        const p1 = ram[this.address(data + group * 3 + 1)];
        const p2 = ram[this.address(data + group * 3 + 2)];
        if (!(p0 | p1 | p2)) continue;
        for (let k = 0; k < 8; k++) {
          const bit = 7 - k;
          const color = ((p0 >> bit) & 1) | (((p1 >> bit) & 1) << 1) | (((p2 >> bit) & 1) << 2);
          if (!color) continue;
          const within = group * 8 + k;
          const px = (x + (flip ? size - 1 - within : within)) & 0x3ff;
          if (px >= WIDTH) continue;
          // The sprite with the lowest number wins: it is already in the buffer.
          if (buffer[px]) this.collision = true;
          else buffer[px] = palette | color;
        }
      }
    }
    this.spritesOnLine[y] = found;
    return accesses;
  }

  private drawLine(y: number): void {
    const { ram, rgba, pixels } = this;
    const cells = this.rows[(y >> 3) & 1];
    const sprite = this.spriteBuffers[y & 1];
    const characters = this.offset(REG.CHARACTERS);
    let output = y * WIDTH;
    let x = 0;
    for (let c = 0; c < MAP_ROW_BYTES; c += 2) {
      const attributes = cells[c + 1];
      const palette = (attributes & 7) << 3;
      const row = attributes & CELL.FLIP_Y ? 7 - (y & 7) : y & 7;
      const data = characters + cells[c] * 32 + row * 4;
      const p0 = ram[this.address(data)];
      const p1 = ram[this.address(data + 1)];
      const p2 = ram[this.address(data + 2)];
      const flip = attributes & CELL.FLIP_X;
      const inFront = attributes & CELL.PRIORITY;
      for (let k = 0; k < 8; k++) {
        const bit = flip ? k : 7 - k;
        const color = ((p0 >> bit) & 1) | (((p1 >> bit) & 1) << 1) | (((p2 >> bit) & 1) << 2);
        const s = sprite[x++];
        // Color 0 of the text is background: it never covers the sprites.
        pixels[output++] = s && !(inFront && color)
          ? rgba[SPRITE_PALETTES + s]
          : rgba[palette | color];
      }
    }
  }
}

// From 15 bits (0bbbbbgggggrrrrr, as in the S-PPU) to RGBA in little-endian order.
export function toRgba(color: number): number {
  const eight = (v: number) => (v << 3) | (v >> 2);
  const r = eight(color & 31);
  const g = eight((color >> 5) & 31);
  const b = eight((color >> 10) & 31);
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}
