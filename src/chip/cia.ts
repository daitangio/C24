// CIA 6526: due porte, due timer, orologio, porta seriale e interrupt.
//
// Traduzione in TypeScript di src/cia.c del progetto ChronoCoders/C64, con
// licenza MIT (vedi LICENZA-ChronoCoders-C64.txt in questa cartella).
//   https://github.com/ChronoCoders/C64, commit 14b5d5c0ae8adcf3217bae5da6245edf31035eb1
// Sono rimasti i timer, gli interrupt, l'orologio e la seriale. Mancano i
// collegamenti tipici del C64: qui le porte passano da una funzione della
// macchina, che dice a che livello sono i piedini.
//
// I timer seguono il modello di Wolfgang Lorenz: un impulso entra in una catena
// di 4 stadi e il conteggio avviene nell'ultimo. Un timer continuo con latch N
// ha quindi un periodo di N + 1 cicli e non mostra mai lo zero.

export const CIA = {
  PRA: 0x0, PRB: 0x1, DDRA: 0x2, DDRB: 0x3,
  TALO: 0x4, TAHI: 0x5, TBLO: 0x6, TBHI: 0x7,
  DECIMI: 0x8, SECONDI: 0x9, MINUTI: 0xa, ORE: 0xb,
  SDR: 0xc, ICR: 0xd, CRA: 0xe, CRB: 0xf,
} as const;

const AVVIO = 0x01;
const UNA_VOLTA = 0x08;
const CARICA = 0x10;
const CRA_CNT = 0x20;
const CRA_SERIALE = 0x40;
const CRB_INGRESSO = 0x60;
const CRB_CNT = 0x20;
const CRB_CASCATA = 0x40;
const CRB_CASCATA_CNT = 0x60;
const CRB_SVEGLIA = 0x80;

const ICR_TA = 0x01;
const ICR_TB = 0x02;
const ICR_OROLOGIO = 0x04;
const ICR_SERIALE = 0x08;
const ICR_FLAG = 0x10;
const ICR_IR = 0x80;

// Livelli dei piedini delle porte A e B, dati quelli prodotti dalla CIA.
export type Piedini = (a: number, b: number) => readonly [a: number, b: number];

class Timer {
  contatore = 0xffff;
  latch = 0xffff;
  cr = 0;
  alimentato = false;       // conta a ogni ciclo del clock
  forzaCarico = false;
  finito = false;           // è passato da zero in questo ciclo
  private catena = 0;       // stadi da 0 a 3
  private attesa = false;   // fermo a zero fino al prossimo impulso (cascata)

  passo(impulso: boolean): void {
    let c = (this.catena << 1) & 0x0f;
    if (impulso || this.alimentato) c |= 1;
    this.finito = false;
    if (this.forzaCarico) {
      this.contatore = this.latch;
      this.attesa = this.forzaCarico = false;
      c &= ~4;
    } else if (c & 8) {
      if (this.attesa) {
        this.contatore = this.latch;
        this.attesa = false;
        this.finito = true;
      } else {
        this.contatore = (this.contatore - 1) & 0xffff;
        if (this.contatore === 0) {
          if (c & 4) {
            this.contatore = this.latch;
            this.finito = true;
            c &= ~4;
          } else {
            this.attesa = true;
          }
        }
      }
    }
    this.catena = c;
  }

  controlla(valore: number, clock: boolean): void {
    if (valore & CARICA) this.forzaCarico = true;
    this.cr = valore & ~CARICA;
    this.alimentato = clock && (valore & AVVIO) !== 0;
  }

  scriviBasso(valore: number): void {
    this.latch = (this.latch & 0xff00) | valore;
  }

  scriviAlto(valore: number): void {
    this.latch = (this.latch & 0x00ff) | (valore << 8);
    if (!(this.cr & AVVIO)) this.contatore = this.latch;
  }

  fermaSeUnaVolta(): void {
    if (!(this.cr & UNA_VOLTA)) return;
    this.cr &= ~AVVIO;
    this.alimentato = false;
  }
}

