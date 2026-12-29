import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/chip/parametri.js';

test('ogni linea offre 182 accessi, 92 dei quali per gli sprite', () => {
  assert.equal(P.ACCESSI_PER_LINEA, 182);
  assert.equal(P.ACCESSI_SPRITE, 92);
});

test('30 sprite 32×32 e 2 sprite 8×8 riempiono esattamente la linea', () => {
  const { accessi, perLinea } = P.SPRITE;
  assert.equal(30 * accessi[32] + 2 * accessi[8], P.ACCESSI_SPRITE);
  assert.equal(30 + 2, perLinea);
  assert.ok(31 * accessi[32] > P.ACCESSI_SPRITE);
});

test('la mappa si legge in anticipo in 8 linee', () => {
  assert.equal(P.ACCESSI_MAPPA * 8 * P.BYTE_PER_ACCESSO, P.COLONNE * 2);
});

test('nella finestra da 64 KB restano 136 immagini 32×32', () => {
  const libero =
    P.FINESTRA - P.BYTE_MAPPA - P.BYTE_CARATTERI - P.BYTE_TABELLA_SPRITE;
  assert.equal(libero, 52576);
  assert.equal(Math.floor(libero / P.SPRITE.byteImmagine[32]), 136);
});

test('nel VBlank NTSC restano almeno 10.650 accessi', () => {
  const totale = (P.LINEE.NTSC - P.ALTEZZA) * P.ACCESSI_PER_LINEA;
  const tabella = P.BYTE_TABELLA_SPRITE / P.BYTE_PER_ACCESSO;
  const refresh = (P.LINEE.NTSC - P.ALTEZZA) * P.ACCESSI_REFRESH;
  const primaRiga = (P.COLONNE * 2) / P.BYTE_PER_ACCESSO;
  assert.equal(totale - tabella - refresh - primaRiga - P.ACCESSI_SPRITE, 10650);
});
