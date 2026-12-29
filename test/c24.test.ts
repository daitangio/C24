import test from 'node:test';
import assert from 'node:assert/strict';
import { C24, type Opzioni } from '../src/macchina/c24.ts';
import { ROM } from '../src/rom/rom.ts';

// ROM minima: programma all'indirizzo $00:E000, interrupt nativo a $00:F000.
function macchina(programma: number[], { interrupt = [0x40], ...altro }: Partial<Opzioni> & { interrupt?: number[] } = {}) {
  const rom = new Uint8Array(0x10000).fill(0xea);
  rom.set(programma, 0xe000);
  rom.set(interrupt, 0xf000);
  rom.set([0x00, 0xf0], 0xffee);
  rom.set([0x00, 0xe0], 0xfffc);
  return new C24({ rom, ...altro });
}
const FERMA = 0xdb; // STP
const esegui = (m: C24) => { while (!m.cpu.stopped) m.passo(); };

test('la CPU parte dal vettore di reset, in modo emulazione', () => {
  const m = macchina([FERMA]);
  assert.equal(m.cpu.pc, 0xe000);
  assert.equal(m.cpu.e, true);
});

test('la mappa della memoria', () => {
  const cartuccia = new Uint8Array(0x20000);
  cartuccia[0x10003] = 77;
  const m = macchina([FERMA], { cartuccia });
  m.scrivi(0x0f1234, 11);
  assert.equal(m.leggi(0x0f1234), 11);
  assert.equal(m.leggi(0x101234), 0x10, 'nei banchi liberi resta il numero di banco');
  assert.equal(m.leggi(0x410003), 77);
  assert.equal(m.leggi(0x7f0003), 77, 'la cartuccia si ripete');
  assert.equal(m.leggi(0x80e000), FERMA);
  assert.equal(m.leggi(0xffe000), FERMA, 'la ROM si ripete');
  assert.equal(m.leggi(0x00e000), FERMA, 'gli ultimi 8 KB sono anche nel banco 0');
  m.inserisci(null);
  assert.equal(m.leggi(0x400000), 0x40, 'senza cartuccia non si legge la firma');
});

test('sotto la ROM del banco 0 le scritture vanno in RAM', () => {
  const m = macchina([FERMA]);
  m.scrivi(0x00e000, 5);
  assert.equal(m.leggi(0x00e000), FERMA);
  assert.equal(m.ram[0xe000], 5);
});

test('una linea dura 182 cicli, un quadro 47.684', () => {
  const m = macchina([0x80, 0xfe]); // BRA su se stessa
  m.eseguiQuadro();
  const inizio = m.cicli;
  for (let i = 0; i < 10; i++) m.eseguiQuadro();
  assert.ok(Math.abs(m.cicli - inizio - 476840) < 4);
});

test('un accesso a SID e CIA costa da 3 a 6 cicli, uno al chip video ne costa 1', () => {
  for (const standard of ['NTSC', 'PAL'] as const) {
    const m = macchina([FERMA], { standard });
    const costi = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const prima = m.cicli;
      m.leggi(0xd400);
      costi.add(m.cicli - prima);
      for (let k = 0; k < i % 7; k++) m.passaCiclo();
    }
    assert.ok(Math.min(...costi) >= 3 && Math.max(...costi) <= 6, [...costi].join());
    const prima = m.cicli;
    m.leggi(0xd001);
    assert.equal(m.cicli - prima, 1);
  }
});

test('WAI aspetta l\'interrupt di linea del chip video', () => {
  const m = macchina([
    0x18, 0xfb,             // CLC, XCE: modo nativo
    0xa9, 100, 0x8d, 0x02, 0xd0, // interrupt alla linea 100
    0xa9, 0x09, 0x8d, 0x00, 0xd0, // video e interrupt di linea
    0x58, 0xcb, FERMA,      // CLI, WAI, STP
  ], { interrupt: [0xad, 0x01, 0xd0, 0xe6, 0x10, 0x40] }); // legge lo stato, INC $10, RTI
  esegui(m);
  assert.equal(m.ppu.linea, 100);
  assert.equal(m.ram[0x10], 1);
  assert.equal(m.ppu.irq, false);
  assert.ok(m.cicliAttesa > 90 * 182);
});

test('il programma in ROM: colori entro l\'HBlank, 128 sprite, tempo sufficiente', () => {
  for (const standard of ['NTSC', 'PAL'] as const) {
    const m = new C24({ rom: ROM, standard });
    for (let i = 0; i < 5; i++) m.eseguiQuadro();
    // La CPU deve scrivere il colore prima che la linea diventi visibile: i
    // primi 54 cicli sono di HBlank.
    let ultimo = 0;
    const scrivi = m.ppu.scrivi.bind(m.ppu);
    m.ppu.scrivi = (r, v) => {
      if (r === 0x0b && m.ppu.linea < 200) ultimo = Math.max(ultimo, m.ciclo);
      scrivi(r, v);
    };
    let lavoro = 0;
    for (let i = 0; i < 60; i++) lavoro = Math.max(lavoro, m.eseguiQuadro());
    assert.ok(ultimo > 0 && ultimo <= 54, `colore scritto al ciclo ${ultimo}`);
    assert.ok(lavoro < 0.9, `CPU occupata al ${Math.round(lavoro * 100)}%`);
    assert.equal(Math.max(...m.ppu.saltatiLinea), 0);
    assert.ok(Math.max(...m.ppu.spriteLinea) > 10);
  }
});
