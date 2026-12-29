// SID 8580: tre voci, filtro e uscita audio.
//
// Traduzione in TypeScript di src/sid.c del progetto ChronoCoders/C64, con
// licenza MIT (vedi LICENZA-ChronoCoders-C64.txt in questa cartella).
//   https://github.com/ChronoCoders/C64, commit 14b5d5c0ae8adcf3217bae5da6245edf31035eb1
// Quel codice emula il 6581. Per l'8580 vengono da jsSID 0.9.1 di Mihaly Horvath
// (Hermit), vedi LICENZA-jsSID.txt: forme d'onda combinate, risonanza, segni delle
// uscite del filtro, polarità dell'onda quadra e periodi misurati dell'inviluppo.
//
// La parte digitale va un ciclo per volta. Il filtro è lineare: la frequenza di taglio
// va da 30 Hz a 12 kHz, come nella scheda tecnica, e l'8580 la segue bene. Mancano la
// distorsione, l'ingresso esterno e il debole suono che dà scrivere nel volume.

import { creaFir, FASI, PRESE } from './ricampiona.ts';

// Registri di una voce e registri comuni.
export const SID = {
  FREQ: 0, FREQ_ALTA: 1, IMPULSO: 2, IMPULSO_ALTO: 3, CONTROLLO: 4, ATTACCO_CADUTA: 5, SOSTEGNO_RILASCIO: 6,
  VOCE: 7, // distanza tra due voci
  TAGLIO: 0x15, TAGLIO_ALTO: 0x16, RISONANZA: 0x17, VOLUME: 0x18,
  POT_X: 0x19, POT_Y: 0x1a, OSC3: 0x1b, ENV3: 0x1c,
} as const;

export const GATE = 0x01;
export const SYNC = 0x02;
export const RING = 0x04;
export const TEST = 0x08;
export const TRIANGOLO = 0x10;
export const SEGA = 0x20;
export const QUADRA = 0x40;
export const RUMORE = 0x80;

const BASSO = 0x10; // uscite del filtro, nel registro del volume
const BANDA = 0x20;
const ALTO = 0x40;
const SENZA_VOCE_3 = 0x80;

const TAGLIO_MINIMO = 30;
const TAGLIO_MASSIMO = 12_000;

const FASE = 0xffffff;
const MSB = 0x800000;
const BIT19 = 0x080000;

// Rumore: registro a scorrimento da 23 bit. I bit di uscita sono quelli misurati da
// Asger Alstrup Nielsen; il primo valore letto è $FE.
const SEME = 0x7ffff8;
const USCITE_RUMORE = [2, 4, 7, 11, 13, 16, 20, 22];

// Inviluppo: cicli tra due passi per ognuno dei 16 valori, e quanti passi servono per
// scendere di un livello. La discesa rallenta verso il basso, come un'esponenziale.
export const PERIODI = [9, 32, 63, 95, 149, 220, 267, 313, 392, 977, 1954, 3126, 3907, 11720, 19532, 31251];
const PASSI = Uint8Array.from({ length: 256 }, (_, livello) => {
  if (livello === 0 || livello > 93) return 1;
  return livello > 54 ? 2 : livello > 26 ? 4 : livello > 14 ? 8 : livello > 6 ? 16 : 30;
});
const CONTATORE = 0x7fff;

const ATTACCO = 0;
const CADUTA = 1;
const RILASCIO = 2;

// Con più forme d'onda insieme i bit vicini si influenzano: ognuno vale 1 se la somma
// pesata degli altri supera una soglia.
function ondaCombinata(peso: number, distanza: number, soglia: number): Uint16Array {
  return Uint16Array.from({ length: 4096 }, (_, i) => {
    let valore = 0;
    for (let j = 0; j < 12; j++) {
      let livello = 0;
      for (let k = 0; k < 12; k++) livello += (peso / distanza ** Math.abs(k - j)) * (((i >> k) & 1) - 0.5);
      if (livello >= soglia) valore += 2 ** j;
    }
    return valore * 0.75;
  });
}
const TRIANGOLO_SEGA = ondaCombinata(0.8, 2.4, 0.64);
const QUADRA_SEGA = ondaCombinata(1.4, 1.9, 0.68); // anche quadra e triangolo
const TUTTE = ondaCombinata(0.8, 2.5, 0.64);

export class Voce {
  // Registri
  frequenza = 0;
  impulso = 0;
  controllo = 0;
  attacco = 0;
  caduta = 0;
  sostegno = 0;
  rilascio = 0;
  // Oscillatore. La sorgente di SYNC e RING è la voce precedente.
  fase = 0;
  sorgente: Voce = this;
  rumore = SEME;
  private bit19 = 0;
  private tenuto = 0; // senza forma d'onda l'uscita resta all'ultimo valore
  // Inviluppo
  livello = 0;
  contatore = 0;
  private passi = 0;
  private stato = RILASCIO;
  private periodo = PERIODI[0];

