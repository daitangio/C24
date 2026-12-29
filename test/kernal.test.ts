import test from 'node:test';
import assert from 'node:assert/strict';
import { C24, type Opzioni } from '../src/macchina/c24.ts';
import { combinazione, codiceKernal, daListato, posizione, CODICI_TASTI } from '../src/macchina/tastiera.ts';
import { ROM } from '../src/rom/rom.ts';
import { FONT, GLIFI_ALTI, espandiFont } from '../src/rom/font.ts';
import { MEMORIA_BASIC } from '../src/rom/basic.ts';
import { indirizzoVoce, indirizzoVettore, FINESTRA, JUMP_TABLE, VOCI, type Voce } from '../src/rom/kernal.ts';

const MAPPA = FINESTRA.BANCO * 0x10000 + FINESTRA.MAPPA;
const { PROGRAMMA, VARIABILI } = MEMORIA_BASIC;
const FERMATA = 0x020001; // qui tornano le routine chiamate dai test: STP
const RIPOSO = 0x020010;  // CLI, WAI, BRA: programma che lascia lavorare il Kernal

interface Registri { a?: number; x?: number; y?: number; c?: boolean; m?: boolean; xf?: boolean; i?: boolean }

// RAM piena di valori a caso ma ripetibili, come all'accensione di una vera DRAM.
function sporca(ram: Uint8Array): void {
  let v = 12345;
  for (let i = 0; i < ram.length; i++) {
    v = (Math.imul(v, 1103515245) + 12345) >>> 0;
    ram[i] = v >>> 16;
  }
}

class Prova {
  readonly m: C24;

  constructor(opzioni: Partial<Opzioni> = {}) {
    this.m = new C24({ rom: ROM, ...opzioni });
    sporca(this.m.ram);
  }

  quadri(n: number): this {
    const { cpu } = this.m;
    if (cpu.stopped) {
      Object.assign(cpu, { s: 0x1e00, pbr: RIPOSO >> 16, pc: RIPOSO & 0xffff, stopped: false });
      cpu.setP(0);
    }
    for (let i = 0; i < n; i++) this.m.eseguiQuadro();
    return this;
  }

  // Accende e aspetta che il Kernal legga la tastiera.
  accendi(): this { return this.quadri(10); }

  // Accende e lascia il Kernal senza programma, per chiamarne le voci.
  soloKernal(): this {
    this.accendi();
    this.m.ram[FERMATA] = 0xdb;
    this.m.ram.set([0x58, 0xcb, 0x80, 0xfd], RIPOSO);
    this.chiama('IOINIT');
    this.chiama('CINT');
    return this;
  }

  esegui(fino: () => boolean): void {
    const { m } = this;
    let quadro = m.ppu.quadri;
    let limite = 3000;
    while (!fino()) {
      m.passo();
      if (m.ppu.quadri === quadro) continue;
      quadro = m.ppu.quadri;
      m.tastiera.quadro();
      if (--limite === 0) throw new Error('Il programma non finisce');
    }
  }

  chiamaIndirizzo(indirizzo: number, r: Registri = {}): C24['cpu'] {
    const { cpu, ram } = this.m;
    this.esegui(() => cpu.waiting || cpu.stopped); // finisce un interrupt a metà
    Object.assign(cpu, { a: 0, x: 0, y: 0, s: 0x1e00, d: 0x1234, dbr: 0x05, pbr: 0, pc: indirizzo, stopped: false, waiting: false });
    cpu.setP(0);
    Object.assign(cpu, r);
    const ritorno = FERMATA - 1; // RTL aggiunge 1
    ram.set([ritorno & 0xff, ritorno >> 8 & 0xff, ritorno >> 16], 0x1dfe);
    cpu.s = 0x1dfd;
    this.esegui(() => cpu.stopped);
    assert.equal(cpu.s, 0x1e00, 'stack in ordine');
    return cpu;
  }

  chiama(voce: Voce, r: Registri = {}) { return this.chiamaIndirizzo(indirizzoVoce(voce), r); }

