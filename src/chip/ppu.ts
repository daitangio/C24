// PPU ridotta: il chip video del C24, emulato una linea per volta.
//
// All'inizio di una linea il chip aggiorna lo stato e chiede gli interrupt. La
// CPU ha poi 182 cicli per cambiare registri e memoria; infine eseguiLinea()
// disegna la linea, legge in anticipo la riga di testo successiva e carica gli
// sprite della linea seguente, contando ogni accesso alla RAM.

import {
  LARGHEZZA, ALTEZZA, COLONNE, RIGHE, LINEE,
  ACCESSI_MAPPA, ACCESSI_CARATTERI, ACCESSI_REFRESH, ACCESSI_SPRITE,
  BYTE_PER_ACCESSO, BYTE_TABELLA_SPRITE, SPRITE, type Lato, type Standard,
} from './parametri.ts';

export const REG = {
  CONTROLLO: 0x0, STATO: 0x1, LINEA: 0x2, BANCO: 0x3,
  MAPPA: 0x4, CARATTERI: 0x6, SPRITE: 0x8,
  PALETTE: 0xa, PALETTE_DATI: 0xb,
} as const;

// Campi nell'ordine della tabella dei registri, a partire dal bit 0.
export const CONTROLLO = {
  VIDEO: 1, SPRITE: 2, INT_VBLANK: 4, INT_LINEA: 8, LINEA_BIT8: 16,
} as const;
export const STATO = {
  VBLANK: 1, TROPPI_SPRITE: 2, COLLISIONE: 4, PAL: 8, LINEA_BIT8: 16,
} as const;

// Byte alto della cella di testo e bit alti della parola 0 di uno sprite.
export const CELLA = { FLIP_X: 8, FLIP_Y: 16, PRIORITA: 32 } as const;
export const PAROLA0 = { GRANDE: 1 << 10, FLIP_X: 1 << 11, FLIP_Y: 1 << 12, PALETTE: 13 } as const;

const NERO = 0xff000000;
const BYTE_RIGA_MAPPA = COLONNE * 2;
const BYTE_MAPPA_PER_LINEA = ACCESSI_MAPPA * BYTE_PER_ACCESSO;
const PALETTE_SPRITE = 64;

export type Uso = 'refresh' | 'mappa' | 'caratteri' | 'sprite' | 'tabella';

const conta = () => new Uint8Array(LINEE.PAL);

export class PPU {
  readonly reg = new Uint8Array(12);
  readonly palette = new Uint16Array(128);
  readonly rgba = new Uint32Array(128).fill(NERO);
  readonly pixel = new Uint32Array(LARGHEZZA * ALTEZZA).fill(NERO);

  // Se è falso il chip lavora come sempre ma non compone l'immagine, e quindi non vede
  // le collisioni. Serve per far correre il computer mentre aspetta il nastro.
  disegna = true;
  linea = 0;
  quadri = 0;
  linee = LINEE.NTSC;
  collisione = false;

  // Uso della memoria nell'ultimo quadro, linea per linea. Gli sprite sono
  // contati nella linea in cui il chip li carica.
  readonly uso: Record<Uso, Uint8Array> = {
    refresh: conta(), mappa: conta(), caratteri: conta(), sprite: conta(), tabella: conta(),
  };
  // Sprite caricati e saltati, indicizzati per linea visibile.
  readonly spriteLinea = new Uint8Array(ALTEZZA);
  readonly saltatiLinea = new Uint8Array(ALTEZZA);

  private readonly ram: Uint8Array;
  private readonly maschera: number;
  private readonly tabella = new Uint8Array(BYTE_TABELLA_SPRITE);
  private readonly righe = [new Uint8Array(BYTE_RIGA_MAPPA), new Uint8Array(BYTE_RIGA_MAPPA)];
  private readonly bufferSprite = [new Uint8Array(LARGHEZZA), new Uint8Array(LARGHEZZA)];
  private nomeStandard: Standard = 'NTSC';
  private lineaInterrupt = 0;
  private base = 0;
  private vblank = false;
  private troppiSprite = false;
  private richiestaVBlank = false;
  private richiestaLinea = false;

  // La dimensione della RAM deve essere una potenza di 2.
  constructor(ram: Uint8Array, { standard = 'NTSC' }: { standard?: Standard } = {}) {
    this.ram = ram;
    this.maschera = ram.length - 1;
    this.standard = standard;
  }

  set standard(nome: Standard) {
    this.nomeStandard = nome;
    this.linee = LINEE[nome];
    this.linea = 0;
    for (const uso of Object.values(this.uso)) uso.fill(0);
  }

  get standard(): Standard { return this.nomeStandard; }

  get irq(): boolean {
    const c = this.reg[REG.CONTROLLO];
    return (this.richiestaVBlank && (c & CONTROLLO.INT_VBLANK) !== 0)
      || (this.richiestaLinea && (c & CONTROLLO.INT_LINEA) !== 0);
  }

