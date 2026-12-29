import test from 'node:test';
import assert from 'node:assert/strict';
import { C24, type Opzioni } from '../src/macchina/c24.ts';
import { JOY } from '../src/macchina/porte.ts';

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

test('gli indirizzi di I/O senza chip non rispondono e non toccano la RAM', () => {
  const m = macchina([FERMA]);
  m.ram.fill(0x55, 0xd000, 0xe000);
  for (const indirizzo of [0xd00c, 0xd3ff, 0xd440, 0xdbff, 0xdc10, 0xdcff, 0xdd10, 0xdfff]) {
    const prima = m.cicli;
    m.scrivi(indirizzo, 0xaa);
    // Resta sul bus il numero del banco, che qui è 0.
    assert.equal(m.leggi(indirizzo), 0, indirizzo.toString(16));
    assert.equal(m.cicli - prima, 2, 'un ciclo per accesso');
  }
  assert.ok(m.ram.subarray(0xd000, 0xe000).every((v) => v === 0x55));
  assert.ok(m.ppu.reg.every((v) => v === 0), 'i registri del chip video non si ripetono');
  m.scrivi(0x01d000, 7);
  assert.equal(m.leggi(0x01d000), 7, 'negli altri banchi c\'è la RAM');
});

test('ogni chip riceve le scritture ai suoi indirizzi, con il suo costo', () => {
  const m = macchina([FERMA]);
  const costo = (indirizzo: number, valore: number) => { const prima = m.cicli; m.scrivi(indirizzo, valore); return m.cicli - prima; };
  assert.equal(costo(0xd004, 0x12), 1);
  assert.equal(m.ppu.reg[4], 0x12);
  for (const indirizzo of [0xd400, 0xd420, 0xdc02, 0xdd03]) {
    const cicli = costo(indirizzo, 0x34);
    assert.ok(cicli >= 3 && cicli <= 6, `${indirizzo.toString(16)}: ${cicli}`);
  }
  assert.deepEqual(m.sid.map((s) => s.voci[0].frequenza), [0x34, 0x34]);
  assert.deepEqual([m.cia1.leggi(2), m.cia1.leggi(3), m.cia2.leggi(2), m.cia2.leggi(3)], [0x34, 0, 0, 0x34]);
  // I primi e gli ultimi indirizzi di ogni chip.
  m.scrivi(0xd000, 0x10);
  m.scrivi(0xd00a, 0x41);
  m.scrivi(0xd00b, 0x2a);
  assert.deepEqual([m.leggi(0xd000), m.ppu.palette[32]], [0x10, 0x2a00]);
  m.scrivi(0xd00a, 0x41);
  assert.equal(m.leggi(0xd00b), 0x2a);
  assert.ok(costo(0xd43f, 0) >= 3);
  m.scrivi(0xdc02, 0xff);
  m.scrivi(0xdc00, 0x5a);
  assert.equal(m.leggi(0xdc00), 0x5a, 'la porta A della CIA 1, non un SID');
  m.scrivi(0xdd0f, 0x08);
  assert.equal(m.leggi(0xdd0f), 0x08);
});

test('un quadro dice quanto tempo ha lavorato la CPU', () => {
  const sempre = macchina([0x80, 0xfe]); // BRA su se stessa
  assert.equal(sempre.eseguiQuadro(), 1);
  const mai = macchina([0xcb]); // WAI senza interrupt
  mai.eseguiQuadro();
  assert.equal(mai.eseguiQuadro(), 0);
});

test('linee del nastro: motore e tasto con lo zero, lettura su FLAG della CIA 1', () => {
  const m = macchina([FERMA]);
  m.registratore.inserisci([1000, 1000]);
  assert.equal(m.leggi(0xdd00) & 0x02, 0x02, 'nessun tasto premuto');
  m.registratore.premi('PLAY');
  assert.equal(m.leggi(0xdd00) & 0x02, 0);
  assert.equal(m.registratore.gira, false, 'all\'accensione le linee sono alte e il motore è fermo');
  m.scrivi(0xdd00, 0xff);
  m.scrivi(0xdd02, 0x05); // scrittura e motore in uscita
  assert.equal(m.registratore.gira, false);
  m.scrivi(0xdd00, 0xfb);
  assert.equal(m.registratore.gira, true);
  m.leggi(0xdc0d);
  for (let i = 0; i < 3500; i++) m.passaCiclo();
  assert.equal(m.leggi(0xdc0d) & 0x10, 0x10);
});

