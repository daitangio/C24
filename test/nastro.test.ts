import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { Terminale } from '../strumenti/basic.ts';
import { modulo } from '../strumenti/costruisci-esempi.ts';
import { ESEMPI } from '../src/demo/esempi.ts';
import {
  CLOCK_TAP, daPrg, fileDi, impulsiDi, inPrg, leggiTap, scriviTap, type FileNastro, type Impulsi,
} from '../src/macchina/nastro.ts';
import { Registratore } from '../src/macchina/registratore.ts';
import { posizione } from '../src/macchina/tastiera.ts';
import { MEMORIA_BASIC } from '../src/rom/basic.ts';
import { creaZip, leggiZip } from '../src/pagina/zip.ts';

const ascii = (testo: string): Uint8Array => Uint8Array.from(testo, (l) => l.charCodeAt(0));
const testoDi = (byte: Uint8Array): string => String.fromCharCode(...byte);
const pulisci = (testo: string): string => testo.split('\n').map((r) => r.trimEnd()).filter((r) => r !== '' && r !== 'READY.').join('\n');
const scrive = (t: Terminale, testo: string): string => pulisci(t.batti(testo));

function conNastro(impulsi: Impulsi, t = new Terminale()): Terminale {
  t.m.registratore.inserisci(impulsi);
  t.m.registratore.premi('PLAY');
  return t;
}
// Registra ciò che scrivono i comandi e restituisce il nastro.
function registra(comandi: string, t = new Terminale()): Impulsi {
  const { registratore } = t.m;
  registratore.inserisci([]);
  registratore.premi('REC');
  t.batti(comandi);
  registratore.ferma();
  return registratore.estrai();
}

const PROGRAMMA = '10 PRINT "CIAO"\n20 FOR I=1 TO 3:PRINT I;:NEXT\n30 REM ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const PRG = ((): FileNastro => {
  const t = new Terminale();
  t.batti(PROGRAMMA);
  const { ram } = t.m;
  let fine: number = MEMORIA_BASIC.PROGRAMMA;
  while (ram[fine + 1]) fine = 0x20000 | ram[fine] | (ram[fine + 1] << 8);
  return { tipo: 1, nome: ascii('PROVA'), inizio: 0x0801, dati: ram.slice(MEMORIA_BASIC.PROGRAMMA, fine + 2) };
})();
const NASTRO = impulsiDi(PRG);

// Posizione, nel nastro qui sopra, dell'impulso n del byte b della copia c dei dati.
const BYTE = 20;
const inizioCopia = (c: 0 | 1): number => {
  const lunga = (9 + PRG.dati.length + 1) * BYTE + 2 + 60;
  return NASTRO.length - 500 - 2 * lunga + c * lunga;
};
const impulsoDi = (c: 0 | 1, b: number, n: number): number => inizioCopia(c) + (9 + b) * BYTE + n;

test('file TAP: scrittura, lettura e versioni', () => {
  const impulsi = [384, 536, 680, 5_000_000, 8, 2048, 20_000_000];
  assert.deepEqual(leggiTap(scriviTap(impulsi)), [384, 536, 680, 5_000_000, 8, 2048, 0xffffff, 20_000_000 - 0xffffff]);
  const versione0 = scriviTap([384]).slice();
  versione0[12] = 0;
  versione0[20] = 0;
  assert.deepEqual(leggiTap(versione0), [2040]);
  assert.throws(() => leggiTap(ascii('C16-TAPE-RAW12345678')), /TAP/);
  versione0[12] = 2;
  assert.throws(() => leggiTap(versione0), /versione 2/);
});

test('un programma diventa impulsi e torna uguale, anche come PRG', () => {
  const [trovato, ...altri] = fileDi([...NASTRO, 2_000_000, ...impulsiDi({ ...PRG, tipo: 3, inizio: 0x2000, nome: ascii('DUE') })]);
  assert.deepEqual([trovato.tipo, testoDi(trovato.nome), trovato.inizio, trovato.dati], [1, 'PROVA', 0x0801, PRG.dati]);
  assert.equal(altri.length, 1);
  assert.deepEqual([altri[0].tipo, altri[0].inizio, testoDi(altri[0].nome)], [3, 0x2000, 'DUE']);
  assert.deepEqual(daPrg(inPrg(PRG), PRG.nome), PRG);
});