  // Ferma: l'inviluppo è a zero e ci resta, quindi si possono saltare molti cicli insieme.
  // Il rumore combinato no: ogni suo passo dipende dalla fase di quel momento.
  get ferma(): boolean {
    const { controllo } = this;
    return this.livello === 0 && this.stato !== ATTACCO && !(controllo & RUMORE && controllo & 0x70);
  }

  scrivi(registro: number, valore: number): void {
    switch (registro) {
      case SID.FREQ: this.frequenza = (this.frequenza & 0xff00) | valore; break;
      case SID.FREQ_ALTA: this.frequenza = (this.frequenza & 0xff) | (valore << 8); break;
      case SID.IMPULSO: this.impulso = (this.impulso & 0xf00) | valore; break;
      case SID.IMPULSO_ALTO: this.impulso = (this.impulso & 0xff) | ((valore & 0xf) << 8); break;
      case SID.CONTROLLO: this.controlla(valore); break;
      case SID.ATTACCO_CADUTA: this.attacco = valore >> 4; this.caduta = valore & 0xf; break;
      default: this.sostegno = (valore >> 4) * 17; this.rilascio = valore & 0xf;
    }
    this.scegliPeriodo();
  }

  private controlla(valore: number): void {
    const prima = this.controllo;
    if (prima & 0xf0 && !(valore & 0xf0)) this.tenuto = this.uscita();
    this.controllo = valore;
    if (~prima & valore & GATE) this.stato = ATTACCO;
    else if (prima & ~valore & GATE) this.stato = RILASCIO;
    if (valore & TEST) {
      this.fase = 0;
      this.bit19 = 0;
      this.rumore = SEME;
    }
  }

  // Il contatore non riparte quando il periodo cambia: se lo ha già superato fa tutto il
  // giro. È il ritardo dell'inviluppo che si sente anche nel chip vero.
  private scegliPeriodo(): void {
    this.periodo = PERIODI[this.stato === ATTACCO ? this.attacco : this.stato === CADUTA ? this.caduta : this.rilascio];
  }

  // Un ciclo dell'oscillatore. Restituisce true se il bit più alto passa a 1.
  oscilla(): boolean {
    if (this.controllo & TEST) return false;
    const prima = this.fase;
    this.fase = (prima + this.frequenza) & FASE;
    return (~prima & this.fase & MSB) !== 0;
  }

  // Il resto del ciclo, dopo l'eventuale SYNC.
  completa(): void {
    const bit19 = this.fase & BIT19;
    if (bit19 !== this.bit19) {
      this.bit19 = bit19;
      if (bit19) this.scorri();
    }
    this.contatore = (this.contatore + 1) & CONTATORE;
    if (this.contatore === this.periodo) this.passo();
  }

  private scorri(): void {
    const { rumore, controllo } = this;
    let nuovo = ((rumore << 1) | (((rumore >> 22) ^ (rumore >> 17)) & 1)) & 0x7fffff;
    // Insieme a un'altra forma d'onda il rumore perde bit, finché TEST non lo ripristina.
    if (controllo & RUMORE && controllo & 0x70) {
      const altra = this.onda(controllo & 0x70);
      USCITE_RUMORE.forEach((bit, j) => { if (!((altra >> (4 + j)) & 1)) nuovo &= ~(1 << bit); });
    }
    this.rumore = nuovo;
  }

  private passo(): void {
    this.contatore = 0;
    if (this.stato === ATTACCO) {
      if (this.livello < 255) this.livello++;
      if (this.livello === 255) {
        this.stato = CADUTA;
        this.passi = 0;
        this.scegliPeriodo();
      }
      return;
    }
    if (++this.passi < PASSI[this.livello]) return;
    this.passi = 0;
    // Se il sostegno sale sopra il livello, il livello scende comunque fino a zero.
    if (this.livello !== 0 && !(this.stato === CADUTA && this.livello === this.sostegno)) this.livello--;
  }

  // Molti cicli insieme, per una voce ferma e senza SYNC.
  salta(cicli: number): void {
    if (!(this.controllo & TEST) && this.frequenza) {
      // Il bit 19 sale una volta ogni 2^20 di fase.
      const fine = this.fase + this.frequenza * cicli;
      const salite = Math.floor((fine + BIT19) / 0x100000) - Math.floor((this.fase + BIT19) / 0x100000);
      for (let i = 0; i < salite; i++) this.scorri();
      this.fase = fine % 0x1000000;
      this.bit19 = this.fase & BIT19;
    }
    const manca = ((this.periodo - this.contatore - 1) & CONTATORE) + 1;
    this.contatore = cicli < manca ? this.contatore + cicli & CONTATORE : (cicli - manca) % this.periodo;
    if (cicli >= manca) this.passi = 0;
  }

