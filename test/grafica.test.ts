import test from 'node:test';
import assert from 'node:assert/strict';
import { colore, scriviCella, scriviImmagine, scriviSprite } from '../src/chip/grafica.ts';
import { inRgba } from '../src/chip/ppu.ts';

test('colori: da #rrggbb a 15 bit e da 15 bit allo schermo', () => {
  // Rosso nei 5 bit bassi, poi verde e blu.
  const attesi: [string, number, number][] = [
    ['#000000', 0, 0xff000000], ['#ffffff', 0x7fff, 0xffffffff], ['#ff0000', 0x001f, 0xff0000ff],
    ['#00ff00', 0x03e0, 0xff00ff00], ['#0000ff', 0x7c00, 0xffff0000],
    ['#848484', 16 * 0x421, 0xff848484], // 16 su 31 torna a 132, cioè $84
  ];
  for (const [testo, quindici, rgba] of attesi) {
    assert.equal(colore(testo), quindici, testo);
    assert.equal(inRgba(quindici), rgba, testo);
  }
});

test('un pixel occupa tre bit, in tre byte per ogni gruppo di otto', () => {
  const ram = new Uint8Array(0x400).fill(0xaa);
  scriviImmagine(ram, 0x100, 8, (x, y) => (y === 0 ? x : y === 7 ? 4 : 0));
  assert.deepEqual([...ram.subarray(0x100, 0x103)], [0b01010101, 0b00110011, 0b00001111]);
  assert.equal(ram[0x103], 0xaa, 'il quarto byte di ogni riga resta libero');
  assert.deepEqual([...ram.subarray(0x104, 0x107)], [0, 0, 0]);
  assert.deepEqual([...ram.subarray(0x11c, 0x120)], [0, 0, 0xff, 0xaa]);
  assert.equal(ram[0x120], 0xaa, 'un 8×8 occupa 32 byte');

  ram.fill(0xaa);
  scriviImmagine(ram, 0, 32, (x, y) => (y === 1 && x === 31 ? 1 : 0));
  assert.deepEqual([...ram.subarray(12, 24)], [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0], 'la seconda riga comincia dopo 12 byte');
  assert.deepEqual([ram[383], ram[384]], [0, 0xaa], 'un 32×32 occupa 384 byte');
});

test('celle e sprite hanno il formato delle specifiche', () => {
  const ram = new Uint8Array(0x2000);
  scriviCella(ram, 0x1000, 79, 24, 0x41, 0x25);
  assert.deepEqual([...ram.subarray(0x1000 + 3998, 0x1000 + 4001)], [0x41, 0x25, 0], 'l\'ultima cella chiude i 4.000 byte');
  scriviSprite(ram, 0, 127, { x: 0x2a5, y: 0x5b, immagine: 0x8abc, flipX: true, palette: 5 });
  // X nei bit 0-9, dimensione 10, flip 11 e 12, palette 13-15.
  assert.deepEqual([...ram.subarray(762, 768)], [0xa5, 0b1010_1010, 0x5b, 0, 0xbc, 0x8a]);
  scriviSprite(ram, 0, 0, { x: 0x7ff, y: 0, immagine: 0, grande: true, flipY: true });
  assert.deepEqual([...ram.subarray(0, 2)], [0xff, 0b0001_0111], 'una X troppo grande non tocca gli altri campi');
});