  stampa(...parti: (string | number)[]): this {
    for (const parte of parti) {
      const codici = typeof parte === 'number' ? [parte] : [...parte].map(codiceKernal);
      for (const a of codici) this.chiama('CHROUT', { a });
    }
    return this;
  }

  // Legge una riga con CHRIN mentre qualcuno batte il testo.
  leggiRiga(testo = '\n'): number[] {
    this.m.tastiera.batti(testo);
    const codici: number[] = [];
    do codici.push(this.chiama('CHRIN').a); while (codici.at(-1) !== 13);
    return codici.slice(0, -1);
  }

  batti(testo: string): this {
    this.m.tastiera.batti(testo);
    while (this.m.tastiera.occupata) this.quadri(1);
    return this.quadri(4);
  }

  cella(riga: number, colonna: number): number {
    const i = MAPPA + riga * 160 + colonna * 2;
    return this.m.ram[i] | (this.m.ram[i + 1] << 8);
  }

  // Testo di una riga; i caratteri inversi compaiono tra parentesi angolari.
  riga(n: number): string {
    let testo = '';
    for (let c = 0; c < 80; c++) {
      const g = this.cella(n, c) & 0xff;
      const lettera = String.fromCharCode(g & 0x7f);
      testo += g & 0x80 ? `<${lettera}>` : lettera;
    }
    return testo.trimEnd();
  }

  get cursore(): [riga: number, colonna: number] {
    const { x, y } = this.chiama('PLOT', { c: true });
    return [x, y];
  }
}

const PULISCI = 147;
const [SU, GIU, SINISTRA, DESTRA, CASA, DEL, INST] = [145, 17, 157, 29, 19, 20, 148];

test('accensione con la RAM sporca: titolo, READY. e cursore', () => {
  for (const standard of ['NTSC', 'PAL'] as const) {
    const p = new Prova({ standard }).accendi();
    assert.match(p.riga(1), /C24 BASIC 2\.5 +1024K RAM/);
    assert.equal(p.riga(5), 'READY.');
    for (const r of [0, 2, 4, 7, 15, 24]) assert.equal(p.riga(r), '', `riga ${r}`);
    assert.equal(p.riga(3), '63471 BYTES FOR PROGRAM,62463 FOR VARIABLES');
    const viste = new Set(Array.from({ length: 50 }, () => { p.quadri(1); return p.riga(6); }));
    assert.deepEqual([...viste].sort(), ['', '< >'], 'il cursore lampeggia');
  }
});

test('il primo quadro acceso è già giusto: niente sprite, righe di testo complete', () => {
  const p = new Prova();
  while (!p.m.ppu.reg[0]) p.m.passo();
  assert.equal(p.m.ppu.reg[0], 3);
  p.quadri(1); // finisce il VBlank in cui si è acceso
  const m = p.m;
  while (m.ppu.linea < 200) m.passo();
  assert.equal(Math.max(...m.ppu.spriteLinea), 0);
  const [sfondo] = m.ppu.rgba;
  assert.ok(m.ppu.pixel.subarray(0, 8 * 640).every((c) => c === sfondo), 'la prima riga è vuota');
});

test('all\'accensione Kernal e BASIC scrivono solo nella loro memoria', () => {
  const p = new Prova();
  const prima = p.m.ram.slice();
  p.accendi();
  const fuori = new Set<string>();
  p.m.ram.forEach((v, i) => {
    if (v === prima[i]) return;
    const suo = (i >= 0x0200 && i < 0x0400) || (i >= 0x1f00 && i < 0x2000)
      || (i >= MAPPA && i < MAPPA + 4000)
      || (i >= 0x11000 && i < 0x13300)
      || i < 0x80 || (i >= PROGRAMMA - 1 && i < PROGRAMMA + 3)
      || (i >= 0x30100 && i < 0x30350) || (i >= 0x30700 && i < VARIABILI);
    if (!suo) fuori.add((i >> 8).toString(16));
  });
  assert.deepEqual([...fuori], []);
});

