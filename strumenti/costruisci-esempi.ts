// Prepara il nastro di esempi della pagina: batte i programmi di esempi/ nel BASIC
// dell'emulatore, li prende dalla memoria e scrive src/demo/esempi.ts.
//   npm run esempi

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { inPrg } from '../src/macchina/nastro.ts';
import { MEMORIA_BASIC } from '../src/rom/basic.ts';
import { Terminale } from './basic.ts';

const CARTELLA = new URL('../esempi/', import.meta.url);
const { PROGRAMMA } = MEMORIA_BASIC;

// Un programma BASIC come file PRG.
export function compila(sorgente: string): Uint8Array {
  const t = new Terminale();
  const uscita = t.batti(sorgente.trimEnd());
  if (uscita.includes('ERROR')) throw new Error(uscita.trim());
  const { ram } = t.m;
  let fine: number = PROGRAMMA;
  while (ram[fine + 1] !== 0) fine = (PROGRAMMA & 0xff0000) | ram[fine] | (ram[fine + 1] << 8);
  return inPrg({ tipo: 1, nome: new Uint8Array(), inizio: PROGRAMMA & 0xffff, dati: ram.slice(PROGRAMMA, fine + 2) });
}

export function modulo(): string {
  const voci = readdirSync(CARTELLA).filter((f) => f.endsWith('.bas')).sort().map((f) => {
    const listato = readFileSync(new URL(f, CARTELLA), 'utf8').trimEnd();
    const prg = Buffer.from(compila(listato));
    const righe = listato.split('\n').map((r) => `      ${JSON.stringify(r)},`);
    return `  ${f.slice(0, -4).toUpperCase()}: {
    prg: '${prg.toString('base64')}',
    listato: [
${righe.join('\n')}
    ].join('\\n'),
  },`;
  });
  return `// Programmi di esempi/, come file PRG e come testo. Generato da strumenti/costruisci-esempi.ts.

export const ESEMPI = {
${voci.join('\n')}
} as const;
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(new URL('../src/demo/esempi.ts', import.meta.url), modulo());
  console.log('Esempi pronti in src/demo/esempi.ts');
}
