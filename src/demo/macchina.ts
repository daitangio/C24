// Quanto basta della macchina per provare il chip senza CPU: RAM, chip video e
// una finestra video nel banco $01.

import { PPU, REG, CONTROLLO } from '../chip/ppu.ts';
import { scriviCella, scriviSprite, scriviImmagine, type Disegno, type Sprite } from '../chip/grafica.ts';
import type { Lato } from '../chip/parametri.ts';
import { espandiFont, codice } from '../rom/font.ts';

export const FINESTRA = 0x10000;
export const MAPPA = 0x0000;
export const CARATTERI = 0x1000;
export const TABELLA = 0x3000;
export const IMMAGINI = 0x3400;

export class Macchina {
  readonly ram = new Uint8Array(1 << 20);
  readonly ppu = new PPU(this.ram);
  // Prima zona libera della finestra, per le immagini.
  private libera = IMMAGINI;

  constructor() {
    this.azzera();
  }

  azzera(): void {
    const { ram, ppu } = this;
    ram.fill(0, FINESTRA, FINESTRA + 0x10000);
    espandiFont(ram, FINESTRA + CARATTERI);
    this.libera = IMMAGINI;
    this.riempi(0, 0, 80, 25, ' ');
    for (let i = 0; i < 128; i++) this.nascondi(i);
    ppu.scrivi(REG.BANCO, FINESTRA >> 16);
    for (const [r, v] of [[REG.MAPPA, MAPPA], [REG.CARATTERI, CARATTERI], [REG.SPRITE, TABELLA]] as const) {
      ppu.scrivi(r, v);
      ppu.scrivi(r + 1, v >> 8);
    }
    ppu.scrivi(REG.CONTROLLO, CONTROLLO.VIDEO | CONTROLLO.SPRITE);
  }

  cella(colonna: number, riga: number, carattere: number, attributi = 0): void {
    scriviCella(this.ram, FINESTRA + MAPPA, colonna, riga, carattere, attributi);
  }

  scrivi(colonna: number, riga: number, testo: string, attributi = 0): void {
    [...testo].forEach((l, i) => this.cella(colonna + i, riga, codice(l), attributi));
  }

  riempi(colonna: number, riga: number, larghezza: number, altezza: number, lettera: string, attributi = 0): void {
    for (let r = 0; r < altezza; r++) this.scrivi(colonna, riga + r, lettera.repeat(larghezza), attributi);
  }

  // Definisce un carattere e ne restituisce il codice.
  carattere(numero: number, colore: Disegno): number {
    scriviImmagine(this.ram, FINESTRA + CARATTERI + numero * 32, 8, colore);
    return numero;
  }

  // Mette un'immagine nella finestra e ne restituisce l'offset.
  immagine(lato: Lato, colore: Disegno): number {
    const offset = this.libera;
    scriviImmagine(this.ram, FINESTRA + offset, lato, colore);
    this.libera += lato === 32 ? 384 : 32;
    return offset;
  }

  metti(numero: number, sprite: Sprite): void { scriviSprite(this.ram, FINESTRA + TABELLA, numero, sprite); }
  nascondi(numero: number): void { this.metti(numero, { x: 0, y: 200, immagine: IMMAGINI }); }
}
