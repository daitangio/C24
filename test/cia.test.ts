// Prove della CIA. I casi e i valori attesi vengono da test/cia_test.c di
// ChronoCoders/C64 (licenza MIT, vedi src/chip/LICENZA-ChronoCoders-C64.txt).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Cia, CIA } from '../src/chip/cia.ts';

const avvia = (latch: number, cra: number, prima?: (c: Cia) => void): Cia => {
  const c = new Cia(1_022_727);
  prima?.(c);
  c.scrivi(CIA.TALO, latch & 0xff);
  c.scrivi(CIA.TAHI, latch >> 8);
  c.scrivi(CIA.CRA, cra);
  return c;
};
const passa = (c: Cia, cicli: number) => { for (let i = 0; i < cicli; i++) c.clock(); };

test('timer A continuo: con latch 2 si legge 2, 2, 1 (Lorenz, CIA1TAB)', () => {
  const c = avvia(2, 0x11);
  passa(c, 6);
  const letti = Array.from({ length: 9 }, () => { c.clock(); return c.leggi(CIA.TALO); });
  assert.deepEqual(letti.slice(0, 6), letti.slice(3));
  assert.deepEqual([...letti].sort(), [1, 1, 1, 2, 2, 2, 2, 2, 2]);
});

test('un timer continuo ha periodo latch + 1', () => {
  const c = avvia(99, 0x11, (x) => x.scrivi(CIA.ICR, 0x81));
  let interrupt = 0;
  for (let i = 0; i < 10_010; i++) {
    c.clock();
    if (c.irq) { interrupt++; c.leggi(CIA.ICR); }
  }
  assert.equal(interrupt, 100);
});

test('una volta sola: il timer si ferma e alza il flag', () => {
  const c = avvia(3, 0x19);
  passa(c, 12);
  assert.equal(c.leggi(CIA.CRA) & 1, 0);
  assert.equal(c.leggi(CIA.ICR), 1);
});

test('timer B in cascata conta i passaggi del timer A', () => {
  const c = avvia(9, 0x11, (x) => {
    x.scrivi(CIA.TBLO, 0xff);
    x.scrivi(CIA.TBHI, 0);
    x.scrivi(CIA.CRB, 0x41);
  });
  passa(c, 10 * 20 + 8);
  assert.equal(0xff - c.leggi(CIA.TBLO), 20);
});

test('la linea di interrupt segue il flag con un ciclo di ritardo', () => {
  const nuovo = () => avvia(3, 0x19, (x) => x.scrivi(CIA.ICR, 0x81));
  let quando = 0;
  for (let k = 1; k <= 12 && !quando; k++) {
    const c = nuovo();
    passa(c, k);
    if (c.leggi(CIA.ICR) & 1) quando = k;
  }
  const c = nuovo();
  passa(c, quando);
  assert.equal(c.irq, false);
  c.clock();
  assert.equal(c.irq, true);
  assert.equal(c.leggi(CIA.ICR), 0x81);
  assert.equal(c.irq, false, 'la lettura libera la linea');
});

test('una sorgente mascherata alza il flag ma non la linea', () => {
  const c = avvia(2, 0x11);
  passa(c, 20);
  assert.equal(c.irq, false);
  assert.equal(c.leggi(CIA.ICR), 1);
});

test('orologio: riporti BCD, AM/PM e lettura congelata', () => {
  const c = new Cia(1_022_727);
  const regola = (o: number, m: number, s: number, d: number) => {
    c.scrivi(CIA.ORE, o); c.scrivi(CIA.MINUTI, m); c.scrivi(CIA.SECONDI, s); c.scrivi(CIA.DECIMI, d);
  };
  const ora = () => [CIA.ORE, CIA.MINUTI, CIA.SECONDI, CIA.DECIMI].map((r) => c.leggi(r));
  regola(0x11, 0x59, 0x59, 9);
  c.passaDecimo();
  assert.deepEqual(ora(), [0x92, 0, 0, 0], 'le 11:59 diventano le 12 PM');
  regola(0x92, 0x59, 0x59, 9);
  assert.equal(c.leggi(CIA.ORE), 0x92);
  c.passaDecimo();
  assert.equal(c.leggi(CIA.SECONDI), 0x59, 'la lettura delle ore congela il resto');
  c.leggi(CIA.DECIMI);
  assert.deepEqual(ora(), [0x81, 0, 0, 0]);
});

test('le porte passano dai piedini, un ingresso libero vale 1', () => {
  const c = new Cia(1_022_727, (a, b) => [a, b & (a & 1 ? 0xff : 0xfb)]);
  c.scrivi(CIA.DDRA, 0xff);
  c.scrivi(CIA.PRA, 0xff);
  assert.equal(c.leggi(CIA.PRB), 0xff);
  c.scrivi(CIA.PRA, 0xfe);
  assert.equal(c.leggi(CIA.PRB), 0xfb);
});