test('cartuccia e ROM di dimensioni sbagliate si rifiutano', () => {
  const m = macchina([FERMA]);
  for (const dimensione of [0x8000, 0x18000, 0x800000]) {
    assert.throws(() => m.inserisci(new Uint8Array(dimensione)), /cartuccia/, dimensione.toString(16));
  }
  for (const dimensione of [0x10000, 0x400000]) m.inserisci(new Uint8Array(dimensione).fill(9));
  assert.equal(m.leggi(0x7fffff), 9);
  assert.throws(() => new C24({ rom: new Uint8Array(0x8000) }), /64 KB/);
});

test('joystick: ogni contatto abbassa la sua linea della CIA 2', () => {
  const m = macchina([FERMA]);
  const [prima, seconda] = m.porte;
  // Porta 1 su PB0-PB4, porta 2 su PA3-PA7, nell'ordine su, giù, sinistra, destra, fuoco.
  const linee = () => [m.leggi(0xdd01), m.leggi(0xdd00) & 0xf8];
  assert.deepEqual(linee(), [0xff, 0xf8], 'a riposo le linee sono alte');
  [JOY.SU, JOY.GIU, JOY.SINISTRA, JOY.DESTRA, JOY.FUOCO].forEach((contatto, bit) => {
    prima.premuti = contatto;
    assert.deepEqual(linee(), [0xff - (1 << bit), 0xf8], `porta 1, bit ${bit}`);
    prima.premuti = 0;
    seconda.premuti = contatto;
    assert.deepEqual(linee(), [0xff, 0xf8 - (8 << bit)], `porta 2, bit ${bit}`);
    seconda.premuti = 0;
  });
  prima.premuti = JOY.SU | JOY.DESTRA | JOY.FUOCO;
  assert.equal(m.leggi(0xdd01), 0xff - 0x19, 'in diagonale con il fuoco');
  // Come nel C64, il contatto a massa vince anche su una linea in uscita.
  m.scrivi(0xdd03, 0xff);
  m.scrivi(0xdd01, 0xff);
  assert.equal(m.leggi(0xdd01), 0xff - 0x19, 'con la porta B in uscita');
});

test('joystick, tastiera e nastro non si disturbano', () => {
  const m = macchina([FERMA]);
  m.scrivi(0xdc02, 0xff); // come il Kernal: colonne della tastiera in uscita
  m.scrivi(0xdc00, 0x00); // tutte basse
  m.scrivi(0xdd02, 0x05); // nastro: scrittura e motore in uscita
  m.scrivi(0xdd00, 0x00);
  m.registratore.premi('PLAY');
  for (const porta of m.porte) porta.premuti = 0x1f;
  assert.equal(m.leggi(0xdc01), 0xff, 'nessun tasto fantasma');
  assert.equal(m.registratore.gira, true);
  assert.equal(m.leggi(0xdd00), 0x00, 'le linee del nastro restano al loro valore');
  m.registratore.ferma();
  assert.equal(m.leggi(0xdd00), 0x02);
  m.scrivi(0xdd00, 0x04);
  assert.equal(m.registratore.gira, false);
});

test('paddle: la porta 1 si legge dal SID 1, la porta 2 dal SID 2', () => {
  const m = macchina([FERMA]);
  const pot = () => [0xd419, 0xd41a, 0xd439, 0xd43a].map((indirizzo) => m.leggi(indirizzo));
  assert.deepEqual(pot(), [255, 255, 255, 255], 'senza paddle');
  m.porte[0].paddle[0] = 10;
  m.porte[0].paddle[1] = 20;
  m.porte[1].paddle[0] = 30;
  m.porte[1].paddle[1] = 40;
  assert.deepEqual(pot(), [10, 20, 30, 40]);
});
