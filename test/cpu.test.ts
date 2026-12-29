import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { prova, type Caso } from '../strumenti/prova-cpu.ts';

// Campione da SingleStepTests/65816 (MIT, Copyright Thomas Harte et al.).
const file = new URL('./dati/65816.json.gz', import.meta.url);
const campione: Record<string, Caso[]> = JSON.parse(gunzipSync(readFileSync(file)).toString());

test('256 istruzioni nei due modi, con stato, memoria e cicli del bus', () => {
  const istruzioni = Object.entries(campione);
  assert.equal(istruzioni.length, 512);
  for (const [nome, casi] of istruzioni) {
    for (const caso of casi) assert.equal(prova(caso, parseInt(nome, 16)), null, caso.name);
  }
});