test('CINT prepara font, metà inversa, palette e sprite nascosti', () => {
  const { m } = new Prova().accendi();
  const atteso = new Uint8Array(0x2000);
  espandiFont(atteso, 0);
  assert.deepEqual(m.ram.slice(0x11000, 0x13000), atteso);
  assert.equal(atteso[128 * 32], 255 - FONT[0]);
  for (let i = 0; i < 128; i++) assert.equal(m.ram[0x13000 + i * 6 + 2], 200);
  for (let i = 8; i < 128; i += 8) assert.equal(m.ppu.palette[i], m.ppu.palette[0], 'stesso sfondo');
  assert.equal(new Set(m.ppu.palette).size, 9, 'lo sfondo e 8 inchiostri');
});

test('le voci conservano i registri di chi chiama, a 8 e a 16 bit', () => {
  const p = new Prova().soloKernal();
  // Con questi registri il dispositivo è il 2, che non c'è: le voci dei file danno errore.
  const errori: Partial<Record<Voce, number>> = { OPEN: 5, CHKIN: 3, CHKOUT: 3, LOAD: 5, SAVE: 5 };
  for (const [m, xf] of [[false, false], [true, false], [false, true], [true, true]]) {
    for (const voce of VOCI) {
      if (voce === 'CHRIN') continue;
      const ingresso = { a: 0x0241, x: xf ? 0x02 : 0x0402, y: 0x34, c: false, m, xf, i: true };
      const cpu = p.chiama(voce, ingresso);
      const contesto = `${voce} m=${m} xf=${xf}`;
      assert.deepEqual([cpu.m, cpu.xf, cpu.i, cpu.d, cpu.dbr], [m, xf, true, 0x1234, 0x05], contesto);
      assert.equal(cpu.c, voce in errori, contesto);
      if (!['GETIN', 'RDTIM', 'READST'].includes(voce)) assert.equal(cpu.a, errori[voce] ?? 0x0241, contesto);
      if (voce !== 'RDTIM') assert.equal(cpu.x, ingresso.x, contesto);
      assert.equal(cpu.y, 0x34, contesto);
    }
  }
});

test('le voci libere della jump table tornano con C = 1', () => {
  const p = new Prova().soloKernal();
  for (let i = VOCI.length; i < 64; i++) assert.equal(p.chiamaIndirizzo(JUMP_TABLE + i * 4).c, true);
});

test('CHROUT scrive ogni carattere e CHRIN lo rilegge', () => {
  const p = new Prova().soloKernal();
  const ascii = Array.from({ length: 94 }, (_, i) => 33 + i);
  const alti = Array.from({ length: 95 }, (_, i) => 161 + i);
  for (const codice of [...ascii, ...alti]) {
    if (codice === 34) continue;
    p.stampa(PULISCI, codice);
    const glifo = p.cella(0, 0) & 0xff;
    assert.equal(glifo, codice < 127 ? codice : GLIFI_ALTI[codice - 160], `codice ${codice}`);
    p.stampa(CASA);
    const [letto] = p.leggiRiga();
    p.stampa(PULISCI, letto);
    assert.equal(p.cella(0, 0) & 0xff, glifo, `il codice riletto ${letto} dà lo stesso glifo di ${codice}`);
    if (codice >= 161 && codice < 224) {
      // Fanno eccezione i semigrafici che dividono il glifo con un altro.
      const primo = 160 + GLIFI_ALTI.indexOf(glifo);
      assert.equal(letto, glifo === 127 ? 255 : primo);
    }
  }
});

test('una riga battuta torna con i codici del C64', () => {
  const p = new Prova().soloKernal();
  assert.deepEqual(p.leggiRiga('print 10+2; però A\n'), [...'PRINT 10+2; PER'].map((l) => l.charCodeAt(0)).concat(242, 32, 193));
  assert.deepEqual(p.leggiRiga('   \n'), [], 'gli spazi in fondo non contano');
});

test('CHRIN non legge la domanda già scritta sulla riga', () => {
  const p = new Prova().soloKernal().stampa(PULISCI, 'nome? ');
  assert.deepEqual(p.leggiRiga('ugo\n'), [...'UGO'].map((l) => l.charCodeAt(0)));
  p.stampa(13, 'riga di prima', 13);
  p.m.tastiera.battiTasti(...combinazione(String.fromCharCode(SU))!);
  assert.deepEqual(p.leggiRiga('\n').length, 13, 'su un\'altra riga la legge tutta');
});

