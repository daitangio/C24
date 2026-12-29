// Il BASIC senza schermo né tastiera: le righe arrivano a CHRIN dal testo e ciò che il
// programma scrive torna come testo. È molto più rapido che battere i tasti uno per uno.
// Lo usano i test; dalla riga di comando esegue un programma:
//   npm run basic -- programma.bas
// Il file contiene quello che si scriverebbe sulla tastiera. Se non c'è RUN si aggiunge,
// e le righe dopo RUN rispondono agli INPUT.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { C24, type Opzioni } from '../src/macchina/c24.ts';
import { codiceKernal } from '../src/macchina/tastiera.ts';
import { ROM } from '../src/rom/rom.ts';
import { indirizzoVoce } from '../src/rom/kernal.ts';

const CHRIN = indirizzoVoce('CHRIN');
const CHROUT = indirizzoVoce('CHROUT');
const GETIN = indirizzoVoce('GETIN');
const STROUT = indirizzoVoce('STROUT');
const DESTRA = 29; // segue ogni numero scritto da PRINT

// Nel testo le maiuscole sono maiuscole, mentre codiceKernal parte dal tasto premuto. Il pi
// greco si batte con 222 e si rilegge dallo schermo come 255.
function codice(l: string): number {
  if (l === 'π') return 255;
  return codiceKernal(l === l.toLowerCase() ? l.toUpperCase() : l.toLowerCase());
}

function lettera(c: number): string {
  if (c === 13) return '\n';
  if (c === DESTRA) return ' ';
  if (c === 255) return 'π';
  if (c >= 193 && c <= 218) return String.fromCharCode(c - 96);
  return (c & 0x7f) >= 32 && c < 128 ? String.fromCharCode(c) : `{${c}}`;
}

export class Terminale {
  readonly m: C24;
  scritto = '';
  // Codici che GETIN trova nel buffer, uno per chiamata.
  tasti: number[] = [];
  private righe: number[] = [];

  // Accende la macchina e aspetta che il BASIC chieda una riga.
  constructor(opzioni: Partial<Opzioni> = {}) {
    this.m = new C24({ rom: ROM, ...opzioni });
    this.esegui();
  }

  // Va avanti finché il BASIC chiede una riga che non c'è. Il limite è in quadri.
  esegui(limite = 60 * 600): void {
    const { cpu, ram, ppu, tastiera } = this.m;
    let { quadri } = ppu;
    const fine = quadri + limite;
    while (quadri < fine) {
      if (ppu.quadri !== quadri) {
        quadri = ppu.quadri;
        tastiera.quadro();
      }
      if (cpu.stopped) throw new Error('La CPU si è fermata');
      const voce = cpu.pbr === 0 ? cpu.pc : 0;
      if (voce === CHRIN || (voce === GETIN && this.tasti.length > 0)) {
        const c = voce === CHRIN ? this.righe.shift() : this.tasti.shift();
        if (c === undefined) return;
        this.torna(c);
        continue;
      }
      const { a, x, s } = cpu;
      this.m.passo();
      if (cpu.s !== s) continue; // è scattato un interrupt: la voce comincia dopo
      if (voce === CHROUT) this.scritto += lettera(a & 0xff);
      if (voce === STROUT) {
        for (let i = ((x << 16) | a) >>> 0; ; i++) {
          const c = i >= 0x800000 ? ROM[i & 0xffff] : ram[i];
          if (c === 0) break;
          this.scritto += lettera(c);
        }
      }
    }
    throw new Error(`Il programma non finisce. Ha scritto: ${this.scritto.slice(-300)}`);
  }

  // Batte delle righe e restituisce ciò che compare. Le lettere restano come sono.
  batti(testo: string, limite?: number): string {
    this.scritto = '';
    for (const l of `${testo}\n`) this.righe.push(codice(l));
    this.esegui(limite);
    return this.scritto;
  }

  // Ritorno da una voce del Kernal con il risultato in A: come LDA e RTL.
  private torna(a: number): void {
    const { cpu, ram } = this.m;
    cpu.pc = ((ram[cpu.s + 1] | (ram[cpu.s + 2] << 8)) + 1) & 0xffff;
    cpu.pbr = ram[cpu.s + 3];
    cpu.s += 3;
    cpu.a = (cpu.a & 0xff00) | a;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file] = process.argv.slice(2);
  if (!file) {
    console.error('Uso: npm run basic -- programma.bas');
    process.exit(1);
  }
  let testo = readFileSync(file, 'utf8').replaceAll('\r', '').trimEnd();
  if (!/^\s*RUN\b/m.test(testo)) testo += '\nRUN';
  const t = new Terminale();
  try {
    t.batti(testo);
  } finally {
    console.log(t.scritto.trim());
  }
}
