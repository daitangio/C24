// Formati del nastro: file TAP, programmi in impulsi e viceversa.
//
// La codifica dei programmi e la loro ricerca nel nastro derivano da c64util 1.6.0 di
// Shayan Ostadhassan, con licenza MIT (vedi LICENZA-c64util.txt in questa cartella).
//   https://github.com/shayanoh/c64util, file tapePulseGeneratorKernal e tapePulseDecoder
// Qui c'è solo il formato del Kernal, senza turbo loader, e la lettura restituisce anche
// i file di dati.
//
// Un nastro è un elenco di durate, una per impulso, nell'unità dei file TAP: cicli del
// clock del C64 PAL.

export const CLOCK_TAP = 985_248;
export type Impulsi = number[];

const FIRMA = 'C64-TAPE-RAW';
const INTESTAZIONE = 20;
const LUNGHISSIMO = 255 * 8; // nei TAP versione 0, uno 0 dice solo "più di così"

export function leggiTap(file: Uint8Array): Impulsi {
  if (file.length < INTESTAZIONE || String.fromCharCode(...file.subarray(0, 12)) !== FIRMA) {
    throw new Error('Non è un file TAP del C64');
  }
  const versione = file[12];
  if (versione > 1) throw new Error(`I file TAP di versione ${versione} non sono supportati`);
  const impulsi: Impulsi = [];
  for (let i = INTESTAZIONE; i < file.length; i++) {
    if (file[i] !== 0) {
      impulsi.push(file[i] * 8);
    } else if (versione === 0) {
      impulsi.push(LUNGHISSIMO);
    } else {
      if (i + 3 >= file.length) break;
      impulsi.push(file[i + 1] | (file[i + 2] << 8) | (file[i + 3] << 16));
      i += 3;
    }
  }
  return impulsi;
}

export function scriviTap(impulsi: Impulsi): Uint8Array<ArrayBuffer> {
  const dati: number[] = [];
  for (const durata of impulsi) {
    const otto = Math.max(1, Math.round(durata / 8));
    if (otto < 256) {
      dati.push(otto);
    } else {
      for (let resto = Math.round(durata); resto > 0; resto -= 0xffffff) {
        const d = Math.min(resto, 0xffffff);
        dati.push(0, d & 0xff, (d >> 8) & 0xff, d >> 16);
      }
    }
  }
  const file = new Uint8Array(INTESTAZIONE + dati.length);
  file.set([...FIRMA].map((l) => l.charCodeAt(0)));
  file[12] = 1;
  new DataView(file.buffer).setUint32(16, dati.length, true);
  file.set(dati, INTESTAZIONE);
  return file;
}

// Tipi di testata: 1 programma rilocabile, 3 a indirizzo fisso, 4 file di dati.
export interface FileNastro { tipo: 1 | 3 | 4; nome: Uint8Array; inizio: number; dati: Uint8Array }
// Un file trovato in un nastro, e l'impulso da cui comincia.
export interface FileTrovato extends FileNastro { da: number }

const BREVE = 48 * 8;
const MEDIO = 67 * 8;
const LUNGO = 85 * 8;
const TESTATA = 192;
const NOME = 16;
const SPAZIO = 0x20;

// Un programma pronto da leggere con LOAD. I tratti iniziali sono più brevi di quelli di un
// vero SAVE, ma bastano.
export function impulsiDi({ tipo, nome, inizio, dati }: FileNastro): Impulsi {
  const impulsi: Impulsi = [];
  const brevi = (n: number) => { for (let i = 0; i < n; i++) impulsi.push(BREVE); };
  const byte = (v: number) => {
    impulsi.push(LUNGO, MEDIO);
    let parita = 1;
    for (let i = 0; i < 8; i++) {
      const bit = (v >> i) & 1;
      parita ^= bit;
      impulsi.push(...(bit ? [MEDIO, BREVE] : [BREVE, MEDIO]));
    }
    impulsi.push(...(parita ? [MEDIO, BREVE] : [BREVE, MEDIO]));
  };
  const blocco = (contenuto: Uint8Array) => {
    for (const primo of [0x89, 0x09]) {
      for (let i = 0; i < 9; i++) byte(primo - i);
      contenuto.forEach(byte);
      byte(contenuto.reduce((somma, b) => somma ^ b, 0));
      impulsi.push(LUNGO, BREVE);
      brevi(60);
    }
  };
  const testata = new Uint8Array(TESTATA).fill(SPAZIO);
  const fine = inizio + dati.length;
  testata.set([tipo, inizio & 0xff, inizio >> 8, fine & 0xff, fine >> 8, ...nome.subarray(0, NOME)]);
  brevi(5000);
  blocco(testata);
  brevi(1500);
  blocco(dati);
  brevi(500);
  return impulsi;
}