test('colori, inverso e maiuscole', () => {
  const p = new Prova().soloKernal().stampa(PULISCI, 28, 'a', 18, 158, 'b', 146, 'c', 153, 'd');
  assert.deepEqual([0, 1, 2, 3].map((c) => p.cella(0, c)), [0x0241, 0x0700 + 0xc2, 0x0743, 0x0544]);
  p.stampa(18, 'x', 13, 'y');
  assert.equal(p.riga(1), 'Y', 'RETURN spegne l\'inverso');
});

test('movimenti del cursore e PLOT', () => {
  const p = new Prova().soloKernal().stampa(PULISCI);
  assert.deepEqual(p.cursore, [0, 0]);
  p.stampa(SU, SINISTRA);
  assert.deepEqual(p.cursore, [0, 0], 'dall\'angolo non si esce');
  p.stampa(GIU, GIU, DESTRA, SINISTRA, SINISTRA);
  assert.deepEqual(p.cursore, [1, 79]);
  p.stampa(DESTRA);
  assert.deepEqual(p.cursore, [2, 0]);
  p.chiama('PLOT', { x: 24, y: 79 });
  assert.deepEqual(p.cursore, [24, 79]);
  p.chiama('PLOT', { x: 25, y: 3 });
  p.chiama('PLOT', { x: 3, y: 80 });
  assert.deepEqual(p.cursore, [24, 79], 'fuori dallo schermo non succede nulla');
  p.stampa(CASA);
  assert.deepEqual(p.cursore, [0, 0]);
});

test('lo schermo scorre dall\'ultima riga', () => {
  const p = new Prova().soloKernal().stampa(PULISCI);
  for (let i = 0; i < 30; i++) p.stampa(`riga ${i}`, 13);
  assert.equal(p.riga(0), 'RIGA 6');
  assert.equal(p.riga(23), 'RIGA 29');
  assert.equal(p.riga(24), '');
  assert.deepEqual(p.cursore, [24, 0]);
});

test('un testo occupa fino a due righe e si rilegge intero', () => {
  const p = new Prova().soloKernal();
  for (const partenza of [0, 24]) {
    p.stampa(PULISCI);
    p.chiama('PLOT', { x: partenza, y: 0 });
    const testo = 'abcdefghij'.repeat(12);
    assert.equal(String.fromCharCode(...p.leggiRiga(`${testo}\n`)), testo.toUpperCase());
    const prima = partenza ? 23 : 0;
    assert.equal(p.riga(prima).length, 80);
    assert.equal(p.riga(prima + 1).length, 40);
    p.stampa(13);
    assert.deepEqual(p.cursore, [partenza ? 24 : 2, 0], 'RETURN salta tutto il testo');
  }
  // Oltre 160 caratteri comincia un altro testo.
  p.stampa(PULISCI);
  assert.equal(p.leggiRiga(`${'x'.repeat(165)}\n`).length, 5);
});

test('scrivendo oltre la colonna 80 le righe sotto si spostano', () => {
  const p = new Prova().soloKernal().stampa(PULISCI, 13, 'sotto', CASA);
  p.leggiRiga(`${'a'.repeat(83)}\n`);
  assert.deepEqual([p.riga(1), p.riga(2)], ['AAA', 'SOTTO']);
  // Un programma invece può sovrascrivere.
  p.stampa(PULISCI, 13, 'sotto', CASA, 'b'.repeat(82));
  assert.deepEqual([p.riga(1), p.riga(2)], ['BBTTO', '']);
});

