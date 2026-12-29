// Quanto basta della macchina per provare il chip senza CPU: RAM, chip video e
// una finestra video nel banco $01.

import { PPU, REG, CONTROLLO } from '../chip/ppu.js';
import { scriviCella, scriviSprite, scriviImmagine } from '../chip/grafica.js';
import { espandiFont, codice } from '../rom/font.js';

export const FINESTRA = 0x10000;
export const MAPPA = 0x0000;
export const CARATTERI = 0x1000;
export const TABELLA = 0x3000;
export const IMMAGINI = 0x3400;

export class Macchina {
  constructor() {
    this.ram = new Uint8Array(1 << 20);
    this.ppu = new PPU(this.ram);
    this.sprite = true;
    this.azzera();
  }

  azzera() {
    const { ram, ppu } = this;
    ram.fill(0, FINESTRA, FINESTRA + 0x10000);
    espandiFont(ram, FINESTRA + CARATTERI);
    this.libera = IMMAGINI;
    this.riempi(0, 0, 80, 25, ' ');
    for (let i = 0; i < 128; i++) this.nascondi(i);
    ppu.scrivi(REG.BANCO, FINESTRA >> 16);
    for (const [r, v] of [[REG.MAPPA, MAPPA], [REG.CARATTERI, CARATTERI], [REG.SPRITE, TABELLA]]) {
      ppu.scrivi(r, v);
      ppu.scrivi(r + 1, v >> 8);
    }
    this.controllo();
  }

  controllo() {
    this.ppu.scrivi(REG.CONTROLLO, CONTROLLO.VIDEO | (this.sprite ? CONTROLLO.SPRITE : 0));
  }

  cella(colonna, riga, carattere, attributi) {
    scriviCella(this.ram, FINESTRA + MAPPA, colonna, riga, carattere, attributi);
  }

  scrivi(colonna, riga, testo, attributi = 0) {
    [...testo].forEach((l, i) => this.cella(colonna + i, riga, codice(l), attributi));
  }

  riempi(colonna, riga, larghezza, altezza, lettera, attributi = 0) {
    for (let r = 0; r < altezza; r++) this.scrivi(colonna, riga + r, lettera.repeat(larghezza), attributi);
  }

  // Definisce un carattere e ne restituisce il codice.
  carattere(numero, colore) {
    scriviImmagine(this.ram, FINESTRA + CARATTERI + numero * 32, 8, colore);
    return numero;
  }

  // Mette un'immagine nella prima zona libera della finestra.
  immagine(lato, colore) {
    const offset = this.libera;
    scriviImmagine(this.ram, FINESTRA + offset, lato, colore);
    this.libera += lato === 32 ? 384 : 32;
    return offset;
  }

  metti(numero, sprite) { scriviSprite(this.ram, FINESTRA + TABELLA, numero, sprite); }
  nascondi(numero) { this.metti(numero, { x: 0, y: 200, immagine: IMMAGINI }); }
}
