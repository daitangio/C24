// Il C24: CPU, RAM, ROM, chip video e mappa della memoria.
//
// Ogni accesso della CPU al bus dura un ciclo. Ogni 182 cicli finisce una linea
// e il chip video la disegna: CPU e chip si alternano sulla RAM, quindi il chip
// non toglie mai cicli alla CPU.

import Cpu65816 from '../cpu/cpu65816.ts';
import { PPU } from '../chip/ppu.ts';
import { Cia, CIA } from '../chip/cia.ts';
import { Sid } from '../chip/sid.ts';
import { ACCESSI_PER_LINEA, type Standard } from '../chip/parametri.ts';
import { lineePorte, type Porta } from './porte.ts';
import { Registratore } from './registratore.ts';
import { Tastiera } from './tastiera.ts';

export const CICLI_CPU_PER_LINEA = ACCESSI_PER_LINEA;

// Durate in periodi del quarzo.
const QUARZO: Record<Standard, number> = { NTSC: 28_636_364, PAL: 28_375_160 };
const PERIODI_CPU = 10;
const PERIODI_LENTI: Record<Standard, number> = { NTSC: 28, PAL: 29 };

// CIA 2, porta A: scrittura del nastro, contatto dei tasti (0 = premuto), motore (0 = acceso).
const NASTRO = { SCRITTURA: 1, TASTO: 2, MOTORE: 4 } as const;

export interface Opzioni {
  rom: Uint8Array;
  cartuccia?: Uint8Array | null;
  standard?: Standard;
}

export class C24 {
  readonly ram = new Uint8Array(1 << 20);
  readonly ppu: PPU;
  readonly cpu: Cpu65816;
  readonly tastiera = new Tastiera();
  readonly registratore: Registratore;
  readonly porte: readonly [Porta, Porta];
  readonly cia1: Cia;
  readonly cia2: Cia;
  // Il primo suona a sinistra, il secondo a destra.
  readonly sid: readonly [Sid, Sid];

  // Cicli della CPU dall'accensione, e quanti ne ha passati ferma in WAI.
  cicli = 0;
  cicliAttesa = 0;
  // Posizione nella linea, da 0 a 181.
  ciclo = 0;

  private readonly rom: Uint8Array;
  private cartuccia: Uint8Array | null = null;
  // Cicli che i SID devono ancora fare: conta solo recuperarli prima di ogni accesso.
  private cicliSid = 0;
  // Clock di SID e CIA: durata di un ciclo e parte già trascorsa.
  private readonly lento: number;
  private fase = 0;
  private nmiPrima = false;

  constructor({ rom, cartuccia = null, standard = 'NTSC' }: Opzioni) {
    if (rom.length !== 0x10000) throw new Error('La ROM interna è di 64 KB');
    this.rom = rom;
    this.inserisci(cartuccia);
    this.ppu = new PPU(this.ram, { standard });
    this.lento = PERIODI_LENTI[standard];
    const frequenza = QUARZO[standard] / this.lento;
    this.cia1 = new Cia(frequenza, this.tastiera.piedini);
    this.sid = [new Sid(frequenza), new Sid(frequenza)];
    this.porte = [{ premuti: 0, paddle: this.sid[0].paddle }, { premuti: 0, paddle: this.sid[1].paddle }];
    const comandi = lineePorte(this.porte);
    this.cia2 = new Cia(frequenza, (a, b) => comandi(this.registratore.tastoGiu ? a & ~NASTRO.TASTO : a, b));
    this.registratore = new Registratore(frequenza, () => this.cia1.fronteFlag());
    this.cpu = new Cpu65816({
      read: (indirizzo) => this.leggi(indirizzo),
      write: (indirizzo, valore) => this.scrivi(indirizzo, valore),
      idle: () => this.passaCiclo(),
    });
    this.reset();
  }

  // Una cartuccia è una potenza di 2 da 64 KB a 4 MB e si ripete nel suo spazio.
  inserisci(cartuccia: Uint8Array | null): void {
    if (cartuccia) {
      const n = cartuccia.length;
      if (n < 0x10000 || n > 0x400000 || n & (n - 1)) throw new Error('Dimensione della cartuccia non valida');
    }
    this.cartuccia = cartuccia;
  }

  reset(): void {
    this.ppu.reg[0] = 0;
    this.cia1.reset();
    this.cia2.reset();
    for (const sid of this.sid) sid.reset();
    this.lineeNastro();
    this.cpu.reset();
  }

  passaCiclo(): void {
    if (this.cpu.waiting) this.cicliAttesa++;
    this.cicli++;
    this.fase += PERIODI_CPU;
    if (this.fase >= this.lento) {
      this.fase -= this.lento;
      this.cia1.clock();
      this.cia2.clock();
      this.registratore.clock();
      this.cicliSid++;
    }
    if (++this.ciclo === CICLI_CPU_PER_LINEA) {
      this.ciclo = 0;
      this.ppu.eseguiLinea();
    }
  }

