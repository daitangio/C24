// Il C24: CPU, RAM, ROM, chip video e mappa della memoria.
//
// Ogni accesso della CPU al bus dura un ciclo. Ogni 182 cicli finisce una linea
// e il chip video la disegna: CPU e chip si alternano sulla RAM, quindi il chip
// non toglie mai cicli alla CPU.

import Cpu65816 from '../cpu/cpu65816.ts';
import { PPU } from '../chip/ppu.ts';
import { ACCESSI_PER_LINEA, type Standard } from '../chip/parametri.ts';

export const CICLI_CPU_PER_LINEA = ACCESSI_PER_LINEA;

// Durate in periodi del quarzo da 28,636 MHz (28,375 in PAL).
const PERIODI_CPU = 10;
const PERIODI_LENTI: Record<Standard, number> = { NTSC: 28, PAL: 29 };

export interface Opzioni {
  rom: Uint8Array;
  cartuccia?: Uint8Array | null;
  standard?: Standard;
}

export class C24 {
  readonly ram = new Uint8Array(1 << 20);
  readonly ppu: PPU;
  readonly cpu: Cpu65816;

  // Cicli della CPU dall'accensione, e quanti ne ha passati ferma in WAI.
  cicli = 0;
  cicliAttesa = 0;
  // Posizione nella linea, da 0 a 181.
  ciclo = 0;

  private readonly rom: Uint8Array;
  private cartuccia: Uint8Array | null = null;
  // Finché SID e CIA non sono emulati, i loro registri ricordano il valore.
  private readonly lenti = new Uint8Array(0x1000);

  constructor({ rom, cartuccia = null, standard = 'NTSC' }: Opzioni) {
    if (rom.length !== 0x10000) throw new Error('La ROM interna è di 64 KB');
    this.rom = rom;
    this.inserisci(cartuccia);
    this.ppu = new PPU(this.ram, { standard });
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
    this.cpu.reset();
  }

  passaCiclo(): void {
    if (this.cpu.waiting) this.cicliAttesa++;
    this.cicli++;
    if (++this.ciclo === CICLI_CPU_PER_LINEA) {
      this.ciclo = 0;
      this.ppu.eseguiLinea();
    }
  }

  // Gli accessi a SID e CIA durano un periodo intero del loro clock, a partire
  // dal fronte successivo: da 3 a 6 cicli della CPU.
  private sincronizza(): void {
    const lento = PERIODI_LENTI[this.ppu.standard];
    const adesso = this.cicli * PERIODI_CPU;
    const fine = Math.ceil(adesso / lento) * lento + lento;
    for (let n = Math.ceil((fine - adesso) / PERIODI_CPU); n > 1; n--) this.passaCiclo();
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
    if (dispositivoLento(indirizzo)) {
      this.sincronizza();
      return this.lenti[indirizzo & 0xfff];
    }
    return 0;
  }

  private scriviIO(indirizzo: number, valore: number): void {
    if (indirizzo <= 0xd00b) this.ppu.scrivi(indirizzo & 0xf, valore);
    else if (dispositivoLento(indirizzo)) {
      this.sincronizza();
      this.lenti[indirizzo & 0xfff] = valore;
    }
  }

  // Una istruzione, dopo l'eventuale interrupt.
  passo(): void {
    if (this.ppu.irq) this.cpu.irq();
    this.cpu.step();
  }

  nmi(): void { this.cpu.nmi(); }

  // Esegue la CPU fino all'inizio del quadro successivo e restituisce la parte
  // di tempo in cui ha lavorato, cioè fuori da WAI.
  eseguiQuadro(): number {
    const { quadri } = this.ppu;
    const cicli = this.cicli;
    const attesa = this.cicliAttesa;
    while (this.ppu.quadri === quadri) this.passo();
    return 1 - (this.cicliAttesa - attesa) / (this.cicli - cicli);
  }
}

function dispositivoLento(indirizzo: number): boolean {
  return (indirizzo >= 0xd400 && indirizzo <= 0xd43f)
    || (indirizzo & 0xfff0) === 0xdc00
    || (indirizzo & 0xfff0) === 0xdd00;
}