test('DEL e INST', () => {
  const p = new Prova().soloKernal().stampa(PULISCI, 'abcd', SINISTRA, SINISTRA, DEL);
  assert.equal(p.riga(0), 'ACD');
  assert.deepEqual(p.cursore, [0, 1]);
  p.stampa(INST, INST);
  assert.equal(p.riga(0), 'A  CD');
  p.stampa('x', GIU, 'y');
  assert.equal(p.riga(0), 'AX<Q>YD', 'nei posti aperti i controlli si vedono');
  p.stampa(PULISCI, 'x'.repeat(81), DEL, DEL);
  assert.deepEqual([p.riga(0).length, p.riga(1), p.cursore], [79, '', [0, 79]], 'DEL risale alla riga sopra');
  // INST su una riga piena ne apre una seconda, poi si ferma a 160.
  p.stampa(PULISCI, 'y'.repeat(80));
  p.stampa(CASA, INST);
  assert.equal(p.riga(1), 'Y');
  p.stampa(13, PULISCI, 'z'.repeat(159), 'w', CASA, INST); // RETURN chiude i posti aperti
  assert.deepEqual([p.riga(0)[0], p.riga(1).at(-1)], ['Z', 'W']);
});

test('tra virgolette i controlli si vedono e si rileggono', () => {
  const p = new Prova().soloKernal().stampa(PULISCI);
  p.m.tastiera.batti('?"');
  p.m.tastiera.battiTasti(...combinazione(String.fromCharCode(PULISCI))!);
  p.m.tastiera.battiTasti(...combinazione(String.fromCharCode(28))!);
  p.m.tastiera.battiTasti(...combinazione(String.fromCharCode(DESTRA))!);
  assert.deepEqual(p.leggiRiga('a"\n'), [63, 34, PULISCI, 28, DESTRA, 65, 34]);
  assert.equal(p.riga(0), '?"<s><\\><]>A"');
});

test('GETIN: ogni tasto con ogni modificatore dà il codice della tabella', () => {
  const p = new Prova().soloKernal();
  const modificatori = [[], [posizione('SHIFT')], [posizione('C=')], [posizione('CTRL')]];
  const speciali = new Set(['SHIFT', 'SHIFT DESTRO', 'C=', 'CTRL'].map(posizione));
  for (let strato = 0; strato < 4; strato++) {
    for (let t = 0; t < 64; t++) {
      if (speciali.has(t)) continue;
      p.m.tastiera.battiTasti(...modificatori[strato], t);
      p.quadri(5);
      const atteso = CODICI_TASTI[strato * 64 + t];
      const cpu = p.chiama('GETIN');
      assert.equal(cpu.a, atteso === 255 ? 0 : atteso, `tasto ${t}, strato ${strato}`);
      assert.equal(cpu.z, cpu.a === 0);
    }
  }
  p.m.tastiera.battiTasti(posizione('SHIFT DESTRO'), posizione('A'));
  p.quadri(5);
  assert.equal(p.chiama('GETIN').a, 193);
});

test('tastiera: tasti sovrapposti, ripetizione e buffer pieno', () => {
  const p = new Prova().soloKernal();
  const presi = () => {
    const codici: number[] = [];
    for (let a = p.chiama('GETIN').a; a; a = p.chiama('GETIN').a) codici.push(a);
    return String.fromCharCode(...codici);
  };
  const { tastiera } = p.m;
  tastiera.premi('a', [posizione('A')]);
  p.quadri(3);
  tastiera.premi('b', [posizione('B')]);
  p.quadri(3);
  tastiera.lascia('a');
  p.quadri(3);
  tastiera.lascia('b');
  p.quadri(30);
  assert.equal(presi(), 'AB', 'il secondo tasto si sente anche se il primo è ancora giù');

  tastiera.premi('c', [posizione('C')]);
  p.quadri(20);
  assert.equal(presi(), 'C');
  p.quadri(24);
  tastiera.lascia('c');
  p.quadri(10);
  assert.match(presi(), /^C{4,6}$/, 'dopo 24 sessantesimi si ripete ogni 4');

  // Chi scrive in fretta preme il tasto dopo quando quello con SHIFT è ancora giù.
  tastiera.premi('1', combinazione('"')!);
  tastiera.premi('2', combinazione('a')!);
  tastiera.premi('3', combinazione('B')!);
  p.quadri(10);
  tastiera.lasciaTutti();
  p.quadri(10);
  assert.deepEqual([...presi()].map((l) => l.charCodeAt(0)), [34, 65, 194]);

  tastiera.batti('0123456789XYZ');
  p.quadri(60);
  assert.equal(presi(), '0123456789', 'il buffer tiene 10 tasti');
});

