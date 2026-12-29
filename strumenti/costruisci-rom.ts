// Costruisce la ROM: prepara i dati, assembla i sorgenti in rom/ con ca65 e ld65
// (progetto cc65, https://cc65.github.io) e scrive src/rom/rom.ts.
//   npm run rom
// Se i due programmi non sono nel PATH, indica la cartella in CC65_BIN.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Macchina, FINESTRA, MAPPA, CARATTERI, IMMAGINI } from '../src/demo/macchina.ts';
import { scenaDi, SFUMATURA } from '../src/demo/scene.ts';
import { FONT, GLIFI_ALTI, CODICI_GRAFICI, codice } from '../src/rom/font.ts';
import { CODICI_TASTI } from '../src/macchina/tastiera.ts';
import {
  VOCI, NOMI_VETTORI, FINESTRA as FINESTRA_KERNAL, TABELLA_ESTENSIONI, TASTO_STOP,
  DISPOSITIVO_USCITA, DISPOSITIVO_INGRESSO, indirizzoVoce, indirizzoVettore,
} from '../src/rom/kernal.ts';
import { VOCI_BASIC, MEMORIA_BASIC, indirizzoVoceBasic } from '../src/rom/basic.ts';

const cartella = fileURLToPath(new URL('../rom/', import.meta.url));
const dati = join(cartella, 'dati');
mkdirSync(dati, { recursive: true });
const salva = (nome: string, byte: Uint8Array) => writeFileSync(join(dati, nome), byte);
const parole = (valori: Iterable<number>) => Buffer.from(Uint16Array.from(valori, (v) => v & 0xffff).buffer);

// Costanti e tabelle del Kernal.
const esa = (v: number) => `$${v.toString(16).toUpperCase().padStart(4, '0')}`;
const { BANCO, MAPPA: W_MAPPA, CARATTERI: W_CARATT, SPRITE: W_SPRITE, IMMAGINI: W_IMMAGINI } = FINESTRA_KERNAL;
writeFileSync(join(dati, 'kernal.inc'), `; Generato da strumenti/costruisci-rom.ts a partire da src/rom/kernal.ts.
${VOCI.map((v) => `K_${v} = ${esa(indirizzoVoce(v))}`).join('\n')}
N_VOCI = ${VOCI.length}
${NOMI_VETTORI.map((v) => `V_${v} = ${esa(indirizzoVettore(v))}`).join('\n')}
ESTTAB = ${esa(TABELLA_ESTENSIONI)}
K_STKEY = ${esa(TASTO_STOP)}
K_DFLTO = ${esa(DISPOSITIVO_USCITA)}
K_DFLTN = ${esa(DISPOSITIVO_INGRESSO)}
${Object.entries({ W_BANCO: BANCO, W_MAPPA, W_CARATT, W_SPRITE, W_IMMAGINI }).map(([n, v]) => `${n} = ${esa(v)}`).join('\n')}
`);
writeFileSync(join(dati, 'basic.inc'), `; Generato da strumenti/costruisci-rom.ts a partire da src/rom/basic.ts.
${VOCI_BASIC.map((v) => `B_${v} = ${esa(indirizzoVoceBasic(v))}`).join('\n')}
N_VOCI_BASIC = ${VOCI_BASIC.length}
${Object.entries(MEMORIA_BASIC).map(([n, v]) => `M_${n} = ${esa(v)}`).join('\n')}
`);
salva('font.bin', FONT);
salva('glifi.bin', GLIFI_ALTI);
salva('grafici.bin', CODICI_GRAFICI);
salva('tasti.bin', CODICI_TASTI);

// La grafica della dimostrazione è quella della scena in TypeScript: qui si
// prende com'è in memoria.
const m = new Macchina();
scenaDi('mongolfiere').avvia(m);
const finestra = m.ram.subarray(FINESTRA, FINESTRA + 0x10000);
const TESTO = `${' C24   Linguaggio macchina sulla CPU 65C816   RUN/STOP per uscire'.padEnd(74)}$0000 `;
const mappa = Buffer.from(finestra.subarray(MAPPA + 16 * 160, MAPPA + 25 * 160));
for (let i = 1; i < 8 * 160; i += 2) mappa[i] &= ~7; // il paesaggio passa alla palette 0
[...TESTO].forEach((l, i) => { mappa[8 * 160 + i * 2] = codice(l); mappa[8 * 160 + i * 2 + 1] = 0x22; });
salva('mappa.bin', mappa);
salva('tessere-a.bin', finestra.subarray(CARATTERI, CARATTERI + 32 * 32));
salva('tessere-b.bin', finestra.subarray(CARATTERI + 134 * 32, CARATTERI + 256 * 32));
salva('immagini.bin', finestra.subarray(IMMAGINI, IMMAGINI + 384 + 64));
const palette = Uint16Array.from(m.ppu.palette);
palette.copyWithin(0, 8, 16);
salva('palette.bin', parole(palette));

