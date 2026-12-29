import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import {
  daPrg, fileDi, impulsiDi, inPrg, leggiTap, scriviTap, type FileNastro, type Impulsi,
} from '../src/macchina/nastro.ts';
import { creaZip, leggiZip } from '../src/pagina/zip.ts';

const ascii = (testo: string) => Uint8Array.from(testo, (l) => l.charCodeAt(0));
const testoDi = (byte: Uint8Array): string => String.fromCharCode(...byte);
const PRG: FileNastro = { tipo: 1, nome: ascii('PROVA'), inizio: 0x0801, dati: Uint8Array.from({ length: 70 }, (_, i) => i * 29) };
const NASTRO = impulsiDi(PRG);

// Codifica di un blocco scritta a parte, seguendo la descrizione del formato del C64: un byte è
// lungo + medio, poi 8 bit dal più basso e la parità dispari; 1 è medio + breve, 0 breve + medio.
const [B, M, L] = [352, 512, 672].map((micro) => (micro * 985_248) / 1e6);
const byteDi = (v: number): Impulsi => {
  const bit = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => (v >> n) & 1);
  const parita = 1 - (bit.reduce((s, x) => s + x, 0) % 2);
  return [L, M, ...[...bit, parita].flatMap((x) => (x ? [M, B] : [B, M]))];
};
const bloccoDi = (dati: Uint8Array): Impulsi => [0x89, 0x09].flatMap((primo) => [
  ...Array.from({ length: 50 }, () => B),
  ...Array.from({ length: 9 }, (_, i) => byteDi(primo - i)).flat(),
  ...[...dati].flatMap(byteDi), ...byteDi(dati.reduce((s, x) => s ^ x, 0)), L, B,
]);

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

test('file TAP: intestazione e impulsi, byte per byte', () => {
  assert.deepEqual([...scriviTap([384, 2040, 2048, 1])], [
    ...ascii('C64-TAPE-RAW'), 1, 0, 0, 0, // versione 1
    7, 0, 0, 0, // lunghezza dei dati
    48, 255, 0, 0, 8, 0, 1, // in ottavi; da 2.048 cicli in su, uno zero e 3 byte
  ]);
  const lungo = scriviTap(Array.from({ length: 70_000 }, () => 384));
  assert.deepEqual([...lungo.subarray(16, 20)], [0x70, 0x11, 1, 0]);
});

test('un file TAP troncato dà gli impulsi interi che contiene', () => {
  const file = scriviTap([384, 536, 5_000_000]);
  assert.equal(file.length, 26);
  assert.deepEqual(leggiTap(file.subarray(0, 25)), [384, 536]);
  assert.deepEqual(leggiTap(file.subarray(0, 21)), [384]);
  assert.deepEqual(leggiTap(file.subarray(0, 20)), []);
  assert.throws(() => leggiTap(file.subarray(0, 19)), /Non è un file TAP/);
});

test('file PRG: indirizzo, tipo e dati', () => {
  const nome = ascii('X');
  assert.deepEqual(daPrg(Uint8Array.from([0x01, 0x08, 7]), nome), { tipo: 1, nome, inizio: 0x0801, dati: Uint8Array.from([7]) });
  const macchina = daPrg(Uint8Array.from([0x00, 0xc0, 0x60, 0xea]), nome);
  assert.deepEqual([macchina.tipo, macchina.inizio, [...macchina.dati]], [3, 0xc000, [0x60, 0xea]], 'non parte come programma BASIC');
  assert.deepEqual([...inPrg(macchina)], [0x00, 0xc0, 0x60, 0xea]);
  assert.throws(() => daPrg(Uint8Array.from([0x01, 0x08]), nome), /vuoto/);
});

test('gli impulsi di un programma seguono il formato del C64', () => {
  const programma: FileNastro = { tipo: 3, nome: ascii('UN NOME DI DICIOTTO'), inizio: 0x12fe, dati: Uint8Array.from([0x00, 0xff, 0x5a]) };
  // Testata: tipo, inizio, fine e 16 caratteri del nome; il resto dei 192 byte è spazi.
  const testata = new Uint8Array(192).fill(0x20);
  testata.set([3, 0xfe, 0x12, 0x01, 0x13, ...ascii('UN NOME DI DICIO')]);
  const classe = (d: number) => (d < (B + M) / 2 ? 'B' : d < (M + L) / 2 ? 'M' : 'L');
  for (const d of new Set(impulsiDi(programma))) {
    const nominale = { B, M, L }[classe(d)];
    assert.ok(Math.abs(d / nominale - 1) < 0.12, `impulso da ${d} cicli`);
  }
  // Contano le sequenze: la lunghezza dei tratti iniziali è libera.
  const forma = (impulsi: Impulsi) => impulsi.map(classe).join('').replace(/B{20,}/g, ' ').trim();
  assert.equal(forma(impulsiDi(programma)), forma([...bloccoDi(testata), ...bloccoDi(programma.dati), ...Array.from({ length: 50 }, () => B)]));
});

