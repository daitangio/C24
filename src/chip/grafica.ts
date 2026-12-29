// Scrittura in RAM dei formati del chip: pixel, celle, sprite e colori.

import { COLONNE, SPRITE, type Lato } from './parametri.ts';
import { PAROLA0, REG, type PPU } from './ppu.ts';

// Colore di un pixel, da 0 a 7.
export type Disegno = (x: number, y: number) => number;

// Scrive 8 pixel in 3 byte, uno per ciascun bit del colore.
function scriviOtto(ram: Uint8Array, indirizzo: number, colore: (k: number) => number): void {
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

// Scrive un carattere o uno sprite.
export function scriviImmagine(ram: Uint8Array, indirizzo: number, lato: Lato, colore: Disegno): void {
  const byteRiga = SPRITE.accessi[lato] * 4;
  for (let y = 0; y < lato; y++) {
    for (let gruppo = 0; gruppo < lato / 8; gruppo++) {
      scriviOtto(ram, indirizzo + y * byteRiga + gruppo * 3, (k) => colore(gruppo * 8 + k, y));
    }
  }
}

export function scriviCella(ram: Uint8Array, mappa: number, colonna: number, riga: number, carattere: number, attributi = 0): void {
  const i = mappa + (riga * COLONNE + colonna) * 2;
  ram[i] = carattere;
  ram[i + 1] = attributi;
}

export interface Sprite {
  x: number;
  y: number;
  // Offset nella finestra, multiplo di 4.
  immagine: number;
  grande?: boolean;
  flipX?: boolean;
  flipY?: boolean;
  palette?: number;
}

export function scriviSprite(ram: Uint8Array, tabella: number, numero: number, sprite: Sprite): void {
  const { x, y, immagine, grande = false, flipX = false, flipY = false, palette = 0 } = sprite;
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
export function colore(esadecimale: string): number {
  const n = parseInt(esadecimale.slice(1), 16);
  const cinque = (v: number) => Math.round((v & 255) * 31 / 255);
  return cinque(n >> 16) | (cinque(n >> 8) << 5) | (cinque(n) << 10);
}

export function scriviColori(ppu: PPU, primo: number, colori: Iterable<number>): void {
  ppu.scrivi(REG.PALETTE, primo * 2);
  for (const c of colori) {
    ppu.scrivi(REG.PALETTE_DATI, c);
    ppu.scrivi(REG.PALETTE_DATI, c >> 8);
  }
}
