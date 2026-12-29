import test from 'node:test';
import assert from 'node:assert/strict';
import { CODICI_TASTI, combinazione, daListato, posizione, Tastiera } from '../src/macchina/tastiera.ts';

const tasto = (nome: string, ...altri: string[]) => [nome, ...altri].map(posizione);
// Tasti premuti nella matrice, in ordine di posizione.
const premuti = (t: Tastiera) => [...t.matrice].flatMap((riga, r) => [0, 1, 2, 3, 4, 5, 6, 7].filter((b) => riga & (1 << b)).map((b) => r * 8 + b));
const quadri = (t: Tastiera, n: number) => Array.from({ length: n }, () => { t.quadro(); return premuti(t); });

test('la matrice è quella del C64', () => {
  // Posizioni della tabella del Kernal del C64, dalla Programmer's Reference Guide.
  const attese: [string, number][] = [
    ['DEL', 0], ['RETURN', 1], ['GIU', 7], ['A', 10], ['SHIFT', 15], ['P', 41], ['HOME', 51], ['SHIFT DESTRO', 52],
    ['1', 56], ['CTRL', 58], ['SPAZIO', 60], ['C=', 61], ['Q', 62], ['STOP', 63],
  ];
  for (const [nome, dove] of attese) assert.equal(posizione(nome), dove, nome);
  assert.throws(() => posizione('ESC'), /Tasto sconosciuto: ESC/);
});

test('codici dei tasti: da soli, con SHIFT, con C= e con CTRL', () => {
  const codici = (nome: string) => [0, 1, 2, 3].map((k) => CODICI_TASTI[k * 64 + posizione(nome)]);
  assert.deepEqual(codici('A'), [65, 193, 176, 1]);
  assert.deepEqual(codici('Q'), [81, 209, 171, 17]);
  assert.deepEqual(codici('RETURN').slice(0, 2), [13, 141]);
  assert.deepEqual(codici('HOME').slice(0, 2), [19, 147]);
  assert.deepEqual(['F1', 'F3', 'F5', 'F7'].map((f) => codici(f).slice(0, 2)), [[133, 137], [134, 138], [135, 139], [136, 140]]);
  // I 16 colori: CTRL e poi C= con i tasti da 1 a 8.
  assert.deepEqual([...'12345678'].map((n) => codici(n)[3]), [144, 5, 28, 159, 156, 30, 31, 158]);
  assert.deepEqual([...'12345678'].map((n) => codici(n)[2]), [129, 149, 150, 151, 152, 153, 154, 155]);
  assert.deepEqual([codici('9')[3], codici('0')[3]], [18, 146], 'inverso acceso e spento');
  for (const nome of ['SHIFT', 'SHIFT DESTRO', 'C=', 'CTRL']) assert.deepEqual(codici(nome), [255, 255, 255, 255]);
});

test('ogni carattere trova i suoi tasti', () => {
  const attese: [string, number[]][] = [
    ['a', tasto('A')], ['z', tasto('Z')], ['A', tasto('SHIFT', 'A')], ['Z', tasto('SHIFT', 'Z')], ['7', tasto('7')], [' ', tasto('SPAZIO')], ['\n', tasto('RETURN')],
    ['!', tasto('SHIFT', '1')], ['"', tasto('SHIFT', '2')], ['?', tasto('SHIFT', '/')], ['[', tasto('SHIFT', ':')],
    ['{', tasto('CTRL', ',')], ['~', tasto('CTRL', '-')], ['è', tasto('C=', '.')], ['ù', tasto('C=', '=')],
    ['π', tasto('SHIFT', '↑')], ['^', tasto('↑')], ['\\', tasto('£')], ['£', tasto('£')],
  ];
  for (const [lettera, tasti] of attese) assert.deepEqual(combinazione(lettera), tasti, lettera);
});

test('i caratteri che il C24 non ha si saltano, invece di diventare semigrafici', () => {
  for (const lettera of ['€', 'ç', '°', '«', 'È', '日']) assert.equal(combinazione(lettera), null, lettera);
  const t = new Tastiera();
  assert.equal(t.occupata, false);
  t.batti('a€b');
  assert.deepEqual([t.arretrate, t.occupata], [2, true]);
});

