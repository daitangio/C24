import test from 'node:test';
import assert from 'node:assert/strict';
import type { Standard } from '../src/chip/parameters.ts';
import { PPU, REG, CONTROL, STATUS, CELL, toRgba } from '../src/chip/ppu.ts';
import { writeImage, writeCell, writeSprite, writeColors, type Sprite } from '../src/chip/graphics.ts';

const BANK = 0x10000;
const MAP = 0x0000, CHARACTERS = 0x1000, TABLE = 0x3000, LARGE = 0x3400, SMALL = 0x3800;
const WHITE = 0xffffffff;

// Test machine: each color of the palette has a different value, equal to its own
// number, so the pixel reveals the entry used.
function prepare(options?: { standard?: Standard }) {
  const ram = new Uint8Array(1 << 20);
  const ppu = new PPU(ram, options);
  ppu.write(REG.CONTROL, CONTROL.VIDEO | CONTROL.SPRITE);
  ppu.write(REG.BANK, 1);
  ppu.write(REG.CHARACTERS + 1, CHARACTERS >> 8);
  ppu.write(REG.SPRITE + 1, TABLE >> 8);
  writeColors(ppu, 0, Array.from({ length: 128 }, (_, i) => i));
  writeImage(ram, BANK + LARGE, 32, () => 1);
  writeImage(ram, BANK + SMALL, 8, () => 2);
  for (let i = 0; i < 128; i++) hide(ram, i);
  return { ram, ppu };
}
type Look = Partial<Sprite>;
const hide = (ram: Uint8Array, i: number) => writeSprite(ram, BANK + TABLE, i, { x: 0, y: 210, image: SMALL });
const large = (ram: Uint8Array, i: number, x: number, y: number, other?: Look) => writeSprite(ram, BANK + TABLE, i, { x, y, large: true, image: LARGE, ...other });
const smallImage = (ram: Uint8Array, i: number, x: number, y: number, other?: Look) => writeSprite(ram, BANK + TABLE, i, { x, y, image: SMALL, ...other });

// The first frame only serves to read table and map in VBlank: the internal table is
// still empty, so the flags it raises do not count.
function frame(ppu: PPU) {
  ppu.runFrame();
  ppu.read(REG.STATUS);
  ppu.runFrame();
}
const entry = (ppu: PPU, x: number, y: number) => {
  const p = ppu.pixels[y * 640 + x];
  return ppu.rgba.indexOf(p);
};
const total = (ppu: PPU, y: number) => Object.values(ppu.usage).reduce((sum, u) => sum + u[y], 0);

test('30 large and 2 small sprites use all 182 accesses, without losses', () => {
  const { ram, ppu } = prepare();
  for (let i = 0; i < 30; i++) large(ram, i, i * 20, 100);
  smallImage(ram, 30, 620, 100);
  smallImage(ram, 31, 630, 100);
  frame(ppu);
  assert.equal(total(ppu, 99), 182);
  assert.equal(ppu.spritesOnLine[100], 32);
  assert.equal(ppu.skippedOnLine[100], 0);
  assert.equal(ppu.read(REG.STATUS) & STATUS.TOO_MANY_SPRITES, 0);
});

test('the thirty-first large sprite is skipped and raises the flag', () => {
  const { ram, ppu } = prepare();
  for (let i = 0; i < 30; i++) large(ram, i, 0, 100);
  large(ram, 30, 300, 100);
  smallImage(ram, 31, 400, 100);
  frame(ppu);
  assert.equal(entry(ppu, 310, 110), 0);
  assert.equal(entry(ppu, 404, 104), 64 + 2);
  assert.equal(ppu.skippedOnLine[110], 1);
  assert.ok(ppu.read(REG.STATUS) & STATUS.TOO_MANY_SPRITES);
  assert.equal(ppu.read(REG.STATUS) & STATUS.TOO_MANY_SPRITES, 0, 'reading clears the flag');
});

test('at most 32 sprites per line, even if small', () => {
  const { ram, ppu } = prepare();
  for (let i = 0; i < 33; i++) smallImage(ram, i, i * 10, 50);
  frame(ppu);
  assert.equal(ppu.spritesOnLine[50], 32);
  assert.equal(entry(ppu, 31 * 10, 50), 64 + 2);
  assert.equal(entry(ppu, 32 * 10, 50), 0);
});

test('no line exceeds 182 accesses, whatever the table', () => {
  for (const standard of ['NTSC', 'PAL'] as const) {
    const { ram, ppu } = prepare({ standard });
    for (let i = 0; i < 768; i++) ram[BANK + TABLE + i] = (i * 73 + 41) & 0xff;
    frame(ppu);
    assert.equal(ppu.lines, standard === 'PAL' ? 312 : 262);
    for (let y = 0; y < ppu.lines; y++) assert.ok(total(ppu, y) <= 182, `line ${y}`);
  }
});

