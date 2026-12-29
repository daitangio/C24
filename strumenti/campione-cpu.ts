// Prepara il campione di prove della CPU usato da npm test: 4 casi per ogni
// istruzione e modo, presi dalla raccolta completa.
//   node strumenti/campione-cpu.ts /percorso/65816/v1

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const cartella = process.argv[2];
if (!cartella) throw new Error('Indica la cartella delle prove');
const campione: Record<string, unknown[]> = {};
for (const file of readdirSync(cartella).sort()) {
  const prove = JSON.parse(readFileSync(join(cartella, file), 'utf8'));
  campione[file.replace('.json', '')] = prove.slice(0, 4);
}
writeFileSync(new URL('../test/dati/65816.json.gz', import.meta.url), gzipSync(JSON.stringify(campione), { level: 9 }));
