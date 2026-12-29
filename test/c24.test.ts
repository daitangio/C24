import test from 'node:test';
import assert from 'node:assert/strict';
import { C24, type Opzioni } from '../src/macchina/c24.ts';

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

test('la CIA 1 chiede un IRQ, la CIA 2 un NMI sul fronte', () => {
  for (const [cia, vettore] of [[0xdc, 0xffee], [0xdd, 0xffea]]) {
    const m = macchina([
      0x18, 0xfb,                       // CLC, XCE: modo nativo
      0xa9, 0x81, 0x8d, 0x0d, cia,      // timer A
      0xa9, 0x20, 0x8d, 0x04, cia, 0x9c, 0x05, cia,
      0xa9, 0x19, 0x8d, 0x0e, cia,      // una volta sola
      0x58, 0x80, 0xfe,                 // CLI, BRA su se stessa
    ], { interrupt: [FERMA] });
    m.leggi(0);
    (m as unknown as { rom: Uint8Array }).rom.set([0x00, 0xf0], vettore);
    for (let i = 0; i < 300 && !m.cpu.stopped; i++) m.passo();
    assert.equal(m.cpu.stopped, true);
    assert.equal(m.cpu.pc, 0xf001);
  }
});

test('la CIA conta alla frequenza giusta in NTSC e in PAL', () => {
  for (const [standard, divisore] of [['NTSC', 28], ['PAL', 29]] as const) {
    const m = macchina([0x80, 0xfe], { standard });
    m.scrivi(0xdc0e, 0x01);
    const prima = m.cia1.leggi(4) | (m.cia1.leggi(5) << 8);
    const inizio = m.cicli;
    for (let i = 0; i < 100_000; i++) m.passaCiclo();
    const contati = prima - (m.cia1.leggi(4) | (m.cia1.leggi(5) << 8));
    assert.ok(Math.abs(contati - (m.cicli - inizio) * 10 / divisore) < 5);
  }
});