  // Uscita a 12 bit.
  uscita(): number {
    const forme = this.controllo & 0xf0;
    if (forme === 0) return this.tenuto;
    if (!(forme & RUMORE)) return this.onda(forme);
    let rumore = 0;
    for (let j = 0; j < 8; j++) rumore |= ((this.rumore >> USCITE_RUMORE[j]) & 1) << (4 + j);
    return forme === RUMORE ? rumore : rumore & this.onda(forme & 0x70);
  }

  private onda(forme: number): number {
    const { fase } = this;
    const alta = fase >> 12;
    if (forme === SEGA) return alta;
    if (forme & QUADRA && alta < this.impulso && !(this.controllo & TEST)) return 0;
    if (forme === QUADRA) return 0xfff;
    if (forme === (TRIANGOLO | SEGA)) return TRIANGOLO_SEGA[alta];
    if (forme === (QUADRA | SEGA)) return QUADRA_SEGA[alta];
    if (forme === (TRIANGOLO | SEGA | QUADRA)) return TUTTE[alta];
    // RING: il bit più alto della sorgente inverte il triangolo.
    const segno = this.controllo & RING ? fase ^ this.sorgente.fase : fase;
    const triangolo = ((segno & MSB ? ~fase : fase) >> 11) & 0xfff;
    return forme === TRIANGOLO ? triangolo : QUADRA_SEGA[triangolo];
  }
}

// Tre voci al massimo, a volume pieno e senza filtro, arrivano a circa 0,7.
const SCALA = 1 / 2 ** 25;
// Il segnale al clock del SID si media a gruppi di 4 cicli, poi il FIR dà i campioni.
const GRUPPO = 4;
const STORIA = 128;
const SILENZIO = 1e-6;

export class Sid {
  readonly voci: readonly [Voce, Voce, Voce] = [new Voce(), new Voce(), new Voce()];
  // Posizione dei paddle, da 0 a 255. Senza paddle si legge 255.
  readonly paddle: [x: number, y: number] = [255, 255];
  // Campioni pronti, da -1 a 1. Chi li usa azzera "pronti".
  readonly campioni = new Float32Array(1 << 14);
  pronti = 0;

  private readonly frequenza: number;
  // Filtro
  private taglio = 0;
  private codiceTaglio = 0;
  private smorzamento = 0;
  private instrada = 0;
  private volume = 0;
  private uscite = 0;
  private basso = 0;
  private banda = 0;
  // Uscita audio, spenta finché passo vale 0: gruppi di cicli per ogni campione.
  private passo = 0;
  private attesa = 0;
  private somma = 0;
  private sommati = 0;
  private readonly storia = new Float32Array(STORIA);
  private posto = 0;
  private muti = 0; // gruppi muti di seguito
  private avanzo = 0; // cicli muti che non fanno ancora un gruppo
  private continua = 0;
  private readonly fir: Float32Array;

  constructor(frequenza: number) {
    this.frequenza = frequenza;
    this.fir = creaFir(frequenza / GRUPPO);
    const [a, b, c] = this.voci;
    a.sorgente = c;
    b.sorgente = a;
    c.sorgente = b;
    this.reset();
  }

  reset(): void {
    for (let r = 0; r <= SID.VOLUME; r++) this.scrivi(r, 0);
    for (const voce of this.voci) Object.assign(voce, { fase: 0, rumore: SEME, livello: 0, contatore: 0 });
    this.basso = this.banda = 0;
  }

  // Campioni al secondo da produrre; 0 spegne l'uscita, e il chip lavora molto meno.
  // Si può ritoccare mentre suona, per seguire l'orologio della scheda audio.
  campionaA(frequenza: number): void {
    this.passo = frequenza ? this.frequenza / GRUPPO / frequenza : 0;
    if (!frequenza) {
      this.storia.fill(0);
      this.pronti = this.somma = this.sommati = this.attesa = this.continua = this.basso = this.banda = 0;
      this.muti = STORIA;
    }
  }

  leggi(registro: number): number {
    switch (registro) {
      case SID.POT_X: return this.paddle[0];
      case SID.POT_Y: return this.paddle[1];
      case SID.OSC3: return this.voci[2].uscita() >> 4;
      case SID.ENV3: return this.voci[2].livello;
      default: return 0; // gli altri si possono solo scrivere
    }
  }

