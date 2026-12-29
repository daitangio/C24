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

test('caricamento forzato: il contatore prende il latch e il bit 4 non resta scritto', () => {
  const c = new Cia(1_022_727);
  c.scrivi(CIA.TBLO, 0x40);
  c.scrivi(CIA.TBHI, 0x12);
  c.scrivi(CIA.CRB, 0x01);
  passa(c, 100);
  c.scrivi(CIA.CRB, 0x10); // fermo, con caricamento
  c.clock();
  assert.deepEqual([c.leggi(CIA.TBLO), c.leggi(CIA.TBHI)], [0x40, 0x12]);
  assert.equal(c.leggi(CIA.CRB), 0);
});

test('scrivere il byte alto carica il contatore solo a timer fermo', () => {
  const c = avvia(0x1234, 0x00);
  assert.deepEqual([c.leggi(CIA.TALO), c.leggi(CIA.TAHI)], [0x34, 0x12]);
  c.scrivi(CIA.CRA, 0x01);
  passa(c, 10);
  c.scrivi(CIA.TALO, 0x00);
  c.scrivi(CIA.TAHI, 0x40);
  passa(c, 10);
  assert.equal(c.leggi(CIA.TAHI), 0x12, 'in moto il nuovo valore aspetta il prossimo giro');
});

// Fronti su CNT, con il tempo perché attraversino la catena del timer.
const cnt = (c: Cia, livello: boolean) => { c.cnt = livello; passa(c, 8); };

test('il timer A può contare i fronti in salita di CNT', () => {
  const c = avvia(0xff, 0x31); // caricamento, avvio, ingresso da CNT
  const conta = () => 0xff - c.leggi(CIA.TALO);
  passa(c, 14);
  assert.equal(conta(), 0, 'il clock non conta');
  cnt(c, false);
  assert.equal(conta(), 0, 'il fronte in discesa non conta');
  cnt(c, true);
  passa(c, 8);
  assert.equal(conta(), 1, 'un fronte in salita conta una volta sola');
  cnt(c, false);
  cnt(c, true);
  assert.equal(conta(), 2);
  // Un fronte arrivato mentre il timer contava il clock non si recupera dopo.
  c.scrivi(CIA.CRA, 0x00);
  cnt(c, false);
  cnt(c, true);
  c.scrivi(CIA.CRA, 0x21);
  passa(c, 8);
  assert.equal(conta(), 2);
});

test('il timer B conta i fronti di CNT, ma non da fermo', () => {
  for (const [crb, contati] of [[0x31, 1], [0x30, 0]]) {
    const c = new Cia(1_022_727);
    c.scrivi(CIA.TBLO, 0xff);
    c.scrivi(CIA.TBHI, 0);
    c.scrivi(CIA.CRB, crb);
    passa(c, 14);
    cnt(c, false);
    cnt(c, true);
    assert.equal(0xff - c.leggi(CIA.TBLO), contati);
    assert.equal(c.leggi(CIA.TBHI), 0);
  }
});

test('in cascata CNT può fare da cancello al timer B', () => {
  const contati = (crb: number, livello: boolean) => {
    const c = new Cia(1_022_727);
    c.cnt = livello;
    c.scrivi(CIA.TBLO, 0xff);
    c.scrivi(CIA.TBHI, 0);
    c.scrivi(CIA.CRB, crb);
    c.scrivi(CIA.TALO, 2);
    c.scrivi(CIA.TAHI, 0);
    c.scrivi(CIA.CRA, 0x11);
    passa(c, 60);
    return 0xff - c.leggi(CIA.TBLO);
  };
  const libero = contati(0x41, true);
  assert.ok(libero > 10);
  assert.equal(contati(0x41, false), libero, 'senza cancello CNT non conta');
  assert.equal(contati(0x61, true), libero);
  assert.equal(contati(0x61, false), 0);
  assert.equal(contati(0x60, true), 0, 'timer B fermo');
});

test('timer B in cascata: arriva a zero, si ricarica e, una volta sola, si ferma', () => {
  // A passa ogni 10 cicli e B conta 3 passaggi: insieme un timer da 32 bit, con periodo 10 × 4.
  const prepara = (crb: number) => avvia(9, 0x11, (x) => {
    x.scrivi(CIA.ICR, 0x82);
    x.scrivi(CIA.TBLO, 3);
    x.scrivi(CIA.TBHI, 0);
    x.scrivi(CIA.CRB, crb);
  });
  const interrupt = (c: Cia, cicli: number) => {
    const quando: number[] = [];
    for (let i = 0; i < cicli; i++) { c.clock(); if (c.irq) { quando.push(i); c.leggi(CIA.ICR); } }
    return quando;
  };
  const quando = interrupt(prepara(0x41), 420);
  assert.equal(quando.length, 10);
  for (let i = 1; i < quando.length; i++) assert.equal(quando[i] - quando[i - 1], 40);
  const c = prepara(0x49);
  assert.equal(interrupt(c, 420).length, 1);
  assert.deepEqual([c.leggi(CIA.TBLO), c.leggi(CIA.CRB) & 1], [3, 0], 'resta fermo al valore di partenza');
});