  // Gli accessi a SID e CIA durano un periodo intero del loro clock, a partire
  // dal fronte successivo: da 3 a 6 cicli della CPU.
  private sincronizza(): void {
    const { fase, lento } = this;
    const manca = (fase ? lento - fase : 0) + lento;
    for (let n = Math.ceil(manca / PERIODI_CPU); n > 1; n--) this.passaCiclo();
  }

  leggi(indirizzo: number): number {
    const valore = this.leggiValore(indirizzo);
    this.passaCiclo();
    return valore;
  }

  private leggiValore(indirizzo: number): number {
    const banco = indirizzo >> 16;
    // La ROM si ripete in tutti i suoi banchi: la decodifica guarda solo il bit 23.
    if (banco & 0x80) return this.rom[indirizzo & 0xffff];
    if (banco === 0 && indirizzo >= 0xd000) {
      return indirizzo >= 0xe000 ? this.rom[indirizzo] : this.leggiIO(indirizzo);
    }
    if (banco < 0x10) return this.ram[indirizzo];
    if (banco & 0x40 && this.cartuccia) return this.cartuccia[indirizzo & 0x3fffff & (this.cartuccia.length - 1)];
    // Senza dispositivo sul bus resta il numero di banco appena emesso dalla CPU.
    return banco;
  }

  scrivi(indirizzo: number, valore: number): void {
    const banco = indirizzo >> 16;
    if (banco === 0 && indirizzo >= 0xd000 && indirizzo < 0xe000) this.scriviIO(indirizzo, valore);
    // Sotto la ROM del banco 0 c'è RAM: le scritture ci arrivano, come nel C64.
    else if (banco < 0x10) this.ram[indirizzo] = valore;
    this.passaCiclo();
  }

  private leggiIO(indirizzo: number): number {
    if (indirizzo <= 0xd00b) return this.ppu.leggi(indirizzo & 0xf);
    if (!dispositivoLento(indirizzo)) return 0;
    this.sincronizza();
    if (indirizzo < 0xdc00) return this.sidPronto(indirizzo).leggi(indirizzo & 0x1f);
    return (indirizzo < 0xdd00 ? this.cia1 : this.cia2).leggi(indirizzo & 0xf);
  }

  private scriviIO(indirizzo: number, valore: number): void {
    if (indirizzo <= 0xd00b) this.ppu.scrivi(indirizzo & 0xf, valore);
    if (!dispositivoLento(indirizzo)) return;
    this.sincronizza();
    if (indirizzo < 0xdc00) this.sidPronto(indirizzo).scrivi(indirizzo & 0x1f, valore);
    else if (indirizzo < 0xdd00) this.cia1.scrivi(indirizzo & 0xf, valore);
    else {
      this.cia2.scrivi(indirizzo & 0xf, valore);
      if ((indirizzo & 0xd) === 0) this.lineeNastro(); // PRA o DDRA
    }
  }

  private aggiornaSid(): void {
    for (const sid of this.sid) sid.avanza(this.cicliSid);
    this.cicliSid = 0;
  }

  private sidPronto(indirizzo: number): Sid {
    this.aggiornaSid();
    return this.sid[(indirizzo >> 5) & 1];
  }

  private lineeNastro(): void {
    const a = this.cia2.leggi(CIA.PRA);
    this.registratore.linee((a & NASTRO.MOTORE) === 0, (a & NASTRO.SCRITTURA) !== 0);
  }

  // Una istruzione, dopo l'eventuale interrupt.
  passo(): void {
    // L'NMI scatta sul fronte, l'IRQ dura finché il dispositivo lo chiede.
    if (this.cia2.irq && !this.nmiPrima) this.cpu.nmi();
    this.nmiPrima = this.cia2.irq;
    if (this.ppu.irq || this.cia1.irq) this.cpu.irq();
    this.cpu.step();
  }

  // Il tasto RESTORE non sta nella matrice: è collegato all'NMI.
  restore(): void { this.cpu.nmi(); }

  // Esegue la CPU fino all'inizio del quadro successivo e restituisce la parte
  // di tempo in cui ha lavorato, cioè fuori da WAI.
  eseguiQuadro(): number {
    const { quadri } = this.ppu;
    const cicli = this.cicli;
    const attesa = this.cicliAttesa;
    this.tastiera.quadro();
    while (this.ppu.quadri === quadri) this.passo();
    this.aggiornaSid();
    return 1 - (this.cicliAttesa - attesa) / (this.cicli - cicli);
  }
}

function dispositivoLento(indirizzo: number): boolean {
  return (indirizzo >= 0xd400 && indirizzo <= 0xd43f)
    || (indirizzo & 0xfff0) === 0xdc00
    || (indirizzo & 0xfff0) === 0xdd00;
}