  scrivi(registro: number, valore: number): void {
    if (registro < SID.TAGLIO) this.voci[Math.floor(registro / SID.VOCE)].scrivi(registro % SID.VOCE, valore);
    else if (registro === SID.TAGLIO) this.impostaTaglio((this.codiceTaglio & 0x7f8) | (valore & 7));
    else if (registro === SID.TAGLIO_ALTO) this.impostaTaglio((this.codiceTaglio & 7) | (valore << 3));
    else if (registro === SID.RISONANZA) {
      this.instrada = valore & 7;
      this.smorzamento = 2 ** ((4 - (valore >> 4)) / 8);
    } else if (registro === SID.VOLUME) {
      this.volume = valore & 0xf;
      this.uscite = valore & 0xf0;
    }
  }

  private impostaTaglio(codice: number): void {
    this.codiceTaglio = codice;
    this.taglio = 2 * Math.sin((Math.PI * this.hertzTaglio) / this.frequenza);
  }

  get hertzTaglio(): number {
    return TAGLIO_MINIMO + ((TAGLIO_MASSIMO - TAGLIO_MINIMO) * this.codiceTaglio) / 2047;
  }

  avanza(cicli: number): void {
    const [a, b, c] = this.voci;
    if (a.ferma && b.ferma && c.ferma && !((a.controllo | b.controllo | c.controllo) & SYNC)
      && (!this.passo || this.zitto)) {
      for (const voce of this.voci) voce.salta(cicli);
      if (this.passo) this.saltaCampioni(cicli);
      return;
    }
    const suona = this.passo !== 0;
    for (; cicli > 0; cicli--) {
      const saleA = a.oscilla();
      const saleB = b.oscilla();
      const saleC = c.oscilla();
      if (saleC && a.controllo & SYNC) a.fase = 0;
      if (saleA && b.controllo & SYNC) b.fase = 0;
      if (saleB && c.controllo & SYNC) c.fase = 0;
      a.completa();
      b.completa();
      c.completa();
      if (!suona) continue;
      this.somma += this.mescola(a, b, c);
      if (++this.sommati === GRUPPO) this.accoda();
    }
  }

  // Un ciclo del filtro: due integratori in anello, come nel chip. Le uscite passa basso e
  // passa alto sono invertite rispetto all'ingresso, quella passa banda no.
  private mescola(a: Voce, b: Voce, c: Voce): number {
    const { instrada, uscite } = this;
    const sa = a.livello && (a.uscita() - 2048) * a.livello;
    const sb = b.livello && (b.uscita() - 2048) * b.livello;
    const sc = c.livello && (c.uscita() - 2048) * c.livello;
    let ingresso = 0;
    let diretto = 0;
    if (instrada & 1) ingresso += sa; else diretto += sa;
    if (instrada & 2) ingresso += sb; else diretto += sb;
    if (instrada & 4) ingresso += sc; else if (!(uscite & SENZA_VOCE_3)) diretto += sc;
    const alto = ingresso + this.banda * this.smorzamento + this.basso;
    this.banda -= alto * this.taglio;
    this.basso += this.banda * this.taglio;
    if (uscite & ALTO) diretto -= alto;
    if (uscite & BANDA) diretto -= this.banda;
    if (uscite & BASSO) diretto += this.basso;
    return diretto * this.volume;
  }

  private get zitto(): boolean {
    return this.muti >= STORIA && this.sommati === 0 && Math.abs(this.continua) < SILENZIO;
  }

  private accoda(): void {
    const valore = this.somma * (SCALA / GRUPPO);
    this.somma = this.sommati = 0;
    if (Math.abs(valore) < SILENZIO && Math.abs(this.basso) + Math.abs(this.banda) < 1) {
      this.muti++;
      if (this.muti === STORIA) this.basso = this.banda = 0;
    } else this.muti = 0;
    this.storia[this.posto] = valore;
    this.posto = (this.posto + 1) % STORIA;
    if (--this.attesa > 0) return;
    // "attesa" è ora tra -1 e 0: dice quanto prima dell'ultimo gruppo cade il campione.
    const { storia, fir, posto } = this;
    let campione = 0;
    let i = Math.round(-this.attesa * (FASI - 1)) * PRESE;
    for (let k = 1; k <= PRESE; k++) campione += fir[i++] * storia[(posto - k) & (STORIA - 1)];
    this.attesa += this.passo;
    // Toglie la componente continua, come il condensatore in uscita.
    this.continua += (campione - this.continua) / 2048;
    this.emetti(Math.max(-1, Math.min(1, campione - this.continua)));
  }

  private emetti(campione: number): void {
    if (this.pronti < this.campioni.length) this.campioni[this.pronti++] = campione;
  }

  private saltaCampioni(cicli: number): void {
    this.avanzo += cicli;
    for (; this.avanzo >= GRUPPO; this.avanzo -= GRUPPO) {
      if (--this.attesa > 0) continue;
      this.attesa += this.passo;
      this.emetti(0);
    }
  }
}