test('between two sprites the lowest number wins, and the collision shows', () => {
  const { ram, ppu } = prepare();
  large(ram, 0, 100, 40, { palette: 3 });
  large(ram, 1, 116, 40, { palette: 5 });
  frame(ppu);
  assert.equal(entry(ppu, 120, 50), 64 + 3 * 8 + 1);
  assert.equal(entry(ppu, 140, 50), 64 + 5 * 8 + 1);
  assert.ok(ppu.read(REG.STATUS) & STATUS.COLLISION);
});

test('transparent pixels do not collide', () => {
  const { ram, ppu } = prepare();
  writeImage(ram, BANK + LARGE, 32, (x) => (x < 16 ? 1 : 0));
  large(ram, 0, 100, 40);
  large(ram, 1, 116, 40);
  frame(ppu);
  assert.equal(ppu.read(REG.STATUS) & STATUS.COLLISION, 0);
});

test('text with priority covers the sprites, its color 0 does not', () => {
  const { ram, ppu } = prepare();
  writeImage(ram, BANK + CHARACTERS + 32, 8, (x) => (x < 4 ? 3 : 0));
  writeCell(ram, BANK + MAP, 0, 0, 1, 2 | CELL.PRIORITY);
  writeCell(ram, BANK + MAP, 1, 0, 1, 2);
  large(ram, 0, 0, 0);
  frame(ppu);
  assert.equal(entry(ppu, 0, 0), 2 * 8 + 3);
  assert.equal(entry(ppu, 4, 0), 64 + 1);
  assert.equal(entry(ppu, 8, 0), 64 + 1);
});

test('the flips of cells and sprites', () => {
  const { ram, ppu } = prepare();
  const angle = (x: number, y: number) => (x === 0 && y === 0 ? 7 : 0);
  writeImage(ram, BANK + CHARACTERS + 32, 8, angle);
  writeImage(ram, BANK + LARGE, 32, angle);
  writeCell(ram, BANK + MAP, 10, 1, 1);
  writeCell(ram, BANK + MAP, 20, 1, 1, CELL.FLIP_X | CELL.FLIP_Y);
  large(ram, 0, 300, 100);
  large(ram, 1, 400, 100, { flipX: true, flipY: true });
  frame(ppu);
  assert.equal(entry(ppu, 80, 8), 7);
  assert.equal(entry(ppu, 167, 15), 7);
  assert.equal(entry(ppu, 300, 100), 64 + 7);
  assert.equal(entry(ppu, 431, 131), 64 + 7);
});

test('sprites come in from the top edge and from the left one', () => {
  const { ram, ppu } = prepare();
  large(ram, 0, 1024 - 16, 256 - 16);
  frame(ppu);
  assert.equal(entry(ppu, 15, 15), 64 + 1);
  assert.equal(entry(ppu, 16, 15), 0);
  assert.equal(entry(ppu, 15, 16), 0);
});

test('with Y between 200 and 223 a sprite is not visible and costs no accesses', () => {
  for (const y of [200, 223]) {
    const { ram, ppu } = prepare();
    large(ram, 0, 100, y);
    frame(ppu);
    assert.ok(ppu.spritesOnLine.every((n) => n === 0));
  }
});

test('a new bank takes effect from the next VBlank', () => {
  const { ram, ppu } = prepare();
  ram.fill(1, 2 * BANK + MAP, 2 * BANK + 1);
  writeImage(ram, 2 * BANK + CHARACTERS + 32, 8, () => 5);
  frame(ppu);
  ppu.write(REG.BANK, 2);
  ppu.runFrame();
  assert.equal(entry(ppu, 0, 0), 0);
  ppu.runFrame();
  assert.equal(entry(ppu, 0, 0), 5);
});

test('the palette is written one byte at a time and can be changed on every line', () => {
  const { ppu } = prepare();
  assert.equal(toRgba(0x7fff), WHITE);
  assert.equal(toRgba(0x001f), 0xff0000ff, 'red in the 5 low bits');
  ppu.runFrame((y) => { if (y < 200) writeColors(ppu, 0, [y]); });
  assert.equal(ppu.pixels[10 * 640], toRgba(10));
  assert.equal(ppu.pixels[199 * 640], toRgba(199));
});

test('line and VBlank interrupts, with a 9-bit line', () => {
  const { ppu } = prepare();
  ppu.write(REG.LINE, 260 & 0xff);
  ppu.write(REG.CONTROL, CONTROL.VIDEO | CONTROL.INT_LINE | CONTROL.LINE_BIT8);
  while (!ppu.irq) ppu.runLine();
  assert.equal(ppu.line, 260);
  assert.ok(ppu.read(REG.STATUS) & STATUS.LINE_BIT8);
  assert.equal(ppu.irq, false);
  ppu.write(REG.CONTROL, CONTROL.VIDEO | CONTROL.INT_VBLANK);
  while (!ppu.irq) ppu.runLine();
  assert.equal(ppu.line, 200);
  assert.ok(ppu.read(REG.STATUS) & STATUS.VBLANK);
});