// Tabelle da $F000: posizione, fase, velocità, attributi, altezza, seno, cielo.
const sprite = Array.from({ length: 128 }, (_, i) => {
  if (i < 60) {
    return {
      x: (i * 173) % 720, fase: (i * 41 % 256) * 2, velocita: 0.9 - i * 0.012,
      attributi: (1 << 10) | ((i % 7) << 13), altezza: 4 + (i * 61) % 118,
    };
  }
  const stormo = Math.floor((i - 60) / 17);
  const n = (i - 60) % 17;
  return {
    x: (700 + stormo * 190 + Math.abs(n - 8) * 11) % 760, fase: 0, velocita: 0.5 + stormo * 0.12,
    attributi: 7 << 13, altezza: 14 + stormo * 27 + n * 3,
  };
});
const tabelle = Buffer.alloc(0x800 + 800);
const metti = (indirizzo: number, valori: number[]) => parole(valori).copy(tabelle, indirizzo - 0xf000);
metti(0xf000, sprite.map((s) => s.x * 64));
metti(0xf100, sprite.map((s) => s.fase));
metti(0xf200, sprite.map((s) => Math.round(s.velocita * 64)));
metti(0xf300, sprite.map((s) => s.attributi));
metti(0xf400, sprite.map((s) => s.altezza));
metti(0xf600, Array.from({ length: 256 }, (_, i) => Math.round(5 * Math.sin(i / 128 * Math.PI))));
metti(0xf800, SFUMATURA.flatMap((c) => [(c & 0xff) << 8, c >> 8]));
salva('tabelle.bin', tabelle);

const programma = (nome: string) => (process.env.CC65_BIN ? join(process.env.CC65_BIN, nome) : nome);
const SORGENTI = ['kernal', 'basic', 'prova'];
for (const nome of SORGENTI) execFileSync(programma('ca65'), ['-o', `${nome}.o`, `${nome}.s`], { cwd: cartella, stdio: 'inherit' });
execFileSync(programma('ld65'), ['-C', 'c24.cfg', '-o', 'c24.bin', '-m', 'c24.map', ...SORGENTI.map((n) => `${n}.o`)], { cwd: cartella, stdio: 'inherit' });

// Cartuccia d'esempio, usata anche dai test.
execFileSync(programma('ca65'), ['-o', 'esempio.o', 'esempio.s'], { cwd: cartella, stdio: 'inherit' });
execFileSync(programma('ld65'), ['-C', 'cartuccia.cfg', '-o', '../test/dati/esempio.bin', 'esempio.o'], { cwd: cartella, stdio: 'inherit' });

const rom = readFileSync(join(cartella, 'c24.bin'));
if (rom.length !== 0x10000) throw new Error(`La ROM è di ${rom.length} byte invece di 65536`);

// Nel modulo si scrivono solo le pagine usate, senza quelle piene di $FF.
const blocchi: { inizio: number; fine: number }[] = [];
for (let i = 0; i < rom.length; i += 256) {
  const pagina = rom.subarray(i, i + 256);
  if (pagina.every((b) => b === 0xff)) continue;
  const ultimo = blocchi.at(-1);
  if (ultimo && ultimo.fine === i) ultimo.fine = i + 256;
  else blocchi.push({ inizio: i, fine: i + 256 });
}
writeFileSync(new URL('../src/rom/rom.ts', import.meta.url), `// ROM interna da 64 KB. File generato da strumenti/costruisci-rom.ts: non modificarlo.

export const ROM = new Uint8Array(0x10000).fill(0xff);
const BLOCCHI: [number, string][] = [
${blocchi.map((b) => `  [0x${b.inizio.toString(16)}, '${rom.subarray(b.inizio, b.fine).toString('base64')}'],`).join('\n')}
];
for (const [inizio, dati] of BLOCCHI) {
  ROM.set(Uint8Array.from(atob(dati), (c) => c.charCodeAt(0)), inizio);
}
`);
const usati = (inizio: number, fine: number) => rom.subarray(inizio, fine).reduce((n, b) => n + (b === 0xff ? 0 : 1), 0);
console.log(`ROM pronta. Byte diversi da $FF: BASIC ${usati(0, 0x4000)}, Kernal ${usati(0xc000, 0x10000)}, dimostrazione ${usati(0x4400, 0xc000)}`);