const INIZIO_BASIC = 0x0801;

// Un file PRG comincia con il suo indirizzo. Se è quello del BASIC è un programma BASIC.
export function daPrg(prg: Uint8Array, nome: Uint8Array): FileNastro {
  if (prg.length < 3) throw new Error('Il file PRG è vuoto');
  const inizio = prg[0] | (prg[1] << 8);
  return { tipo: inizio === INIZIO_BASIC ? 1 : 3, nome, inizio, dati: prg.subarray(2) };
}

export function inPrg({ inizio, dati }: FileNastro): Uint8Array<ArrayBuffer> {
  const prg = new Uint8Array(dati.length + 2);
  prg.set([inizio & 0xff, inizio >> 8]);
  prg.set(dati, 2);
  return prg;
}

// ---- Dal nastro ai file -------------------------------------------------------------------
const MAX_BREVE = 460;
const MAX_MEDIO = 608;
const MAX_LUNGO = 10_000;
type Classe = 'B' | 'M' | 'L' | '-';
const classe = (d: number): Classe => (d <= MAX_BREVE ? 'B' : d <= MAX_MEDIO ? 'M' : d <= MAX_LUNGO ? 'L' : '-');

// I file scritti nel nastro, letti dalla prima copia di ogni blocco. Non corregge gli
// errori: serve per i nastri dell'emulatore, che non ne hanno.
export function fileDi(impulsi: Impulsi): FileTrovato[] {
  const classi = impulsi.map(classe).join('');
  const blocchi: Uint8Array[] = [];
  const inizi: number[] = [];
  for (const trovato of classi.matchAll(/B{10,}(?=LM)/g)) {
    const byte: number[] = [];
    let i = trovato.index + trovato[0].length;
    for (; classi.startsWith('LM', i); i += 20) {
      const bit = classi.slice(i + 2, i + 18).match(/BM|MB/g);
      if (bit?.length !== 8) break;
      byte.push(bit.reduce((v, b, n) => v | (b === 'MB' ? 1 << n : 0), 0));
    }
    if (byte[0] !== 0x89 || byte[8] !== 0x81) continue;
    blocchi.push(Uint8Array.from(byte.slice(9, -1)));
    inizi.push(trovato.index);
  }
  const file: FileTrovato[] = [];
  for (let i = 0; i < blocchi.length; i++) {
    const b = blocchi[i];
    const [tipo] = b;
    if (b.length !== TESTATA || (tipo !== 1 && tipo !== 3 && tipo !== 4)) continue;
    let lunghezza = NOME;
    while (lunghezza > 0 && b[4 + lunghezza] === SPAZIO) lunghezza--;
    const voce = { tipo, nome: b.slice(5, 5 + lunghezza), inizio: tipo === 4 ? 0 : b[1] | (b[2] << 8), da: inizi[i] } as const;
    if (tipo !== 4) {
      const dati = blocchi[++i];
      if (dati) file.push({ ...voce, dati });
      continue;
    }
    const dati: number[] = [];
    while (blocchi[i + 1]?.length === TESTATA && blocchi[i + 1][0] === 2) dati.push(...blocchi[++i].subarray(1));
    const fine = dati.indexOf(0);
    file.push({ ...voce, dati: Uint8Array.from(fine < 0 ? dati : dati.slice(0, fine)) });
  }
  return file;
}