test('C= con SHIFT e CHR$(14) scambiano maiuscole e minuscole', () => {
  const p = new Prova().soloKernal();
  const lettera = () => { p.m.tastiera.batti('a'); p.quadri(5); return p.chiama('GETIN').a; };
  assert.equal(lettera(), 65);
  p.m.tastiera.battiTasti(posizione('SHIFT'), posizione('C='));
  p.quadri(5);
  assert.equal(lettera(), 193);
  p.stampa(142);
  assert.equal(lettera(), 65);
  p.stampa(14);
  assert.equal(lettera(), 193);
});

test('STOP legge il tasto anche a interrupt disabilitati', () => {
  const p = new Prova().soloKernal();
  assert.equal(p.chiama('STOP', { i: true }).z, false);
  p.m.tastiera.premi('s', [posizione('STOP')]);
  p.m.tastiera.quadro();
  assert.equal(p.chiama('STOP', { i: true }).z, true);
  p.quadri(3);
  assert.equal(p.chiama('STOP').z, true);
  assert.equal(p.chiama('GETIN').a, 0, 'e svuota il buffer');
});

test('l\'orologio conta 60 volte al secondo in NTSC e in PAL', () => {
  for (const [standard, hz] of [['NTSC', 28_636_364 / 10], ['PAL', 28_375_160 / 10]] as const) {
    const p = new Prova({ standard }).soloKernal();
    p.chiama('SETTIM', { a: 0xfffe, x: 0 });
    const inizio = p.m.cicli;
    p.quadri(600);
    const { a, x } = p.chiama('RDTIM');
    const contati = (x << 16 | a) - 0xfffe;
    assert.ok(Math.abs(contati - (p.m.cicli - inizio) / hz * 60) < 1.5, `${standard}: ${contati}`);
  }
  const p = new Prova().soloKernal();
  p.chiama('SETTIM', { a: 0x19ff, x: 0x4f });
  p.quadri(3);
  const { a, x } = p.chiama('RDTIM');
  assert.ok(x === 0 && a < 5, 'a mezzanotte riparte');
});

test('CURSOR e STROUT', () => {
  const p = new Prova().soloKernal().stampa(PULISCI);
  p.chiama('CURSOR', { a: 1 });
  p.quadri(3);
  assert.equal(p.riga(0), '< >');
  p.m.ram.set([72, 73, 13, 33, 0], 0x5fffe);
  p.chiama('STROUT', { a: 0xfffe, x: 5 });
  assert.deepEqual([p.riga(0), p.riga(1).slice(0, 1)], ['HI', '!'], 'il cursore non lascia tracce');
  p.quadri(3);
  p.chiama('CURSOR');
  assert.equal(p.riga(1), '!');
});

test('file dello schermo e della tastiera con le voci del Kernal', () => {
  const p = new Prova().soloKernal().stampa(PULISCI);
  const apri = (a: number, x: number, y = 0) => {
    p.chiama('SETLFS', { a, x, y });
    return p.chiama('OPEN');
  };
  assert.equal(apri(5, 3).c, false);
  assert.equal(apri(6, 0).c, false);
  assert.deepEqual([apri(5, 3).c, p.chiama('OPEN').a], [true, 2], 'già aperto');
  assert.equal(p.chiama('CHKOUT', { a: 0x1234, x: 5 }).a, 0x1234);
  p.stampa('CIAO');
  assert.equal(p.chiama('CHKOUT', { x: 6 }).a, 7, 'la tastiera non è un\'uscita');
  assert.equal(p.chiama('CHKIN', { x: 6 }).c, false);
  assert.deepEqual(p.leggiRiga('SI\n'), [...'SI'].map(codiceKernal));
  p.chiama('CLOSE', { a: 5 });
  assert.equal(p.chiama('CHKOUT', { x: 5 }).a, 3, 'chiuso');
  assert.equal(p.chiama('CHKIN', { x: 6 }).c, false, 'gli altri restano');
  p.chiama('CLALL');
  assert.equal(p.chiama('CHKIN', { x: 6 }).a, 3);
  for (let i = 1; i <= 10; i++) assert.equal(apri(i, 3).c, false);
  assert.equal(apri(11, 3).a, 1, 'troppi file');
  assert.equal(p.riga(0), 'ciaosi');
});