  leggi(registro: number): number {
    switch (registro) {
      case REG.STATO: {
        const valore = (this.vblank ? STATO.VBLANK : 0)
          | (this.troppiSprite ? STATO.TROPPI_SPRITE : 0)
          | (this.collisione ? STATO.COLLISIONE : 0)
          | (this.nomeStandard === 'PAL' ? STATO.PAL : 0)
          | (this.linea > 255 ? STATO.LINEA_BIT8 : 0);
        // La lettura azzera i flag e le richieste di interrupt.
        this.troppiSprite = this.collisione = false;
        this.richiestaVBlank = this.richiestaLinea = false;
        return valore;
      }
      case REG.LINEA: return this.linea & 0xff;
      case REG.PALETTE_DATI: {
        const indirizzo = this.reg[REG.PALETTE];
        const colore = this.palette[indirizzo >> 1];
        return indirizzo & 1 ? colore >> 8 : colore & 0xff;
      }
      default: return this.reg[registro];
    }
  }

  scrivi(registro: number, valore: number): void {
    valore &= 0xff;
    switch (registro) {
      case REG.STATO: return;
      case REG.LINEA:
        this.lineaInterrupt = (this.lineaInterrupt & 0x100) | valore;
        return;
      case REG.CONTROLLO:
        this.lineaInterrupt = (this.lineaInterrupt & 0xff)
          | (valore & CONTROLLO.LINEA_BIT8 ? 0x100 : 0);
        this.reg[registro] = valore;
        return;
      case REG.PALETTE_DATI: {
        const indirizzo = this.reg[REG.PALETTE];
        const i = indirizzo >> 1;
        this.palette[i] = indirizzo & 1
          ? (this.palette[i] & 0x00ff) | ((valore & 0x7f) << 8)
          : (this.palette[i] & 0xff00) | valore;
        this.rgba[i] = inRgba(this.palette[i]);
        this.reg[REG.PALETTE] = indirizzo + 1;
        return;
      }
      default: this.reg[registro] = valore;
    }
  }

  private offset(registro: number): number {
    return (this.reg[registro] | (this.reg[registro + 1] << 8)) & 0xfffc;
  }

  // Indirizzo in RAM di un byte della finestra da 64 KB.
  private indirizzo(offset: number): number {
    return (this.base | (offset & 0xffff)) & this.maschera;
  }

  eseguiLinea(): void {
    const y = this.linea;
    const acceso = (this.reg[REG.CONTROLLO] & CONTROLLO.VIDEO) !== 0;
    const { uso } = this;
    uso.refresh[y] = ACCESSI_REFRESH;
    uso.mappa[y] = uso.caratteri[y] = uso.sprite[y] = uso.tabella[y] = 0;

    if (acceso) {
      if (y < ALTEZZA) {
        if (this.disegna) this.disegnaLinea(y);
        uso.caratteri[y] = ACCESSI_CARATTERI;
        const riga = (y >> 3) + 1;
        if (riga < RIGHE) {
          this.leggiMappa(riga, (y & 7) * BYTE_MAPPA_PER_LINEA, BYTE_MAPPA_PER_LINEA);
          uso.mappa[y] = ACCESSI_MAPPA;
        }
      } else {
        // Le ultime 4 linee di VBlank preparano il quadro: 2 per la tabella
        // sprite, 1 per la prima riga di testo, 1 per gli sprite della linea 0.
        const mancano = this.linee - y;
        if (mancano === 4 || mancano === 3) {
          const meta = BYTE_TABELLA_SPRITE / 2;
          this.copiaTabella(mancano === 4 ? 0 : meta, meta);
          uso.tabella[y] = meta / BYTE_PER_ACCESSO;
        } else if (mancano === 2) {
          this.leggiMappa(0, 0, BYTE_RIGA_MAPPA);
          uso.mappa[y] = BYTE_RIGA_MAPPA / BYTE_PER_ACCESSO;
        }
      }
      const prossima = (y + 1) % this.linee;
      if (prossima < ALTEZZA) uso.sprite[y] = this.caricaSprite(prossima);
    } else if (y < ALTEZZA) {
      this.pixel.fill(NERO, y * LARGHEZZA, (y + 1) * LARGHEZZA);
    }

    this.iniziaLinea((y + 1) % this.linee);
  }

  private iniziaLinea(y: number): void {
    this.linea = y;
    if (y === 0) {
      this.vblank = false;
      this.quadri++;
    }
    if (y === ALTEZZA) {
      this.vblank = this.richiestaVBlank = true;
      this.base = this.reg[REG.BANCO] << 16;
    }
    if (y === this.lineaInterrupt) this.richiestaLinea = true;
  }

  // Esegue un quadro intero, da linea 0. La funzione facoltativa fa la parte
  // della CPU: viene chiamata prima di ogni linea.
  eseguiQuadro(primaDellaLinea?: (y: number) => void): void {
    do {
      primaDellaLinea?.(this.linea);
      this.eseguiLinea();
    } while (this.linea !== 0);
  }

