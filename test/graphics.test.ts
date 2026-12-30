import test from 'node:test';
import assert from 'node:assert/strict';
import { color, writeCell, writeImage, writeSprite } from '../src/chip/graphics.ts';
import { toRgba } from '../src/chip/ppu.ts';

test('colors: from #rrggbb to 15 bits and from 15 bits to the screen', () => {
  // Red in the 5 low bits, then green and blue.
  const expected: [string, number, number][] = [
    ['#000000', 0, 0xff000000], ['#ffffff', 0x7fff, 0xffffffff], ['#ff0000', 0x001f, 0xff0000ff],
    ['#00ff00', 0x03e0, 0xff00ff00], ['#0000ff', 0x7c00, 0xffff0000],
    ['#848484', 16 * 0x421, 0xff848484], // 16 out of 31 becomes 132 again, that is $84
  ];
  for (const [text, fifteen, rgba] of expected) {
    assert.equal(color(text), fifteen, text);
    assert.equal(toRgba(fifteen), rgba, text);
  }
});

test('a pixel takes three bits, in three bytes for each group of eight', () => {
  const ram = new Uint8Array(0x400).fill(0xaa);
  writeImage(ram, 0x100, 8, (x, y) => (y === 0 ? x : y === 7 ? 4 : 0));
  assert.deepEqual([...ram.subarray(0x100, 0x103)], [0b01010101, 0b00110011, 0b00001111]);
  assert.equal(ram[0x103], 0xaa, 'the fourth byte of each row stays free');
  assert.deepEqual([...ram.subarray(0x104, 0x107)], [0, 0, 0]);
  assert.deepEqual([...ram.subarray(0x11c, 0x120)], [0, 0, 0xff, 0xaa]);
  assert.equal(ram[0x120], 0xaa, 'an 8×8 takes 32 bytes');

  ram.fill(0xaa);
  writeImage(ram, 0, 32, (x, y) => (y === 1 && x === 31 ? 1 : 0));
  assert.deepEqual([...ram.subarray(12, 24)], [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0], 'the second row starts after 12 bytes');
  assert.deepEqual([ram[383], ram[384]], [0, 0xaa], 'a 32×32 takes 384 bytes');
});

test('cells and sprites have the format of the specification', () => {
  const ram = new Uint8Array(0x2000);
  writeCell(ram, 0x1000, 79, 24, 0x41, 0x25);
  assert.deepEqual([...ram.subarray(0x1000 + 3998, 0x1000 + 4001)], [0x41, 0x25, 0], 'the last cell closes the 4,000 bytes');
  writeSprite(ram, 0, 127, { x: 0x2a5, y: 0x5b, image: 0x8abc, flipX: true, palette: 5 });
  // X in bits 0-9, size 10, flips 11 and 12, palette 13-15.
  assert.deepEqual([...ram.subarray(762, 768)], [0xa5, 0b1010_1010, 0x5b, 0, 0xbc, 0x8a]);
  writeSprite(ram, 0, 0, { x: 0x7ff, y: 0, image: 0, large: true, flipY: true });
  assert.deepEqual([...ram.subarray(0, 2)], [0xff, 0b0001_0111], 'an X that is too large does not touch the other fields');
});
