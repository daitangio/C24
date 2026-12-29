// Scrittura in RAM dei formati del chip: pixel, celle, sprite e colori.

import { COLONNE, SPRITE } from './parametri.js';
import { PAROLA0, REG } from './ppu.js';

// Scrive 8 pixel in 3 byte, uno per ciascun bit del colore.
function scriviOtto(ram, indirizzo, colore) {
  let p0 = 0, p1 = 0, p2 = 0;
  for (let k = 0; k < 8; k++) {
    const c = colore(k);
    p0 = (p0 << 1) | (c & 1);
    p1 = (p1 << 1) | ((c >> 1) & 1);
    p2 = (p2 << 1) | ((c >> 2) & 1);
  }
  ram[indirizzo] = p0;
  ram[indirizzo + 1] = p1;
  ram[indirizzo + 2] = p2;
}

// Scrive un carattere o uno sprite; colore(x, y) restituisce un valore da 0 a 7.
export function scriviImmagine(ram, indirizzo, lato, colore) {
  const byteRiga = SPRITE.accessi[lato] * 4;
  for (let y = 0; y < lato; y++) {
    for (let gruppo = 0; gruppo < lato / 8; gruppo++) {
      scriviOtto(ram, indirizzo + y * byteRiga + gruppo * 3, (k) => colore(gruppo * 8 + k, y));
    }
  }
}

export function scriviCella(ram, mappa, colonna, riga, carattere, attributi = 0) {
  const i = mappa + (riga * COLONNE + colonna) * 2;
  ram[i] = carattere;
  ram[i + 1] = attributi;
}

export function scriviSprite(ram, tabella, numero, { x, y, grande = false, flipX = false, flipY = false, palette = 0, immagine }) {
  const i = tabella + numero * SPRITE.byteTabella;
  const parola = (x & 0x3ff)
    | (grande ? PAROLA0.GRANDE : 0)
    | (flipX ? PAROLA0.FLIP_X : 0)
    | (flipY ? PAROLA0.FLIP_Y : 0)
    | (palette << PAROLA0.PALETTE);
  ram[i] = parola;
  ram[i + 1] = parola >> 8;
  ram[i + 2] = y;
  ram[i + 3] = 0;
  ram[i + 4] = immagine;
  ram[i + 5] = immagine >> 8;
}

// Da "#rrggbb" al colore a 15 bit.
export function colore(esadecimale) {
  const n = parseInt(esadecimale.slice(1), 16);
  const cinque = (v) => Math.round((v & 255) * 31 / 255);
  return cinque(n >> 16) | (cinque(n >> 8) << 5) | (cinque(n) << 10);
}

export function scriviColori(ppu, primo, colori) {
  ppu.scrivi(REG.PALETTE, primo * 2);
  for (const c of colori) {
    ppu.scrivi(REG.PALETTE_DATI, c);
    ppu.scrivi(REG.PALETTE_DATI, c >> 8);
  }
}
