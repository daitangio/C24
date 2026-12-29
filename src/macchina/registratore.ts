// Il registratore C2N collegato alla porta nastro, visto dal computer: motore, scrittura,
// lettura e il contatto che dice se un tasto è premuto.
//
// Il nastro gira solo con un tasto giù e il motore acceso, come nell'originale. Un fronte
// in salita della linea di scrittura comincia un impulso; in lettura lo stesso punto
// arriva alla CIA come un fronte in discesa.

import { CLOCK_TAP, type Impulsi } from './nastro.ts';

export type TastoNastro = 'PLAY' | 'REC' | 'INDIETRO' | 'AVANTI';

const VELOCE = 25;                        // riavvolgimento rispetto alla lettura
export const DURATA = 30 * 60 * CLOCK_TAP; // un lato di una C60

export class Registratore {
  // REC scrive, quindi vuol dire REC e PLAY insieme. I tasti si alzano da soli in fondo e,
  // per INDIETRO, all'inizio.
  tasto: TastoNastro | null = null;
  // Il computer sta scrivendo ma REC non è premuto: il programma va perso.
  scritturaPersa = false;

  private impulsi: Impulsi = [];
  private indice = 0;                     // prossimo impulso
  private resto = 0;                      // quanto manca alla sua fine
  private posizione = 0;                  // tempo dall'inizio
  private motore = false;
  private scrittura = false;
  // Impulsi appena incisi, al posto di quelli da "indice" in poi, e tempo dall'ultimo.
  private nuovi: Impulsi = [];
  private daUltimo = 0;
  // Cambiando tasto, quello di prima si alza e il contatto si apre per un momento.
  private prossimo: TastoNastro | null = null;
  private attesa = 0;
  private readonly passo: number;
  private readonly fronte: () => void;

  // La frequenza è quella con cui si chiama clock(); fronte() è la linea di lettura.
  constructor(frequenza: number, fronte: () => void) {
    this.passo = CLOCK_TAP / frequenza;
    this.fronte = fronte;
  }

  get tastoGiu(): boolean { return this.tasto !== null; }
  get gira(): boolean { return this.motore && this.tasto !== null; }
  // Tempo dall'inizio del nastro, in secondi di lettura.
  get secondi(): number { return this.posizione / CLOCK_TAP; }
  // C'è un'incisione che "estrai" non ha ancora unito al nastro.
  get inciso(): boolean { return this.nuovi.length > 0; }
  get vuoto(): boolean { return this.impulsi.length === 0 && this.nuovi.length === 0; }

  // Mette un nastro, dall'inizio. I tasti si alzano, come aprendo lo sportello.
  inserisci(impulsi: Impulsi): void {
    this.tasto = this.prossimo = null;
    this.nuovi = [];
    this.daUltimo = 0;
    this.impulsi = impulsi;
    this.scritturaPersa = false;
    this.riavvolgi();
  }

  // Il contenuto di tutto il nastro.
  estrai(): Impulsi {
    this.finisciIncisione();
    return this.impulsi;
  }

  riavvolgi(): void {
    this.finisciIncisione();
    this.indice = this.posizione = 0;
    this.resto = this.impulsi[0] ?? Infinity;
  }

  // Porta il nastro a un certo punto, a tasti alzati.
  vaiA(secondi: number): void {
    this.ferma();
    this.riavvolgi();
    this.avanza(secondi * CLOCK_TAP, false);
  }

  premi(tasto: TastoNastro): void {
    const cambia = this.tasto !== null;
    this.ferma();
    this.scritturaPersa = false;
    if (cambia) {
      this.prossimo = tasto;
      this.attesa = CLOCK_TAP / 10;
    } else {
      this.tasto = tasto;
    }
  }

  ferma(): void {
    this.finisciIncisione();
    this.tasto = this.prossimo = null;
  }

  // Linee in arrivo dal computer.
  linee(motore: boolean, scrittura: boolean): void {
    this.motore = motore;
    if (scrittura && !this.scrittura && this.gira) {
      if (this.tasto === 'REC') {
        this.nuovi.push(this.daUltimo);
        this.daUltimo = 0;
      } else {
        this.scritturaPersa = true;
      }
    }
    this.scrittura = scrittura;
  }

  clock(): void {
    if (this.prossimo !== null && (this.attesa -= this.passo) <= 0) {
      this.tasto = this.prossimo;
      this.prossimo = null;
    }
    if (!this.motore || this.tasto === null) return;
    const { passo } = this;
    switch (this.tasto) {
      case 'PLAY':
        this.avanza(passo, true);
        break;
      case 'REC':
        this.posizione += passo;
        this.daUltimo += passo;
        break;
      case 'AVANTI':
        this.avanza(passo * VELOCE, false);
        break;
      case 'INDIETRO':
        this.indietreggia(passo * VELOCE);
        if (this.posizione <= 0) this.ferma();
        return;
    }
    if (this.posizione >= DURATA) this.ferma();
  }

  private avanza(tempo: number, legge: boolean): void {
    this.posizione += tempo;
    this.resto -= tempo;
    while (this.resto <= 0) {
      if (legge) this.fronte();
      this.indice++;
      this.resto += this.impulsi[this.indice] ?? Infinity;
    }
  }

  private indietreggia(tempo: number): void {
    this.posizione = Math.max(0, this.posizione - tempo);
    if (this.resto === Infinity) {
      // Oltre l'ultimo impulso c'è solo nastro vuoto.
      const fine = this.impulsi.reduce((s, d) => s + d, 0);
      if (this.posizione >= fine || this.indice === 0) return;
      this.indice = this.impulsi.length - 1;
      this.resto = fine - this.posizione;
    } else {
      this.resto += tempo;
    }
    while (this.indice > 0 && this.resto > this.impulsi[this.indice]) {
      this.resto -= this.impulsi[this.indice];
      this.indice--;
    }
  }

  // Sostituisce il tratto di nastro coperto dall'incisione, dal punto in cui è cominciata.
  private finisciIncisione(): void {
    if (this.tasto !== 'REC' || (this.nuovi.length === 0 && this.daUltimo === 0)) return;
    const { impulsi, nuovi, indice } = this;
    const primaDi = (impulsi[indice] ?? 0) - (this.resto === Infinity ? 0 : this.resto);
    let coperto = nuovi.reduce((s, d) => s + d, 0) + this.daUltimo - (this.resto === Infinity ? 0 : this.resto);
    let dopo = indice + 1;
    while (dopo < impulsi.length && coperto > 0) coperto -= impulsi[dopo++];
    if (nuovi.length > 0) {
      nuovi[0] += primaDi;
      const testa = impulsi.slice(0, indice);
      // Dopo l'ultimo impulso inciso resta un tratto muto fino a quello vecchio seguente.
      const muto = this.daUltimo + Math.max(0, -coperto);
      this.impulsi = [...testa, ...nuovi, ...(dopo < impulsi.length ? [muto, ...impulsi.slice(dopo)] : [])];
      this.indice = testa.length + nuovi.length;
    } else {
      this.indice = Math.min(dopo, impulsi.length);
    }
    this.resto = this.impulsi[this.indice] === undefined ? Infinity : Math.max(1, -coperto);
    this.nuovi = [];
    this.daUltimo = 0;
  }
}
