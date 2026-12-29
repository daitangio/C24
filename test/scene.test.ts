import test from 'node:test';
import assert from 'node:assert/strict';
import { Macchina } from '../src/demo/macchina.ts';
import { SCENE, scenaDi, eseguiScena } from '../src/demo/scene.ts';

const esegui = (id: string, quadri: number) => {
  const m = new Macchina();
  const scena = scenaDi(id).avvia(m);
  for (let t = 0; t < quadri; t++) eseguiScena(m, scena, t);
  return m.ppu;
};

test('tutte le scene partono e disegnano qualcosa', () => {
  for (const { id } of SCENE) {
    const colori = new Set(esegui(id, 3).pixel);
    assert.ok(colori.size > 4, id);
  }
});

test('la scena "Linea piena" usa 182 accessi e non perde sprite', () => {
  const ppu = esegui('piena', 40);
  assert.equal(Math.max(...ppu.uso.sprite), 92);
  assert.equal(Math.max(...ppu.saltatiLinea), 0);
});

test('la scena "Troppi sprite" supera il limite', () => {
  const ppu = esegui('troppi', 400);
  assert.ok(Math.max(...ppu.saltatiLinea) > 0);
});

test('la scena "Mongolfiere" sta nei limiti', () => {
  const m = new Macchina();
  const scena = scenaDi('mongolfiere').avvia(m);
  eseguiScena(m, scena, 0); // il primo quadro mostra ancora la tabella vuota
  for (let t = 0; t < 1500; t += 25) {
    eseguiScena(m, scena, t);
    assert.equal(Math.max(...m.ppu.saltatiLinea), 0, `quadro ${t}`);
  }
});