test('SAVE e LOAD con le voci del Kernal, in un banco qualsiasi', () => {
  const p = new Prova().soloKernal();
  const { ram, registratore } = p.m;
  const nome = [...'BLOCCO'].map(codiceKernal);
  ram.set(nome, 0x050000);
  const prepara = (y: number) => {
    p.chiama('SETMSG', { a: 0 });
    p.chiama('SETLFS', { a: 1, x: 1, y });
    p.chiama('SETNAM', { a: nome.length, x: 0, y: 5 });
  };
  const dati = Uint8Array.from({ length: 300 }, (_, i) => i * 37);
  ram.set(dati, 0x07fe00);
  registratore.inserisci([]);
  registratore.premi('REC');
  prepara(0);
  assert.deepEqual([p.chiama('SAVE', { a: 0xfe00, x: 0xfe00, y: 7 }).a, p.m.cpu.c], [14, true], 'niente da registrare');
  assert.equal(p.chiama('SAVE', { a: 0xfe00, x: 0xff2c, y: 7 }).c, false);
  registratore.ferma();
  registratore.riavvolgi();
  registratore.premi('PLAY');
  const { c, x, y } = p.chiama('LOAD', { a: 0, x: 0x4000, y: 9 });
  assert.deepEqual([c, x, y], [false, 0x4000 + 300, 9]);
  assert.deepEqual(ram.slice(0x094000, 0x094000 + 300), dati);
  // Il confronto trova un byte diverso e non cambia la memoria.
  for (const [cambia, stato] of [[0, 0], [1, 16]]) {
    registratore.ferma();
    registratore.riavvolgi();
    registratore.premi('PLAY');
    ram[0x094010] ^= cambia;
    const prima = ram[0x094010];
    p.chiama('LOAD', { a: 1, x: 0x4000, y: 9 });
    assert.equal(p.chiama('READST').a & 0x10, stato);
    assert.equal(ram[0x094010], prima);
  }
  // Oltre la fine del banco non si carica.
  registratore.ferma();
  registratore.riavvolgi();
  registratore.premi('PLAY');
  assert.deepEqual([p.chiama('LOAD', { x: 0xff00, y: 9 }).c, p.m.cpu.a], [true, 16]);
});

test('COLOR cambia un inchiostro o tutto lo sfondo', () => {
  const p = new Prova().soloKernal();
  p.chiama('COLOR', { a: 0x1234, x: 9 });
  assert.equal(p.m.ppu.palette[9], 0x1234);
  p.chiama('COLOR', { a: 0x7abc, x: 128 });
  assert.deepEqual([0, 8, 56, 64, 9].map((i) => p.m.ppu.palette[i] === 0x7abc), [true, true, true, false, false]);
});

test('i vettori in RAM sostituiscono una routine', () => {
  const p = new Prova().soloKernal();
  p.m.ram.set([0xe6, 0x40, 0x6b], 0x030000); // INC $40, RTL
  p.m.ram[0x1234 + 0x40] = 0;
  p.m.ram.set([0x00, 0x00, 0x03], indirizzoVettore('CHROUT'));
  p.chiama('CHROUT', { a: 65, m: true });
  assert.equal(p.m.ram[0x1234 + 0x40], 1);
  p.chiama('RESTOR');
  p.stampa(PULISCI, 'k');
  assert.equal(p.riga(0), 'K');
});

test('un listato incollato arriva al BASIC come è scritto, in maiuscolo o in minuscolo', () => {
  const p = new Prova().accendi().batti(daListato('new\n10 print "Ciao";$ff\n20 PRINT "a"\nlist\nrun\n'));
  p.quadri(10);
  const righe = Array.from({ length: 25 }, (_, r) => p.riga(r)).filter((r) => r && r !== '< >');
  assert.deepEqual(righe.slice(-7), ['10 PRINT "Ciao";$FF', '20 PRINT "a"', 'READY.', 'RUN', 'Ciao 255', 'a', 'READY.']);
});