test('un listato perde le maiuscole fuori dalle virgolette e scambia quelle dentro', () => {
  assert.equal(daListato('10 PRINT "Ciao, MONDO";a$'), '10 print "cIAO, mondo";a$');
  assert.equal(daListato('PRINT "uno"+B$+"Due'), 'print "UNO"+b$+"dUE', 'le virgolette possono restare aperte');
  assert.equal(daListato('A="x\nPRINT B'), 'a="X\nprint b', 'ogni riga ricomincia da capo');
});

test('una battuta dura due quadri, e tra due uguali il tasto si alza', () => {
  const t = new Tastiera();
  t.batti('aa');
  const [a, su] = [tasto('A'), [] as number[]];
  const visti = quadri(t, 8);
  const inizio = visti.findIndex((v) => v.length);
  assert.deepEqual(visti.slice(inizio, inizio + 2), [a, a]);
  const secondo = visti.findIndex((v, i) => i > inizio + 1 && v.length);
  assert.ok(secondo - inizio >= 4, 'due quadri giù e almeno due su');
  assert.deepEqual(visti.slice(inizio + 2, secondo), Array.from({ length: secondo - inizio - 2 }, () => su));
  assert.equal(quadri(t, 4).at(-1)?.length, 0);
  assert.equal(t.occupata, false);
});

test('RUN/STOP battuto dura dieci quadri, perché il BASIC lo guarda di rado', () => {
  const t = new Tastiera();
  t.battiTasti(posizione('STOP'));
  assert.equal(quadri(t, 20).filter((v) => v.length).length, 10);
});

test('un tasto tenuto resta giù finché non si lascia, anche se il browser lo ripete', () => {
  const t = new Tastiera();
  t.premi('KeyA', tasto('A'));
  t.premi('KeyA', tasto('A'));
  assert.ok(quadri(t, 50).every((v) => v.length === 1));
  t.lascia('KeyA');
  assert.deepEqual(quadri(t, 1), [[]]);
  assert.equal(quadri(t, 10).flat().length, 0, 'la ripetizione non ha lasciato altre battute');
  // Premuto e lasciato tra un quadro e l'altro: il Kernal deve vederlo lo stesso.
  t.premi('KeyB', tasto('B'));
  t.lascia('KeyB');
  assert.equal(quadri(t, 6).filter((v) => v.length).length, 2);
  // Quando la pagina perde il fuoco si alzano tutti.
  t.premi('KeyC', tasto('C'));
  t.premi('KeyD', tasto('D'));
  assert.equal(quadri(t, 5).at(-1)?.length, 2);
  t.lasciaTutti();
  assert.equal(quadri(t, 3).at(-1)?.length, 0);
});

test('scrivendo in fretta SHIFT vale solo per il suo tasto', () => {
  const t = new Tastiera();
  t.premi('KeyA', tasto('SHIFT', 'A'));
  t.premi('KeyB', tasto('B'));
  const visti = quadri(t, 6);
  assert.deepEqual(visti[0], tasto('A', 'SHIFT'), 'una battuta per volta');
  assert.deepEqual(visti.at(-1), tasto('A', 'B'), 'con B lo SHIFT di A non conta più');
  t.premi('KeyC', tasto('C=', 'C'));
  assert.deepEqual(quadri(t, 3).at(-1), tasto('A', 'C', 'B', 'C=').sort((x, y) => x - y));
});

test('la matrice si legge dalle righe e dalle colonne', () => {
  const t = new Tastiera();
  t.premi('x', tasto('SHIFT', 'A')); // A: linea 1, bit 2; SHIFT: linea 1, bit 7
  t.quadro();
  assert.deepEqual(t.piedini(0xff, 0xff), [0xff, 0xff], 'nessuna linea bassa');
  assert.deepEqual(t.piedini(0xfd, 0xff), [0xfd, 0x7b]);
  assert.deepEqual(t.piedini(0xfe, 0xff), [0xfe, 0xff], 'linea di altri tasti');
  assert.deepEqual(t.piedini(0x00, 0xff), [0x00, 0x7b]);
  assert.deepEqual(t.piedini(0xff, 0xfb), [0xfd, 0xfb], 'al contrario, dalla porta B alla A');
  assert.deepEqual(t.piedini(0xff, 0xfe), [0xff, 0xfe]);
});