  private leggiMappa(riga: number, da: number, byte: number): void {
    const buffer = this.righe[riga & 1];
    const inizio = this.offset(REG.MAPPA) + riga * BYTE_RIGA_MAPPA + da;
    for (let i = 0; i < byte; i++) buffer[da + i] = this.ram[this.indirizzo(inizio + i)];
  }

  private copiaTabella(da: number, byte: number): void {
    const inizio = this.offset(REG.SPRITE) + da;
    for (let i = 0; i < byte; i++) this.tabella[da + i] = this.ram[this.indirizzo(inizio + i)];
  }

  // Carica nel buffer gli sprite della linea indicata e restituisce gli accessi.
  private caricaSprite(y: number): number {
    const buffer = this.bufferSprite[y & 1].fill(0);
    this.spriteLinea[y] = this.saltatiLinea[y] = 0;
    if (!(this.reg[REG.CONTROLLO] & CONTROLLO.SPRITE)) return 0;

    const { tabella, ram } = this;
    let accessi = 0;
    let trovati = 0;
    for (let i = 0; i < BYTE_TABELLA_SPRITE; i += SPRITE.byteTabella) {
      const parola = tabella[i] | (tabella[i + 1] << 8);
      const lato: Lato = parola & PAROLA0.GRANDE ? 32 : 8;
      let riga = (y - tabella[i + 2]) & 0xff;
      if (riga >= lato) continue;
      const x = parola & 0x3ff;
      if (x >= LARGHEZZA && x + lato <= 1024) continue;

      const costo = SPRITE.accessi[lato];
      if (trovati === SPRITE.perLinea || accessi + costo > ACCESSI_SPRITE) {
        this.troppiSprite = true;
        this.saltatiLinea[y]++;
        continue;
      }
      trovati++;
      accessi += costo;

      if (parola & PAROLA0.FLIP_Y) riga = lato - 1 - riga;
      const flip = (parola & PAROLA0.FLIP_X) !== 0;
      const palette = (parola >> PAROLA0.PALETTE) << 3;
      const immagine = (tabella[i + 4] | (tabella[i + 5] << 8)) & 0xfffc;
      const dati = immagine + riga * costo * BYTE_PER_ACCESSO;
      for (let gruppo = 0; gruppo < lato / 8; gruppo++) {
        const p0 = ram[this.indirizzo(dati + gruppo * 3)];
        const p1 = ram[this.indirizzo(dati + gruppo * 3 + 1)];
        const p2 = ram[this.indirizzo(dati + gruppo * 3 + 2)];
        if (!(p0 | p1 | p2)) continue;
        for (let k = 0; k < 8; k++) {
          const bit = 7 - k;
          const colore = ((p0 >> bit) & 1) | (((p1 >> bit) & 1) << 1) | (((p2 >> bit) & 1) << 2);
          if (!colore) continue;
          const dentro = gruppo * 8 + k;
          const px = (x + (flip ? lato - 1 - dentro : dentro)) & 0x3ff;
          if (px >= LARGHEZZA) continue;
          // Vince lo sprite con il numero più basso, che è già nel buffer.
          if (buffer[px]) this.collisione = true;
          else buffer[px] = palette | colore;
        }
      }
    }
    this.spriteLinea[y] = trovati;
    return accessi;
  }

  private disegnaLinea(y: number): void {
    const { ram, rgba, pixel } = this;
    const celle = this.righe[(y >> 3) & 1];
    const sprite = this.bufferSprite[y & 1];
    const caratteri = this.offset(REG.CARATTERI);
    let uscita = y * LARGHEZZA;
    let x = 0;
    for (let c = 0; c < BYTE_RIGA_MAPPA; c += 2) {
      const attributi = celle[c + 1];
      const palette = (attributi & 7) << 3;
      const riga = attributi & CELLA.FLIP_Y ? 7 - (y & 7) : y & 7;
      const dati = caratteri + celle[c] * 32 + riga * 4;
      const p0 = ram[this.indirizzo(dati)];
      const p1 = ram[this.indirizzo(dati + 1)];
      const p2 = ram[this.indirizzo(dati + 2)];
      const flip = attributi & CELLA.FLIP_X;
      const davanti = attributi & CELLA.PRIORITA;
      for (let k = 0; k < 8; k++) {
        const bit = flip ? k : 7 - k;
        const colore = ((p0 >> bit) & 1) | (((p1 >> bit) & 1) << 1) | (((p2 >> bit) & 1) << 2);
        const s = sprite[x++];
        // Il colore 0 del testo è sfondo: non copre mai gli sprite.
        pixel[uscita++] = s && !(davanti && colore)
          ? rgba[PALETTE_SPRITE + s]
          : rgba[palette | colore];
      }
    }
  }
}

// Da 15 bit (0bbbbbgggggrrrrr, come nella S-PPU) a RGBA in ordine little endian.
export function inRgba(colore: number): number {
  const otto = (v: number) => (v << 3) | (v >> 2);
  const r = otto(colore & 31);
  const g = otto((colore >> 5) & 31);
  const b = otto((colore >> 10) & 31);
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}
