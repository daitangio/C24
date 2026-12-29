// Confronta la CPU con le prove di SingleStepTests/65816: stato finale, memoria e
// ogni ciclo del bus. Usato da npm test con un campione; per tutti i 5 milioni di
// casi: git clone https://github.com/SingleStepTests/65816
//       npm run prova-cpu -- 65816/v1

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import Cpu65816 from '../src/cpu/cpu65816.ts';

// WDM, WAI e STP: lo stato è giusto, ma la raccolta descrive i cicli interni in
// altro modo. Il C24 non dipende da questa differenza.
const CICLI_DIVERSI = new Set([0x42, 0xcb, 0xdb]);

type Memoria = [indirizzo: number, valore: number][];

interface Stato {
  a: number; x: number; y: number; s: number; d: number;
  pc: number; pbr: number; dbr: number; p: number; e: number;
  ram: Memoria;
}

export interface Caso {
  name: string;
  initial: Stato;
  final: Stato;
  cycles: [indirizzo: number, valore: number | null, segnali: string][];
}

const REGISTRI = ['a', 'x', 'y', 's', 'd', 'pc', 'pbr', 'dbr'] as const;

const ram = new Uint8Array(1 << 24);
let diario: ([indirizzo: number, valore: number, tipo: 'r' | 'w'] | null)[] = [];
const cpu = new Cpu65816({
  read(a) { diario.push([a, ram[a], 'r']); return ram[a]; },
  write(a, v) { diario.push([a, v, 'w']); ram[a] = v; },
  idle() { diario.push(null); },
});

// Restituisce null se la prova è superata, altrimenti "stato" o "cicli".
export function prova(caso: Caso, istruzione: number): 'stato' | 'cicli' | null {
  const { initial: i, final: f, cycles } = caso;
  for (const [a, v] of i.ram) ram[a] = v;
  Object.assign(cpu, { e: !!i.e, a: i.a, x: i.x, y: i.y, s: i.s, d: i.d, pc: i.pc, pbr: i.pbr, dbr: i.dbr, waiting: false, stopped: false, cycles: 0 });
  cpu.setP(i.p);
  diario = [];
  const blocco = istruzione === 0x44 || istruzione === 0x54;
  do cpu.step(); while (blocco && cpu.cycles < cycles.length);

  const stato = REGISTRI.every((r) => cpu[r] === f[r])
    && cpu.getP() === f.p && Number(cpu.e) === f.e
    && f.ram.every(([a, v]) => ram[a] === v);
  const cicli = CICLI_DIVERSI.has(istruzione) || (diario.length === cycles.length && cycles.every(([a, v, segnali], n) => {
    const valido = segnali[0] === 'd' || segnali[1] === 'p';
    const nostro = diario[n];
    if (!valido || !nostro) return !valido && !nostro;
    return nostro[0] === a && (v === null || nostro[1] === v) && nostro[2] === segnali[3];
  }));

  for (const [a] of i.ram) ram[a] = 0;
  for (const passo of diario) if (passo) ram[passo[0]] = 0;
  return stato ? (cicli ? null : 'cicli') : 'stato';
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cartella = process.argv[2];
  if (!cartella) throw new Error('Indica la cartella delle prove');
  let totale = 0;
  const errori = { stato: 0, cicli: 0 };
  for (const file of readdirSync(cartella).sort()) {
    const trovati = { stato: 0, cicli: 0 };
    const casi: Caso[] = JSON.parse(readFileSync(join(cartella, file), 'utf8'));
    for (const caso of casi) {
      const esito = prova(caso, parseInt(file, 16));
      if (esito) trovati[esito]++;
    }
    totale += casi.length;
    errori.stato += trovati.stato;
    errori.cicli += trovati.cicli;
    if (trovati.stato || trovati.cicli) console.log(`${file}: stato ${trovati.stato}, cicli ${trovati.cicli}`);
  }
  console.log(`${totale} prove: ${errori.stato} con stato diverso, ${errori.cicli} con soli cicli diversi`);
}