test('SAVE scrive nel formato del C64 e LOAD lo rilegge, in NTSC e in PAL', () => {
  for (const standard of ['NTSC', 'PAL'] as const) {
    const t = new Terminale({ standard });
    t.batti(PROGRAMMA);
    const impulsi = registra('SAVE "PROVA"', t);
    const [file, ...altri] = fileDi(impulsi);
    assert.deepEqual([file.tipo, testoDi(file.nome), file.inizio, file.dati], [1, 'PROVA', 0x0801, PRG.dati]);
    assert.equal(altri.length, 0);
    // Impulsi da 352, 512 e 672 µs, in media. L'interrupt dell'orologio può spostarne uno.
    const micro = impulsi.map((d) => (d / CLOCK_TAP) * 1e6);
    for (const [durata, da, a] of [[352, 280, 430], [512, 432, 590], [672, 592, 760]]) {
      const suoi = micro.filter((d) => d > da && d < a);
      const media = suoi.reduce((s, d) => s + d, 0) / suoi.length;
      assert.ok(suoi.length > 500 && Math.abs(media / durata - 1) < 0.05, `${standard} ${durata}: ${media}`);
    }
    const brevi = micro.findIndex((d) => d > 432 && d < 2000);
    assert.ok(Math.abs(brevi - 28_000) < 5, '10 secondi di impulsi brevi');

    assert.equal(scrive(conNastro(impulsi, t), 'NEW\nLOAD'), 'SEARCHING\nFOUND PROVA\nLOADING');
    assert.equal(scrive(t, 'LIST'), PROGRAMMA);
    assert.equal(scrive(t, 'RUN'), 'CIAO\n 1  2  3');
    assert.equal(t.m.registratore.gira, false, 'il motore si ferma');
  }
});

test('LOAD segue la velocità del nastro', () => {
  let seme = 7;
  const caso = () => { seme = (Math.imul(seme, 1103515245) + 12345) >>> 0; return seme / 2 ** 32 - 0.5; };
  const oscilla = (parte: number, hertz: number) => {
    let tempo = 0;
    return NASTRO.map((d) => { tempo += d; return d * (1 + parte * Math.sin((tempo / CLOCK_TAP) * hertz * 2 * Math.PI)); });
  };
  const casi: [string, Impulsi][] = [
    ['tre quarti', NASTRO.map((d) => d / 0.75)], ['cinque quarti', NASTRO.map((d) => d / 1.25)],
    ['5% una volta al secondo', oscilla(0.05, 1)], ['8% sei volte al secondo', oscilla(0.08, 6)],
    ['disturbo di 45 µs', NASTRO.map((d) => d + caso() * 90)],
  ];
  for (const [nome, impulsi] of casi) {
    const t = conNastro(impulsi);
    assert.equal(scrive(t, 'LOAD'), 'SEARCHING\nFOUND PROVA\nLOADING', nome);
    assert.equal(scrive(t, 'LIST'), PROGRAMMA, nome);
  }
});

test('LOAD corregge i byte rovinati con la seconda copia', () => {
  const rovina = (...da: number[]) => {
    const n = [...NASTRO];
    for (const i of da) n.fill(500, i, i + 4);
    return n;
  };
  const buco = (da: number, quanti: number) => {
    const muto = NASTRO.slice(da, da + quanti).reduce((s, d) => s + d, 0);
    return [...NASTRO.slice(0, da), muto, ...NASTRO.slice(da + quanti)];
  };
  const casi: [string, Impulsi][] = [
    ['un byte', rovina(impulsoDi(0, 5, 6))],
    ['byte diversi nelle due copie', rovina(impulsoDi(0, 5, 6), impulsoDi(1, 9, 6), impulsoDi(0, 30, 2))],
    ['il byte di controllo', rovina(impulsoDi(0, PRG.dati.length, 6))],
    ['un marcatore', rovina(impulsoDi(0, 12, 0))],
    ['un buco di 5 byte', buco(impulsoDi(0, 20, 9), 100)],
    ['un buco nella seconda copia', buco(impulsoDi(1, 20, 9), 100)],
    ['inizio della prima copia', NASTRO.map((d, i) => (i >= inizioCopia(0) - 10 && i < inizioCopia(0) + 230 ? 384 : d))],
    ['fine della prima copia', NASTRO.map((d, i) => (i >= impulsoDi(0, 40, 0) && i < inizioCopia(1) - 60 ? 500 : d))],
  ];
  for (const [nome, impulsi] of casi) {
    const t = conNastro(impulsi);
    assert.equal(scrive(t, 'LOAD'), 'SEARCHING\nFOUND PROVA\nLOADING', nome);
    assert.equal(scrive(t, 'LIST'), PROGRAMMA, nome);
  }
  const t = conNastro(rovina(impulsoDi(0, 5, 6), impulsoDi(1, 5, 6)));
  assert.equal(scrive(t, 'LOAD'), 'SEARCHING\nFOUND PROVA\nLOADING\n?LOAD ERROR', 'lo stesso byte nelle due copie');
  assert.equal(Number(scrive(t, 'PRINT ST AND 16')), 16);
});