// Ore (bit 7 = PM), minuti, secondi e decimi in BCD, come nei registri.
interface Ora { ore: number; minuti: number; secondi: number; decimi: number }
const mezzanotte = (): Ora => ({ ore: 0, minuti: 0, secondi: 0, decimi: 0 });

export class Cia {
  // Livello della linea di interrupt: vero quando la CIA la abbassa.
  irq = false;
  cnt = true;

  private readonly piedini: Piedini;
  private readonly cicliPerDecimo: number;
  private porte = new Uint8Array(4);
  private ta = new Timer();
  private tb = new Timer();
  private flag = 0;
  private maschera = 0;
  private ritardo = 0;
  private cntPrima = true;
  private ora = mezzanotte();
  private sveglia = mezzanotte();
  private letta: Ora | null = null;
  private orologioFermo = false;
  private accumulo = 0;
  private sdr = 0;
  private bitDaInviare = 0;
  private fronte = false;

  constructor(frequenza: number, piedini: Piedini = (a, b) => [a, b]) {
    this.cicliPerDecimo = frequenza / 10;
    this.piedini = piedini;
  }

  reset(): void {
    this.irq = false;
    this.porte = new Uint8Array(4);
    this.ta = new Timer();
    this.tb = new Timer();
    this.flag = this.maschera = this.ritardo = this.accumulo = 0;
    this.sdr = this.bitDaInviare = 0;
    this.ora = mezzanotte();
    this.sveglia = mezzanotte();
    this.letta = null;
    this.orologioFermo = this.fronte = false;
  }

  // Fronte in discesa sul piedino FLAG.
  fronteFlag(): void { this.flag |= ICR_FLAG; }

  // Un ciclo del clock lento (circa 1 MHz).
  clock(): void {
    const { ta, tb } = this;
    const salita = this.cnt && !this.cntPrima;

    ta.passo((ta.cr & CRA_CNT) !== 0 && (ta.cr & AVVIO) !== 0 && salita);
    if (ta.finito) {
      this.flag |= ICR_TA;
      this.inviaBit();
      ta.fermaSeUnaVolta();
    }

    let impulso = false;
    if (tb.cr & AVVIO) {
      switch (tb.cr & CRB_INGRESSO) {
        case CRB_CNT: impulso = salita; break;
        case CRB_CASCATA: impulso = ta.finito; break;
        case CRB_CASCATA_CNT: impulso = ta.finito && this.cnt; break;
      }
    }
    tb.passo(impulso);
    if (tb.finito) {
      this.flag |= ICR_TB;
      tb.fermaSeUnaVolta();
    }
    this.cntPrima = this.cnt;

    if (++this.accumulo >= this.cicliPerDecimo) {
      this.accumulo -= this.cicliPerDecimo;
      this.passaDecimo();
    }

    // Il bit 7 e la linea seguono la richiesta con un ciclo di ritardo.
    this.ritardo = ((this.ritardo << 1) | (this.flag & this.maschera & 0x1f ? 1 : 0)) & 0xff;
    if (this.ritardo & 2) this.flag |= ICR_IR;
    this.irq = (this.flag & ICR_IR) !== 0;
  }

  // Avanza l'orologio di un decimo di secondo.
  passaDecimo(): void {
    if (this.orologioFermo) return;
    const { ora, sveglia } = this;
    if (ora.decimi < 9) {
      ora.decimi++;
    } else {
      ora.decimi = 0;
      ora.secondi = piuUno(ora.secondi);
      if (ora.secondi === 0) {
        ora.minuti = piuUno(ora.minuti);
        if (ora.minuti === 0) ora.ore = oraDopo(ora.ore);
      }
    }
    if (ora.decimi === sveglia.decimi && ora.secondi === sveglia.secondi
      && ora.minuti === sveglia.minuti && ora.ore === sveglia.ore) this.flag |= ICR_OROLOGIO;
  }