test('with video off the screen is black and only the refresh remains', () => {
  const { ppu } = prepare();
  ppu.write(REG.CONTROL, 0);
  frame(ppu);
  assert.ok(ppu.pixels.every((p) => p === 0xff000000));
  assert.equal(total(ppu, 100), 5);
});

test('the palette is read back one byte at a time and the address advances only when writing', () => {
  const { ppu } = prepare();
  ppu.write(REG.PALETTE, 0xfe);
  ppu.write(REG.PALETTE_DATA, 0x34);
  ppu.write(REG.PALETTE_DATA, 0xd2); // bit 15 does not exist
  assert.equal(ppu.read(REG.PALETTE), 0, 'after 255 it goes back to 0');
  ppu.write(REG.PALETTE, 0xfe);
  assert.deepEqual([ppu.read(REG.PALETTE_DATA), ppu.read(REG.PALETTE_DATA)], [0x34, 0x34]);
  ppu.write(REG.PALETTE, 0xff);
  assert.equal(ppu.read(REG.PALETTE_DATA), 0x52);
  assert.equal(ppu.palette[127], 0x5234);
});

test('a sprite leaves the right edge one column at a time', () => {
  const { ram, ppu } = prepare();
  large(ram, 0, 639, 20);
  large(ram, 1, 640, 60);          // all outside: it does not count
  large(ram, 2, 1024 - 32, 100);   // the last position before coming back in from the left
  large(ram, 3, 1024 - 31, 140);
  frame(ppu);
  assert.deepEqual([entry(ppu, 638, 20), entry(ppu, 639, 20), entry(ppu, 0, 21)], [0, 64 + 1, 0]);
  assert.deepEqual([20, 60, 100, 140].map((y) => ppu.spritesOnLine[y]), [1, 0, 0, 1]);
  assert.deepEqual([entry(ppu, 0, 140), entry(ppu, 1, 140)], [64 + 1, 0]);
});

test('in PAL the frame has 312 lines and is prepared in the last four', () => {
  const { ppu } = prepare();
  assert.equal(ppu.read(REG.STATUS) & STATUS.PAL, 0);
  ppu.runLine();
  ppu.standard = 'PAL';
  assert.deepEqual([ppu.standard, ppu.line], ['PAL', 0]);
  const table: number[] = [];
  const bit8: number[] = [];
  ppu.runFrame((y) => {
    const state = ppu.read(REG.STATUS);
    assert.equal(state & STATUS.PAL, STATUS.PAL);
    assert.equal((state & STATUS.VBLANK) !== 0, y >= 200, `VBlank at line ${y}`);
    assert.equal(ppu.read(REG.LINE), y & 0xff);
    if (state & STATUS.LINE_BIT8) bit8.push(y);
  });
  for (let y = 0; y < 312; y++) if (ppu.usage.table[y]) table.push(y);
  assert.deepEqual(table, [308, 309]);
  assert.equal(ppu.usage.map[310], 40);
  assert.deepEqual([bit8[0], bit8.length], [256, 56]);
});

test('offsets are multiples of 4 and the window wraps around', () => {
  const { ram, ppu } = prepare();
  writeImage(ram, BANK + CHARACTERS + 32, 8, () => 6);
  // The map starts 160 bytes before the end: the second row is at the start of the window.
  ppu.write(REG.MAP, 0x60 | 3);
  ppu.write(REG.MAP + 1, 0xff);
  ram[2 * BANK - 160] = 1;
  writeCell(ram, BANK, 5, 0, 1);
  ram[2 * BANK + 10] = 1; // the following bank must not matter
  frame(ppu);
  assert.equal(entry(ppu, 0, 0), 6);
  assert.deepEqual([entry(ppu, 40, 8), entry(ppu, 0, 8)], [6, 0]);
});

test('without composing the image the chip makes the same accesses and raises the same flags', () => {
  const run = (drawing: boolean) => {
    const { ram, ppu } = prepare();
    ppu.drawing = drawing;
    for (let i = 0; i < 33; i++) large(ram, i, i * 10, 50);
    frame(ppu);
    return { state: ppu.read(REG.STATUS), usage: ppu.usage, image: ppu.pixels.some((p) => p !== 0xff000000) };
  };
  const [withImage, without] = [run(true), run(false)];
  assert.ok(withImage.state & STATUS.COLLISION && withImage.state & STATUS.TOO_MANY_SPRITES);
  assert.equal(without.state, withImage.state);
  assert.deepEqual(without.usage, withImage.usage);
  assert.deepEqual([withImage.image, without.image], [true, false]);
});