test('una testata rovinata si salta', () => {
  const inizio = 5000;
  const rotta = [...NASTRO];
  for (const c of [0, 1]) rotta.fill(500, inizio + c * (202 * BYTE + 62) + 400, inizio + c * (202 * BYTE + 62) + 404);
  const t = conNastro([...rotta, 2_000_000, ...impulsiDi({ ...PRG, nome: ascii('BUONA') })]);
  assert.equal(scrive(t, 'LOAD'), 'SEARCHING\nFOUND BUONA\nLOADING');
});

test('più programmi su un nastro: ricerca per nome, VERIFY e fine del nastro', () => {
  const t = new Terminale();
  const nastro = registra('10 PRINT "UNO"\nSAVE "UNO"\n10 PRINT "DUE"\nSAVE "DUE",1,1\n10 PRINT "TRE"\nSAVE "TRE",1,2', t);
  assert.deepEqual(fileDi(nastro).map((f) => [f.tipo, testoDi(f.nome)]), [[1, 'UNO'], [3, 'DUE'], [1, 'TRE']]);
  assert.equal(scrive(conNastro(nastro, t), 'VERIFY "TR"'), 'SEARCHING FOR TR\nFOUND UNO\nFOUND DUE\nFOUND TRE\nVERIFYING\nOK');
  assert.equal(scrive(conNastro(nastro, t), 'LOAD "DUE"\nRUN\nLOAD "QUATTRO"'),
    'SEARCHING FOR DUE\nFOUND UNO\nFOUND DUE\nLOADING\nDUE\nSEARCHING FOR QUATTRO\nFOUND TRE\n?FILE NOT FOUND ERROR');
  assert.equal(scrive(conNastro(nastro, t), '10 PRINT "DUA"\nVERIFY "DUE"'), 'SEARCHING FOR DUE\nFOUND UNO\nFOUND DUE\nVERIFYING\n?VERIFY ERROR');
  assert.equal(scrive(t, 'LIST'), '10 PRINT "DUA"', 'VERIFY non cambia il programma');
});

test('LOAD in un programma riparte dall\'inizio e conserva le variabili', () => {
  const nastro = registra('10 PRINT "SECONDO";A;B$:X$="NUOVA":PRINT X$\nSAVE "DUE"');
  const t = conNastro(nastro);
  assert.equal(scrive(t, '10 A=5:B$="TESTO":LOAD "DUE"\n20 PRINT "MAI"\nRUN'), 'SECONDO 5 TESTO\nNUOVA');
});

test('linguaggio macchina: indirizzo della testata nel banco 0, solo nella memoria libera', () => {
  const codice = Uint8Array.from([0xa9, 7, 0, 0x8f, 1, 5, 0, 0x6b]); // LDA #7, STA $000501, RTL
  const a = (inizio: number, dati = codice) => impulsiDi({ tipo: 3, nome: ascii('ML'), inizio, dati });
  const t = conNastro(a(0x2000));
  assert.equal(scrive(t, '10 IF A=0 THEN A=1:LOAD "ML",1,1\n20 SYS $2000:PRINT PEEK($501)\nRUN'), ' 7');
  for (const inizio of [0x0200, 0x11f9, 0x1ff0, 0xcff9]) {
    assert.match(scrive(conNastro(a(inizio), t), 'LOAD'), /\?OUT OF MEMORY ERROR$/, inizio.toString(16));
  }
  assert.match(scrive(conNastro(a(0x11f8), t), 'LOAD'), /LOADING$/);
  assert.equal(scrive(t, 'PRINT PEEK($11FF)\nLIST 10').split('\n')[0], ' 107', 'il programma in memoria resta');
});