  // La seriale in uscita manda un bit ogni due passaggi del timer A.
  private inviaBit(): void {
    if (!(this.ta.cr & CRA_SERIALE) || !this.bitDaInviare) return;
    this.fronte = !this.fronte;
    if (!this.fronte && --this.bitDaInviare === 0) this.flag |= ICR_SERIALE;
  }

  private leggiPorta(quale: 0 | 1): number {
    const [pra, prb, ddra, ddrb] = this.porte;
    return this.piedini((pra | ~ddra) & 0xff, (prb | ~ddrb) & 0xff)[quale];
  }

  leggi(registro: number): number {
    switch (registro) {
      case CIA.PRA: return this.leggiPorta(0);
      case CIA.PRB: return this.leggiPorta(1);
      case CIA.TALO: return this.ta.contatore & 0xff;
      case CIA.TAHI: return this.ta.contatore >> 8;
      case CIA.TBLO: return this.tb.contatore & 0xff;
      case CIA.TBHI: return this.tb.contatore >> 8;
      case CIA.DECIMI: {
        const { decimi } = this.letta ?? this.ora;
        this.letta = null;
        return decimi;
      }
      case CIA.SECONDI: return (this.letta ?? this.ora).secondi;
      case CIA.MINUTI: return (this.letta ?? this.ora).minuti;
      // Leggere le ore congela la lettura fino ai decimi.
      case CIA.ORE: return (this.letta ??= { ...this.ora }).ore;
      case CIA.SDR: return this.sdr;
      case CIA.ICR: {
        const valore = this.flag;
        this.flag = this.ritardo = 0;
        this.irq = false;
        return valore;
      }
      case CIA.CRA: return this.ta.cr;
      case CIA.CRB: return this.tb.cr;
      default: return this.porte[registro];
    }
  }

  scrivi(registro: number, valore: number): void {
    switch (registro) {
      case CIA.TALO: this.ta.scriviBasso(valore); return;
      case CIA.TAHI: this.ta.scriviAlto(valore); return;
      case CIA.TBLO: this.tb.scriviBasso(valore); return;
      case CIA.TBHI: this.tb.scriviAlto(valore); return;
      case CIA.DECIMI: this.regola().decimi = valore; this.orologioFermo &&= this.regolaSveglia; return;
      case CIA.SECONDI: this.regola().secondi = valore; return;
      case CIA.MINUTI: this.regola().minuti = valore; return;
      case CIA.ORE: this.regola().ore = valore; this.orologioFermo ||= !this.regolaSveglia; return;
      case CIA.SDR:
        this.sdr = valore;
        if (this.ta.cr & CRA_SERIALE && !this.bitDaInviare) {
          this.bitDaInviare = 8;
          this.fronte = false;
        }
        return;
      case CIA.ICR:
        if (valore & 0x80) this.maschera |= valore & 0x1f;
        else this.maschera &= ~(valore & 0x1f);
        return;
      case CIA.CRA: this.ta.controlla(valore, (valore & CRA_CNT) === 0); return;
      case CIA.CRB: this.tb.controlla(valore, (valore & CRB_INGRESSO) === 0); return;
      default: this.porte[registro] = valore;
    }
  }

  // Il bit 7 di CRB sceglie se i registri dell'ora regolano la sveglia.
  private get regolaSveglia(): boolean { return (this.tb.cr & CRB_SVEGLIA) !== 0; }
  private regola(): Ora { return this.regolaSveglia ? this.sveglia : this.ora; }
}

// Somma 1 a un numero BCD da 00 a 59.
function piuUno(v: number): number {
  const somma = (v & 0x0f) === 9 ? (v & 0xf0) + 0x10 : v + 1;
  return somma >= 0x60 ? 0 : somma;
}

// Le ore vanno da 1 a 12; il passaggio a 12 scambia AM e PM.
function oraDopo(ore: number): number {
  const h = ore & 0x1f;
  const pm = ore & 0x80;
  if (h === 0x12) return 1 | pm;
  const dopo = (h & 0x0f) === 9 ? (h & 0xf0) + 0x10 : h + 1;
  return dopo === 0x12 ? dopo | (pm ^ 0x80) : dopo | pm;
}