test('seriale in uscita: otto bit, uno ogni due passaggi del timer A, poi l\'interrupt', () => {
  const c = avvia(9, 0x51, (x) => x.scrivi(CIA.ICR, 0x88)); // uscita seriale, un passaggio ogni 10 cicli
  c.scrivi(CIA.SDR, 0xa5);
  assert.equal(c.leggi(CIA.SDR), 0xa5);
  let cicli = 0;
  while (!c.irq && cicli < 1000) { c.clock(); cicli++; }
  assert.ok(cicli >= 160 && cicli < 175, `${cicli} cicli`);
  assert.equal(c.leggi(CIA.ICR) & 0x88, 0x88);
  passa(c, 400);
  assert.equal(c.irq, false, 'senza un altro byte non succede più nulla');

  const ingresso = avvia(9, 0x11);
  ingresso.scrivi(CIA.SDR, 0xa5);
  passa(ingresso, 400);
  assert.equal(ingresso.leggi(CIA.ICR) & 0x08, 0, 'in ingresso il timer non spedisce');
});

test('sveglia: scatta solo quando coincide tutta l\'ora, e non cambia l\'orologio', () => {
  const SCATTA = 4;
  const imposta = (c: Cia, valori: number[]) => [CIA.ORE, CIA.MINUTI, CIA.SECONDI, CIA.DECIMI].forEach((r, i) => c.scrivi(r, valori[i]));
  const ora = [0x05, 0x10, 0x20, 0x04];
  for (const [sveglia, scatta] of [
    [[0x05, 0x10, 0x20, 0x05], true], [[0x85, 0x10, 0x20, 0x05], false], [[0x05, 0x11, 0x20, 0x05], false],
    [[0x05, 0x10, 0x21, 0x05], false], [[0x05, 0x10, 0x20, 0x06], false],
  ] as [number[], boolean][]) {
    const c = new Cia(1_022_727);
    imposta(c, ora);
    c.scrivi(CIA.CRB, 0x80);
    imposta(c, sveglia);
    c.scrivi(CIA.CRB, 0x00);
    assert.deepEqual([CIA.ORE, CIA.MINUTI, CIA.SECONDI, CIA.DECIMI].map((r) => c.leggi(r)), ora);
    assert.equal(c.leggi(CIA.ICR), 0);
    c.passaDecimo();
    assert.equal(c.leggi(CIA.ICR), scatta ? SCATTA : 0, sveglia.join());
  }
});

test('l\'orologio si ferma scrivendo le ore, riparte dai decimi e segue il clock', () => {
  const c = new Cia(1000); // un decimo ogni 100 cicli
  c.scrivi(CIA.ORE, 0x09);
  passa(c, 1000);
  assert.deepEqual([c.leggi(CIA.ORE), c.leggi(CIA.DECIMI)], [0x09, 0]);
  c.scrivi(CIA.MINUTI, 0x59);
  c.scrivi(CIA.SECONDI, 0x58);
  c.scrivi(CIA.DECIMI, 0);
  passa(c, 1000);
  assert.deepEqual([c.leggi(CIA.SECONDI), c.leggi(CIA.DECIMI)], [0x59, 0], 'un secondo dopo');
  passa(c, 350);
  assert.equal(c.leggi(CIA.DECIMI), 3);
  passa(c, 700);
  assert.deepEqual([CIA.ORE, CIA.MINUTI, CIA.SECONDI].map((r) => c.leggi(r)), [0x10, 0, 0], 'dopo le 9 vengono le 10, in BCD');
});

test('FLAG alza il bit 4; la maschera si accende e si spegne un bit per volta', () => {
  const c = new Cia(1_022_727);
  const fronte = () => { c.fronteFlag(); passa(c, 3); return c.irq; };
  assert.equal(fronte(), false);
  assert.equal(c.leggi(CIA.ICR), 0x10);
  c.scrivi(CIA.ICR, 0x91); // accende FLAG e timer A
  assert.equal(fronte(), true);
  assert.equal(c.leggi(CIA.ICR), 0x90);
  c.scrivi(CIA.ICR, 0x01); // spegne solo il timer A
  assert.equal(fronte(), true);
  c.leggi(CIA.ICR);
  c.scrivi(CIA.ICR, 0x10);
  assert.equal(fronte(), false);
  c.scrivi(CIA.ICR, 0x81);
  assert.equal(fronte(), false, 'accendere il timer A non accende FLAG');
});

test('reset: porte in ingresso, timer fermi, interrupt e orologio azzerati', () => {
  const c = avvia(5, 0x11, (x) => { x.scrivi(CIA.ICR, 0x9f); x.scrivi(CIA.PRA, 0); x.scrivi(CIA.DDRA, 0xff); x.scrivi(CIA.SDR, 7); });
  c.scrivi(CIA.MINUTI, 0x12);
  passa(c, 50);
  assert.equal(c.irq, true);
  c.reset();
  assert.equal(c.irq, false);
  assert.deepEqual([CIA.PRA, CIA.PRB, CIA.DDRA, CIA.DDRB].map((r) => c.leggi(r)), [0xff, 0xff, 0, 0]);
  assert.deepEqual([CIA.TALO, CIA.TAHI, CIA.TBLO, CIA.TBHI].map((r) => c.leggi(r)), [0xff, 0xff, 0xff, 0xff]);
  assert.deepEqual([CIA.MINUTI, CIA.SDR, CIA.CRA, CIA.CRB].map((r) => c.leggi(r)), [0, 0, 0, 0]);
  c.fronteFlag();
  passa(c, 50);
  assert.equal(c.irq, false, 'anche la maschera è azzerata');
  assert.equal(c.leggi(CIA.TALO), 0xff);
});