test('un programma grande arriva intero e la seconda copia non serve', () => {
  const dati = Uint8Array.from({ length: 6000 }, (_, i) => (i * 7 + (i >> 8)) & 0xff);
  const t = conNastro(impulsiDi({ tipo: 3, nome: ascii('DATI'), inizio: 0x3000, dati }));
  const inizio = t.m.cicli;
  assert.match(t.batti('LOAD'), /LOADING/);
  assert.deepEqual(t.m.ram.slice(0x3000, 0x3000 + dati.length), dati);
  const secondi = (t.m.cicli - inizio) / 2_863_636;
  assert.ok(secondi > 55 && secondi < 65, `${secondi} secondi`);
});

test('file di dati: PRINT#, INPUT#, GET#, ST e CMD', () => {
  const scrivi = `10 OPEN 1,1,1,"DATI"
20 FOR I=1 TO 40:PRINT#1,"RIGA";I:NEXT
30 PRINT#1,"A,B":PRINT#1:PRINT#1,"FINE";
40 CLOSE 1:PRINT "SCRITTO"`;
  const t = new Terminale();
  t.batti(scrivi);
  const nastro = registra('RUN', t);
  const [file] = fileDi(nastro);
  const righe = Array.from({ length: 40 }, (_, i) => `RIGA ${i + 1} \r`).join('');
  assert.deepEqual([file.tipo, testoDi(file.nome), testoDi(file.dati)], [4, 'DATI', `${righe}A,B\r\rFINE`]);

  t.batti(`NEW
10 OPEN 1,1,0,"DATI"
20 INPUT#1,A$:N=N+1:IF N=1 OR N>39 THEN PRINT N;"[";A$;"]";ST
30 IF ST=0 THEN 20
40 CLOSE 1`);
  assert.deepEqual(scrive(conNastro(nastro, t), 'RUN').split('\n'),
    [' 1 [RIGA 1 ] 0', ' 40 [RIGA 40 ] 0', ' 41 [A] 0', ' 42 [FINE] 64']);
  t.batti('20 GET#1,A$:N=N+1:B$=RIGHT$(B$+A$,4)\n40 PRINT N;B$:CLOSE 1');
  assert.equal(scrive(conNastro(nastro, t), 'RUN'), ` ${file.dati.length} FINE`);

  const listato = registra('OPEN 1,1,1,"LISTATO"\nCMD 1:LIST\nPRINT#1:CLOSE 1', t);
  assert.match(testoDi(fileDi(listato)[0].dati), /\r10 OPEN 1,1,0,"DATI"\r20 GET#1/);
});

test('tastiera e schermo come file, ed errori dei file', () => {
  const t = new Terminale();
  assert.equal(scrive(t, '10 OPEN 1,0:OPEN 2,3:INPUT#1,A$:PRINT#2,"<";A$;">":CLOSE 1:CLOSE 2\nRUN\nSENZA DOMANDA'), '<SENZA DOMANDA>');
  const casi: [string, string][] = [
    ['PRINT#1,A', 'FILE NOT OPEN'], ['OPEN 1,3:OPEN 1,3', 'FILE OPEN'], ['OPEN 1,8', 'DEVICE NOT PRESENT'],
    ['OPEN 0,3', 'NOT INPUT FILE'], ['OPEN 1,0:PRINT#1,A', 'NOT OUTPUT FILE'], ['LOAD "X",8', 'DEVICE NOT PRESENT'],
    ['SAVE "X",3', 'ILLEGAL DEVICE NUMBER'], ['FOR I=1 TO 11:OPEN I,3:NEXT', 'TOO MANY FILES'], ['CMD 5', 'FILE NOT OPEN'],
  ];
  for (const [riga, errore] of casi) assert.equal(scrive(t, `CLR:${riga}`), `?${errore} ERROR`, riga);
  assert.equal(scrive(t, 'CLOSE 7:PRINT "OK"'), 'OK');
});

test('PRESS PLAY, motore e RUN/STOP', () => {
  const t = new Terminale();
  const { registratore, tastiera, ram } = { registratore: t.m.registratore, tastiera: t.m.tastiera, ram: t.m.ram };
  const quadri = (n: number) => { for (let i = 0; i < n; i++) t.m.eseguiQuadro(); };
  registratore.inserisci(NASTRO);
  assert.throws(() => t.batti('LOAD', 60), /non finisce/);
  assert.match(t.scritto, /PRESS PLAY ON TAPE$/);
  registratore.premi('PLAY');
  t.esegui();
  assert.match(t.scritto, /PRESS PLAY ON TAPE\nOK\nSEARCHING\nFOUND PROVA +\nLOADING\nREADY\.\n$/);

  // Il motore resta fermo finché il tasto non si alza; poi gira anche senza LOAD.
  ram.set([0x58, 0xcb, 0x80, 0xfd], 0x40000); // CLI, WAI, BRA: lascia lavorare il Kernal
  Object.assign(t.m.cpu, { pbr: 4, pc: 0 });
  quadri(5);
  assert.equal(registratore.gira, false);
  registratore.premi('INDIETRO');
  quadri(12);
  assert.equal(registratore.gira, true);
  quadri(120);
  assert.deepEqual([registratore.tasto, registratore.secondi], [null, 0], 'in fondo il tasto si alza');

  const altro = conNastro(NASTRO);
  assert.throws(() => altro.batti('A=1:LOAD', 200), /non finisce/);
  altro.m.tastiera.premi('stop', [posizione('STOP')]);
  altro.esegui(60);
  assert.match(altro.scritto, /SEARCHING\nBREAK\nREADY\.\n$/);
  assert.equal(altro.m.registratore.gira, false);
  altro.m.tastiera.lascia('stop');
  for (let i = 0; i < 15; i++) altro.m.tastiera.quadro();
  assert.equal(scrive(altro, 'PRINT A'), ' 1');
  assert.equal(tastiera.occupata, false);
});

test('l\'orologio va avanti durante la lettura', () => {
  const t = conNastro(impulsiDi({ tipo: 3, nome: ascii('X'), inizio: 0x3000, dati: new Uint8Array(200) }));
  const inizio = t.m.cicli;
  t.batti('TI$="000000":LOAD');
  const secondi = (t.m.cicli - inizio) / 2_863_636;
  const letti = Number(scrive(t, 'PRINT TI')) / 60;
  assert.ok(Math.abs(letti - secondi) < 0.2, `${letti} invece di ${secondi}`);
});

test('registratore: incidere sopra un nastro cambia solo quel tratto', () => {
  let fronti = 0;
  const r = new Registratore(CLOCK_TAP, () => { fronti++; });
  const cicli = (n: number) => { for (let i = 0; i < n; i++) r.clock(); };
  r.inserisci(Array.from({ length: 100 }, () => 1000));
  r.premi('PLAY');
  cicli(5000);
  assert.deepEqual([fronti, r.secondi], [0, 0], 'senza motore non si muove');
  r.linee(true, false);
  cicli(10_500);
  assert.equal(fronti, 10);
  r.ferma();
  r.premi('REC');
  for (let i = 0; i < 5; i++) { cicli(700); r.linee(true, true); cicli(300); r.linee(true, false); }
  r.ferma();
  const dopo = r.estrai();
  assert.deepEqual(dopo.slice(9, 18).map(Math.round), [1000, 1200, 1000, 1000, 1000, 1000, 800, 1000, 1000]);
  assert.equal(Math.round(dopo.reduce((s, d) => s + d, 0)), 100_000, 'il resto del nastro non si sposta');
  r.vaiA(0.05);
  r.premi('PLAY');
  fronti = 0;
  cicli(20_000);
  assert.ok(Math.abs(fronti - 20) <= 1);
  r.premi('INDIETRO');
  cicli(CLOCK_TAP / 10 + 5000);
  assert.deepEqual([r.tasto, r.secondi], [null, 0]);
});

test('file ZIP: andata e ritorno, e lettura di quelli compressi', async () => {
  const voci = [{ nome: 'nastro.tap', dati: scriviTap(NASTRO) }, { nome: 'perché.prg', dati: Uint8Array.from([1, 2, 3]) }];
  const zip = new Uint8Array(await creaZip(voci).arrayBuffer());
  assert.deepEqual(await leggiZip(zip), voci);
  // La stessa cartella con una sola voce compressa.
  const [prima] = voci;
  const compressi = Uint8Array.from(deflateRawSync(prima.dati));
  const solo = new Uint8Array(await creaZip([{ nome: prima.nome, dati: compressi }]).arrayBuffer());
  new DataView(solo.buffer).setUint16(solo.length - 22 - 46 - prima.nome.length + 10, 8, true);
  assert.deepEqual(await leggiZip(solo), [prima]);
  await assert.rejects(leggiZip(Uint8Array.from([1, 2, 3])), /ZIP/);
});

test('il nastro di esempi della pagina corrisponde ai listati di esempi/', () => {
  assert.equal(readFileSync(new URL('../src/demo/esempi.ts', import.meta.url), 'utf8'), modulo());
  assert.ok(Object.keys(ESEMPI).length >= 4);
});
