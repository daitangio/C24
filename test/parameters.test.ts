import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/chip/parameters.ts';

test('each line offers 182 accesses, 92 of them for sprites', () => {
  assert.equal(P.ACCESSES_PER_LINE, 182);
  assert.equal(P.SPRITE_ACCESSES, 92);
});

test('30 sprites of 32×32 and 2 of 8×8 fill the line exactly', () => {
  const { accesses, perLine } = P.SPRITE;
  assert.equal(30 * accesses[32] + 2 * accesses[8], P.SPRITE_ACCESSES);
  assert.equal(30 + 2, perLine);
  assert.ok(31 * accesses[32] > P.SPRITE_ACCESSES);
});

test('the map is read ahead in 8 lines', () => {
  assert.equal(P.MAP_ACCESSES * 8 * P.BYTES_PER_ACCESS, P.COLUMNS * 2);
});

test('136 images of 32×32 fit in the 64 KB window', () => {
  const isFree =
    P.WINDOW - P.MAP_BYTES - P.CHARACTER_BYTES - P.SPRITE_TABLE_BYTES;
  assert.equal(isFree, 52576);
  assert.equal(Math.floor(isFree / P.SPRITE.imageBytes[32]), 136);
});

test('at least 10,650 accesses are left in the NTSC VBlank', () => {
  const total = (P.LINES.NTSC - P.HEIGHT) * P.ACCESSES_PER_LINE;
  const table = P.SPRITE_TABLE_BYTES / P.BYTES_PER_ACCESS;
  const refresh = (P.LINES.NTSC - P.HEIGHT) * P.REFRESH_ACCESSES;
  const firstRow = (P.COLUMNS * 2) / P.BYTES_PER_ACCESS;
  assert.equal(total - table - refresh - firstRow - P.SPRITE_ACCESSES, 10650);
});