test('RUN/STOP con RESTORE riparte, RESTORE da solo no', () => {
  const p = new Prova().accendi().batti('10 ?"ok"\nabc');
  p.m.restore();
  p.quadri(3);
  assert.equal(p.riga(7).slice(0, 3), 'ABC');
  p.m.tastiera.premi('s', [posizione('STOP')]);
  p.quadri(1);
  p.m.restore();
  p.quadri(3);
  p.m.tastiera.lascia('s');
  p.quadri(5);
  assert.equal(p.riga(1), 'READY.');
  assert.equal(p.batti('run\n').riga(3), 'OK', 'il programma è ancora in memoria');
});

test('BRK torna al READY.', () => {
  const p = new Prova().accendi().batti('abc');
  p.m.ram[0x040000] = 0;
  Object.assign(p.m.cpu, { pbr: 4, pc: 0, waiting: false });
  p.quadri(8);
  assert.equal(p.riga(1), 'READY.');
});

test('una cartuccia parte a schermo spento e, se torna, si avvia il BASIC', () => {
  const cartuccia = new Uint8Array(0x10000);
  cartuccia.set([0x43, 0x41, 0x52, 0x54]);
  // PHP, SEP #$20, LDA $D000, STA $020010, PLA, STA $020011, REP #$20, RTL
  cartuccia.set([0x08, 0xe2, 0x20, 0xad, 0x00, 0xd0, 0x8f, 0x10, 0x00, 0x02, 0x68, 0x8f, 0x11, 0x00, 0x02, 0xc2, 0x20, 0x6b], 4);
  const p = new Prova({ cartuccia }).accendi();
  assert.equal(p.m.ram[0x020010], 0, 'schermo spento');
  assert.equal(p.m.ram[0x020011] & 0x34, 0x04, 'interrupt disabilitati, registri a 16 bit');
  assert.equal(p.riga(5), 'READY.');
  cartuccia[3] = 0;
  assert.equal(new Prova({ cartuccia }).accendi().m.ram[0x020010] === 0, false, 'senza firma non parte');
});

test('dimostrazione: colori entro l\'HBlank, 128 sprite, tempo sufficiente, uscita con RUN/STOP', () => {
  for (const standard of ['NTSC', 'PAL'] as const) {
    const p = new Prova({ standard }).accendi().batti('sys$804400\n').quadri(10);
    const { m } = p;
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
    m.tastiera.premi('s', [posizione('STOP')]);
    p.quadri(4);
    m.tastiera.lascia('s');
    p.quadri(10);
    assert.equal(p.riga(1), 'READY.');
    assert.equal(p.batti('?1\n').riga(3), ' 1');
  }
});

test('mille azioni a caso non fanno uscire il Kernal dai suoi confini', () => {
  const p = new Prova().soloKernal();
  let seme = 24;
  const caso = (n: number) => { seme = (Math.imul(seme, 1103515245) + 12345) >>> 0; return (seme >>> 16) % n; };
  const { ram } = p.m;
  const mappaFine = MAPPA + 4000;
  const prima = ram.slice(mappaFine);
  const paginaZero = ram.slice(0, 0x0200);
  const controlli = [13, SU, GIU, SINISTRA, DESTRA, CASA, DEL, INST, INST, 18, 146, 34, 28, 255];
  for (let i = 0; i < 1000; i++) {
    if (caso(50) === 0) p.chiama('PLOT', { x: caso(26), y: caso(81) });
    else if (caso(40) === 0) p.leggiRiga(`${'ab'.repeat(caso(60))}\n`);
    else if (caso(3) === 0) p.stampa(controlli[caso(controlli.length)]);
    else p.stampa(...'x'.repeat(caso(30)));
    const [riga, colonna] = p.cursore;
    assert.ok(riga < 25 && colonna < 80, `cursore in ${riga}, ${colonna}`);
  }
  assert.deepEqual(ram.slice(mappaFine), prima);
  assert.deepEqual(ram.slice(0, 0x0200), paginaZero);
});
