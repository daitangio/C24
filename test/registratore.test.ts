import test from 'node:test';
import assert from 'node:assert/strict';
import { CLOCK_TAP, type Impulsi } from '../src/macchina/nastro.ts';
import { DURATA, Registratore } from '../src/macchina/registratore.ts';

// Un registratore il cui clock va come le durate dei file TAP, con il motore acceso.
function prepara(impulsi: Impulsi) {
  const fronti: number[] = [];
  let ciclo = 0;
  const r = new Registratore(CLOCK_TAP, () => fronti.push(ciclo));
  const cicli = (n: number) => { for (let i = 0; i < n; i++) { ciclo++; r.clock(); } };
  // Un impulso inciso: il fronte arriva dopo "durata" cicli.
  const incidi = (...durate: number[]) => {
    for (const d of durate) { cicli(d - 100); r.linee(true, true); cicli(100); r.linee(true, false); }
  };
  r.inserisci(impulsi);
  r.linee(true, false);
  return { r, fronti, cicli, incidi };
}
const cento = () => Array.from({ length: 100 }, () => 1000);
const interi = (impulsi: Impulsi) => impulsi.map(Math.round);
const posizione = (r: Registratore) => Math.round(r.secondi * CLOCK_TAP);

test('incidere sopra un nastro cambia solo quel tratto', () => {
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

test('gli impulsi si leggono alla distanza giusta, a qualunque clock', () => {
  const durate = [400, 600, 5000, 350];
  const { r, fronti, cicli } = prepara(durate);
  r.premi('PLAY');
  cicli(10_000);
  assert.deepEqual(fronti, [400, 1000, 6000, 6350]);
  // Con un clock doppio lo stesso nastro dura il doppio dei cicli.
  let conta = 0;
  const veloce = new Registratore(2 * CLOCK_TAP, () => { conta++; });
  veloce.inserisci(durate);
  veloce.linee(true, false);
  veloce.premi('PLAY');
  for (let i = 0; i < 1999; i++) veloce.clock();
  assert.equal(conta, 1);
  veloce.clock();
  assert.equal(conta, 2);
});

test('cambiando tasto il contatto si apre per un decimo di secondo', () => {
  const { r, cicli } = prepara(cento());
  r.premi('PLAY');
  assert.deepEqual([r.tastoGiu, r.tasto, r.gira], [true, 'PLAY', true], 'da fermo il tasto scende subito');
  r.premi('AVANTI');
  assert.deepEqual([r.tastoGiu, r.gira], [false, false]);
  cicli(CLOCK_TAP / 10 - 2);
  assert.equal(r.tastoGiu, false);
  cicli(4);
  assert.deepEqual([r.tastoGiu, r.tasto], [true, 'AVANTI']);
  r.premi('PLAY');
  r.ferma();
  cicli(CLOCK_TAP / 5);
  assert.equal(r.tasto, null, 'Stop annulla anche il tasto in arrivo');
});

test('AVANTI e INDIETRO vanno 25 volte più veloci e non mandano impulsi', () => {
  const { r, fronti, cicli } = prepara(cento());
  r.premi('AVANTI');
  cicli(2000);
  assert.deepEqual([posizione(r), fronti.length], [50_000, 0]);
  r.ferma();
  r.premi('INDIETRO');
  cicli(780);
  assert.deepEqual([posizione(r), fronti.length], [30_500, 0]);
  // La lettura riprende a metà del trentunesimo impulso.
  r.ferma();
  r.premi('PLAY');
  const inizio = fronti.length;
  cicli(1600);
  assert.equal(fronti.length - inizio, 2);
  assert.equal(fronti[1] - fronti[0], 1000);
  assert.equal(posizione(r), 32_100);
});

test('ai due capi del nastro i tasti si alzano', () => {
  const { r, fronti, cicli } = prepara(cento());
  r.premi('AVANTI');
  cicli(1000);
  r.ferma();
  r.premi('INDIETRO');
  cicli(1100);
  assert.deepEqual([r.tasto, r.secondi], [null, 0]);
  r.premi('PLAY');
  cicli(1000);
  assert.equal(fronti.length, 1, 'dall\'inizio il primo impulso è intero');

  r.vaiA(30 * 60 - 0.01); // un lato di una C60 dura mezz'ora
  assert.equal(DURATA, 30 * 60 * CLOCK_TAP);
  r.premi('PLAY');
  cicli(CLOCK_TAP / 100 - 10);
  assert.equal(r.tasto, 'PLAY');
  cicli(20);
  assert.equal(r.tasto, null);
});

test('tornando indietro dal tratto vuoto si ritrova l\'ultimo impulso', () => {
  const { r, fronti, cicli } = prepara([1000, 1000, 4000]);
  r.vaiA(10_000 / CLOCK_TAP);
  r.premi('INDIETRO');
  cicli(100); // 2500 cicli più indietro: ancora nel vuoto
  assert.equal(posizione(r), 7500);
  cicli(100); // a 5000, dentro l'ultimo impulso, che finisce a 6000
  r.ferma();
  r.premi('PLAY');
  cicli(3000);
  assert.deepEqual(fronti, [200 + 1000]);
  // Ancora più indietro, fino a metà del primo impulso, si rileggono tutti.
  r.vaiA(7500 / CLOCK_TAP);
  r.premi('INDIETRO');
  cicli(280);
  r.ferma();
  assert.equal(posizione(r), 500);
  r.premi('PLAY');
  cicli(6000);
  assert.deepEqual(fronti.slice(1), [3480 + 500, 3480 + 1500, 3480 + 5500]);
});

test('incidere silenzio cancella il tratto e non sposta il resto', () => {
  const { r, cicli } = prepara(cento());
  r.vaiA(10_400 / CLOCK_TAP);
  r.premi('REC');
  cicli(2000);
  r.ferma();
  // Restano i primi 10 fronti; quelli a 11.000 e 12.000 non ci sono più.
  const dopo = interi(r.estrai());
  assert.deepEqual(dopo.slice(9, 12), [1000, 3000, 1000]);
  assert.equal(dopo.length, 98);
  assert.equal(posizione(r), 12_400);
  // Si può riprendere a leggere da lì: il prossimo fronte è a 13.000.
  const { r: altro, fronti, cicli: passa } = prepara(cento());
  altro.vaiA(10_400 / CLOCK_TAP);
  altro.premi('REC');
  passa(2000);
  altro.ferma();
  altro.premi('PLAY');
  passa(1700);
  assert.deepEqual(fronti, [2600, 3600]);
});

test('incidere dopo la fine conserva il tratto vuoto', () => {
  const { r, incidi } = prepara([1000, 1000]);
  r.vaiA(7000 / CLOCK_TAP);
  r.premi('REC');
  incidi(500, 700);
  r.ferma();
  assert.deepEqual(interi(r.estrai()), [1000, 1000, 5400, 700]);
  // Lo stesso su un nastro vuoto fatto avanzare.
  const vuoto = prepara([]);
  vuoto.r.vaiA(3000 / CLOCK_TAP);
  vuoto.r.premi('REC');
  vuoto.incidi(500);
  vuoto.r.ferma();
  assert.deepEqual(interi(vuoto.r.estrai()), [3400]);
});

test('incidere sull\'ultimo impulso non ne perde la fine', () => {
  const { r, fronti, cicli, incidi } = prepara([1000, 9000]);
  r.vaiA(1000 / CLOCK_TAP);
  r.premi('REC');
  incidi(500, 500);
  r.ferma();
  assert.deepEqual(interi(r.estrai()), [1000, 400, 500, 8100]);
  // Senza riavvolgere si legge il seguito: il vecchio fronte era a 10.000 e siamo a 2000.
  const inizio = 1000; // cicli passati a incidere
  r.premi('PLAY');
  cicli(9000);
  assert.deepEqual(fronti, [inizio + 8000]);
});

test('due incisioni con REC sempre giù restano separate, anche se la pagina legge il nastro in mezzo', () => {
  const senza = prepara([]);
  senza.r.premi('REC');
  senza.incidi(500, 600);
  senza.cicli(3000);
  senza.incidi(700);
  const con = prepara([]);
  con.r.premi('REC');
  con.incidi(500, 600);
  assert.equal(con.r.estrai().length, 2);
  assert.deepEqual([con.r.tasto, con.r.inciso], ['REC', false]);
  con.cicli(1000);
  con.r.estrai();
  con.cicli(2000);
  con.incidi(700);
  assert.deepEqual(interi(senza.r.estrai()), [400, 600, 3700]);
  assert.deepEqual(interi(con.r.estrai()), [400, 600, 3700]);
});

test('se il computer scrive senza REC il nastro resta com\'era e c\'è un avviso', () => {
  const { r, incidi } = prepara(cento());
  incidi(500);
  assert.equal(r.scritturaPersa, false, 'a tasti alzati il computer non sta registrando');
  r.premi('PLAY');
  assert.equal(r.scritturaPersa, false);
  incidi(500, 500);
  assert.equal(r.scritturaPersa, true);
  assert.deepEqual(r.estrai(), cento());
  r.ferma();
  r.premi('REC');
  assert.equal(r.scritturaPersa, false, 'premere un tasto toglie l\'avviso');
  // A motore spento la linea si muove ma il nastro no.
  r.linee(false, false);
  r.linee(false, true);
  r.linee(true, true);
  assert.equal(r.inciso, false);
});

test('inserire un nastro lo mette all\'inizio e alza i tasti', () => {
  const { r, fronti, cicli, incidi } = prepara([]);
  assert.equal(r.vuoto, true);
  r.premi('REC');
  incidi(500);
  assert.deepEqual([r.vuoto, r.inciso], [false, true]);
  r.inserisci([1000, 1000]);
  assert.deepEqual([r.tasto, r.secondi, r.vuoto, r.inciso], [null, 0, false, false]);
  assert.deepEqual(r.estrai(), [1000, 1000], 'dell\'incisione sul nastro di prima non resta nulla');
  r.premi('PLAY');
  const prima = 500;
  cicli(5000);
  assert.deepEqual(fronti, [prima + 1000, prima + 2000]);
});