test('un file di dati si legge da tutti i suoi blocchi, fino allo zero', () => {
  const blocco = (tipo: number, contenuto: Uint8Array) => {
    const b = new Uint8Array(192).fill(tipo === 2 ? 0 : 0x20);
    b.set([tipo, ...contenuto]);
    return bloccoDi(b);
  };
  const testo = ascii('ABCDEFGH'.repeat(48).slice(0, 380));
  const nastro = [
    ...blocco(4, ascii('\0\0\0\0DATI')), ...blocco(2, testo.subarray(0, 191)), ...blocco(2, testo.subarray(191)),
    ...impulsiDi(PRG),
  ];
  const [dati, programma, ...altri] = fileDi(nastro);
  assert.deepEqual([dati.tipo, testoDi(dati.nome), dati.inizio, dati.da], [4, 'DATI', 0, 0]);
  assert.deepEqual(dati.dati, testo);
  assert.deepEqual([testoDi(programma.nome), programma.dati, altri.length], ['PROVA', PRG.dati, 0]);
  // Un blocco di dati pieno non ha lo zero; quello di una testata senza nome sì.
  assert.equal(fileDi([...blocco(4, new Uint8Array(4)), ...blocco(2, testo.subarray(0, 191))])[0].dati.length, 191);
  assert.equal(fileDi(blocco(4, new Uint8Array(4)))[0].nome.length, 0);
  // Una testata di un tipo sconosciuto non è un file.
  assert.deepEqual(fileDi(blocco(5, new Uint8Array(4))), []);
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

test('file ZIP: intestazioni, date e CRC-32', async () => {
  // Il CRC-32 di "123456789" è il valore di prova pubblico dell'algoritmo.
  const zip = new Uint8Array(await creaZip([{ nome: 'a.txt', dati: ascii('123456789') }, { nome: 'b', dati: ascii('') }]).arrayBuffer());
  const v = new DataView(zip.buffer);
  assert.deepEqual([v.getUint32(0, true), v.getUint16(8, true)], [0x04034b50, 0], 'nessuna compressione');
  assert.deepEqual([v.getUint32(14, true), v.getUint32(18, true), v.getUint32(22, true)], [0xcbf43926, 9, 9]);
  const indice = 30 + 5 + 9 + 30 + 1;
  assert.equal(v.getUint32(indice, true), 0x02014b50);
  assert.equal(v.getUint32(indice + 16, true), 0xcbf43926);
  const seconda = indice + 46 + 5;
  assert.deepEqual([v.getUint32(seconda + 16, true), v.getUint32(seconda + 42, true)], [0, 44], 'CRC di un file vuoto e sua posizione');
  const fine = seconda + 46 + 1;
  assert.equal(zip.length, fine + 22);
  assert.deepEqual([v.getUint16(fine + 10, true), v.getUint32(fine + 12, true), v.getUint32(fine + 16, true)], [2, fine - indice, indice]);
});

test('file ZIP di altri programmi: campi in più, note e compressioni ignote', async () => {
  // Un campo extra di 4 byte nella testa di ogni file, uno di 6 e una nota nell'indice, una nota in fondo.
  const corto = (n: number) => [n & 0xff, n >> 8];
  const lungo = (n: number) => [...corto(n & 0xffff), ...corto(n >>> 16)];
  const crea = (metodo: number) => {
    const file: number[] = [];
    const indice: number[] = [];
    for (const [nome, dati] of [['uno', 'primo'], ['due', 'secondo']]) {
      const comuni = [...corto(20), ...corto(0), ...corto(metodo), ...lungo(0), ...lungo(0), ...lungo(dati.length), ...lungo(dati.length), ...corto(3)];
      indice.push(...lungo(0x02014b50), ...corto(20), ...comuni, ...corto(6), ...corto(4), ...corto(0), ...corto(0), ...lungo(0), ...lungo(file.length),
        ...ascii(nome), 1, 2, 3, 4, 5, 6, ...ascii('nota'));
      file.push(...lungo(0x04034b50), ...comuni, ...corto(4), ...ascii(nome), 9, 9, 9, 9, ...ascii(dati));
    }
    return Uint8Array.from([...file, ...indice, ...lungo(0x06054b50), 0, 0, 0, 0, ...corto(2), ...corto(2),
      ...lungo(indice.length), ...lungo(file.length), ...corto(7), ...ascii('in coda')]);
  };
  const voci = await leggiZip(crea(0));
  assert.deepEqual(voci.map(({ nome, dati }) => [nome, testoDi(dati)]), [['uno', 'primo'], ['due', 'secondo']]);
  await assert.rejects(leggiZip(crea(12)), /Compressione/);
});
