// Prove del SID. Molti casi e valori attesi vengono da test/sid_test.c di
// ChronoCoders/C64 (licenza MIT, vedi src/chip/LICENZA-ChronoCoders-C64.txt).

import test from 'node:test';
import assert from 'node:assert/strict';
import { GATE, PERIODI, QUADRA, RING, RUMORE, SEGA, SID, SYNC, Sid, TEST, TRIANGOLO } from '../src/chip/sid.ts';
import { creaFir, FASI, PRESE } from '../src/chip/ricampiona.ts';
import { C24 } from '../src/macchina/c24.ts';
import { posizione } from '../src/macchina/tastiera.ts';
import { ROM } from '../src/rom/rom.ts';
import { Terminale } from '../strumenti/basic.ts';

const CLOCK = 1_022_727;
const AUDIO = 48_000;
const nuovo = () => new Sid(CLOCK);

function imposta(s: Sid, voce: number, { hertz = 0, controllo = 0, ac = 0, sr = 0xf0, impulso = 0x800 }): void {
  const frequenza = Math.round((hertz * 2 ** 24) / CLOCK);
  const r = voce * SID.VOCE;
  s.scrivi(r + SID.FREQ, frequenza & 0xff);
  s.scrivi(r + SID.FREQ_ALTA, frequenza >> 8);
  s.scrivi(r + SID.IMPULSO, impulso & 0xff);
  s.scrivi(r + SID.IMPULSO_ALTO, impulso >> 8);
  s.scrivi(r + SID.ATTACCO_CADUTA, ac);
  s.scrivi(r + SID.SOSTEGNO_RILASCIO, sr);
  s.scrivi(r + SID.CONTROLLO, controllo);
}

function campiona(s: Sid, secondi: number): Float32Array {
  const campioni = new Float32Array(Math.ceil(secondi * AUDIO) + 1000);
  let n = 0;
  for (let resta = Math.round(secondi * CLOCK); resta > 0; resta -= 17_045) {
    s.avanza(Math.min(resta, 17_045));
    campioni.set(s.campioni.subarray(0, s.pronti), n);
    n += s.pronti;
    s.pronti = 0;
  }
  return campioni.subarray(0, n);
}

// Ampiezza di una frequenza negli ultimi 16.384 campioni, con finestra di Hann.
function ampiezza(x: Float32Array, hertz: number): number {
  const N = 16_384;
  let re = 0;
  let im = 0;
  for (let i = 0; i < N; i++) {
    const v = x[x.length - N + i] * (1 - Math.cos((2 * Math.PI * i) / N));
    const angolo = (2 * Math.PI * hertz * i) / AUDIO;
    re += v * Math.cos(angolo);
    im += v * Math.sin(angolo);
  }
  return (2 * Math.hypot(re, im)) / N;
}
const decibel = (a: number, b: number) => 20 * Math.log10(a / b);
const vicino = (a: number, b: number, scarto: number, cosa: string) => assert.ok(Math.abs(a - b) <= scarto, `${cosa}: ${a}, atteso ${b}`);

test('rumore: il primo valore è $FE e resta tale dopo il primo passo', () => {
  const s = nuovo();
  imposta(s, 2, { controllo: RUMORE });
  assert.equal(s.leggi(SID.OSC3), 0xfe);
  s.scrivi(2 * SID.VOCE + SID.FREQ_ALTA, 0x80);
  s.avanza(16);
  assert.equal(s.leggi(SID.OSC3), 0xfe);
  const visti = new Set<number>();
  for (let i = 0; i < 4000; i++) { s.avanza(32); visti.add(s.leggi(SID.OSC3)); }
  assert.ok(visti.size > 250, 'poi prende quasi tutti i valori');
});

test('rumore: solo insieme a un\'altra forma d\'onda perde bit, e TEST lo ripristina', () => {
  const dopo = (controllo: number) => {
    const s = nuovo();
    s.scrivi(SID.FREQ_ALTA, 0x80);
    s.scrivi(SID.CONTROLLO, controllo);
    s.avanza(8192);
    return s;
  };
  const solo = dopo(RUMORE).voci[0].rumore;
  assert.equal(dopo(SEGA).voci[0].rumore, solo);
  const misto = dopo(RUMORE | SEGA);
  assert.notEqual(misto.voci[0].rumore, solo);
  // Un solo passo: si azzerano i bit d'uscita dove l'altra forma d'onda vale 0, gli altri no.
  const passo = (controllo: number) => {
    const s = nuovo();
    s.scrivi(SID.CONTROLLO, controllo);
    s.voci[0].rumore = 0x7fffff;
    s.voci[0].fase = 0xa7ffff;
    s.scrivi(SID.FREQ, 1);
    s.avanza(1); // il bit 19 passa a 1 e la sega vale $A80
    return s.voci[0].uscita() >> 4;
  };
  assert.deepEqual([passo(RUMORE), passo(RUMORE | SEGA)], [0xff, 0xa8]);
  misto.scrivi(SID.CONTROLLO, TEST);
  assert.equal(misto.voci[0].rumore, 0x7ffff8);
});

test('forme d\'onda semplici', () => {
  const s = nuovo();
  const [voce] = s.voci;
  const uscite = (controllo: number, fasi: number[]) => {
    s.scrivi(SID.CONTROLLO, controllo);
    return fasi.map((fase) => { voce.fase = fase; return voce.uscita(); });
  };
  assert.deepEqual(uscite(SEGA, [0, 0x800000, 0xabcdef]), [0, 0x800, 0xabc]);
  assert.deepEqual(uscite(TRIANGOLO, [0, 0x800000, 0xabcdef]), [0, 0xfff, 0xa86]);
  s.scrivi(SID.IMPULSO_ALTO, 0xf8); // contano solo i 4 bit bassi
  assert.deepEqual(uscite(QUADRA, [0, 0x7fffff, 0x800000]), [0, 0, 0xfff]);
  assert.deepEqual(uscite(QUADRA | TEST, [0x400000]), [0xfff], 'TEST tiene alta la quadra');
  s.scrivi(SID.IMPULSO_ALTO, 0);
  assert.deepEqual(uscite(QUADRA, [0, 0xffffff]), [0xfff, 0xfff], 'con impulso 0 non cambia mai');
  uscite(SEGA, [0x123456]);
  assert.deepEqual(uscite(0, [0xffffff]), [0x123], 'senza forma d\'onda resta l\'ultimo valore');
});

test('forme d\'onda combinate: più deboli di quelle semplici, ma non mute', () => {
  const s = nuovo();
  const [voce] = s.voci;
  s.scrivi(SID.IMPULSO_ALTO, 8);
  for (const forme of [TRIANGOLO | SEGA, QUADRA | SEGA, QUADRA | TRIANGOLO, QUADRA | TRIANGOLO | SEGA]) {
    s.scrivi(SID.CONTROLLO, forme);
    const valori = Array.from({ length: 4096 }, (_, i) => { voce.fase = i << 12; return voce.uscita(); });
    const massimo = Math.max(...valori);
    assert.ok(massimo > 0x400 && massimo < 0xc00, `${forme}: massimo ${massimo}`);
    if (forme & QUADRA) assert.ok(valori.slice(0, 2048).every((v) => v === 0), 'la quadra bassa azzera tutto');
  }
});

test('RING e SYNC usano la voce precedente', () => {
  const s = nuovo();
  const [a, b, c] = s.voci;
  s.scrivi(SID.CONTROLLO, TRIANGOLO | RING);
  a.fase = 0x100000;
  const prima = a.uscita();
  b.fase = 0x800000;
  assert.equal(a.uscita(), prima);
  c.fase = 0x800000;
  assert.equal(a.uscita(), 0xfff - prima);

  s.scrivi(SID.CONTROLLO, SEGA | SYNC);
  s.scrivi(SID.FREQ, 1);
  s.scrivi(2 * SID.VOCE + SID.FREQ, 1);
  c.fase = 0x7ffffe;
  a.fase = 0x400000;
  s.avanza(1);
  assert.equal(a.fase, 0x400001);
  s.avanza(1);
  assert.equal(a.fase, 0, 'riparte quando sale il bit alto della voce 3');
});

test('inviluppo: tempi di attacco e caduta', () => {
  const s = nuovo();
  const [voce] = s.voci;
  imposta(s, 0, { controllo: SEGA | GATE, sr: 0 });
  s.avanza(255 * PERIODI[0] - 1);
  assert.ok(voce.livello < 255);
  s.avanza(1);
  assert.equal(voce.livello, 255);
  let cicli = 0;
  while (voce.livello > 0 && cicli < 20_000) { s.avanza(1); cicli++; }
  assert.equal(cicli, 756 * PERIODI[0], 'la discesa dura tre volte la salita');
});

test('inviluppo: sostegno e rilascio', () => {
  for (const sostegno of [0, 8, 15]) {
    const s = nuovo();
    imposta(s, 0, { controllo: SEGA | GATE, sr: sostegno << 4 });
    s.avanza(10_000);
    assert.equal(s.voci[0].livello, sostegno * 17);
    s.scrivi(SID.CONTROLLO, SEGA);
    s.avanza(10_000);
    assert.equal(s.voci[0].livello, 0);
  }
  const s = nuovo();
  imposta(s, 2, { controllo: SEGA | GATE, sr: 0x80 });
  s.avanza(10_000);
  assert.equal(s.leggi(SID.ENV3), 136);
  s.scrivi(2 * SID.VOCE + SID.SOSTEGNO_RILASCIO, 0xf0);
  s.avanza(10_000);
  assert.equal(s.leggi(SID.ENV3), 0, 'alzare il sostegno non fa risalire il livello');
});

test('inviluppo: il contatore già oltre il nuovo periodo fa tutto il giro', () => {
  for (const oltre of [0, 1, 291]) {
    const s = nuovo();
    const [voce] = s.voci;
    imposta(s, 0, { controllo: SEGA | GATE, ac: 0xf0 });
    while (voce.contatore !== PERIODI[0] + oltre) s.avanza(1);
    s.scrivi(SID.ATTACCO_CADUTA, 0);
    let cicli = 0;
    while (voce.livello === 0) { s.avanza(1); cicli++; }
    assert.equal(cicli, 0x8000 - oltre);
  }
});

test('le voci ferme avanzano in un colpo solo, con lo stesso risultato', () => {
  let seme = 3;
  const caso = (n: number) => { seme = (Math.imul(seme, 1103515245) + 12345) >>> 0; return Math.floor((seme / 2 ** 32) * n); };
  const [insieme, unoAUno] = [nuovo(), nuovo()];
  const stato = (s: Sid) => s.voci.map((v) => [v.fase, v.rumore, v.livello, v.contatore, v.uscita()]);
  for (let i = 0; i < 400; i++) {
    const registro = caso(21);
    // Attacco e rilascio brevi, così le voci si fermano spesso.
    const valore = registro % 7 >= 5 ? caso(256) & 0x33 : registro % 7 === 4 && caso(4) ? caso(16) << 4 : caso(256);
    for (const s of [insieme, unoAUno]) s.scrivi(registro, valore);
    const cicli = 1 + caso(40_000);
    insieme.avanza(cicli);
    for (let k = 0; k < cicli; k++) unoAUno.avanza(1);
    assert.deepEqual(stato(insieme), stato(unoAUno), `passo ${i}`);
  }
});

test('i registri di comando non si leggono; i paddle assenti danno 255', () => {
  const s = nuovo();
  for (let r = 0; r <= SID.VOLUME; r++) s.scrivi(r, 0xff);
  for (let r = 0; r <= SID.VOLUME; r++) assert.equal(s.leggi(r), 0);
  assert.deepEqual([s.leggi(SID.POT_X), s.leggi(SID.POT_Y)], [255, 255]);
  s.paddle[1] = 40;
  assert.equal(s.leggi(SID.POT_Y), 40);
});

test('audio: numero di campioni, intonazione, armoniche e volume', () => {
  const suona = (volume: number, controllo = TRIANGOLO) => {
    const s = nuovo();
    s.campionaA(AUDIO);
    s.scrivi(SID.VOLUME, volume);
    imposta(s, 0, { hertz: 1000, controllo: controllo | GATE });
    return campiona(s, 0.6);
  };
  const x = suona(15);
  vicino(x.length, 0.6 * AUDIO, 2, 'campioni');
  const fondamentale = ampiezza(x, 1000);
  vicino(fondamentale, 0.189, 0.002, 'ampiezza');
  vicino(decibel(ampiezza(x, 3000), fondamentale), -19.1, 0.2, 'terza armonica del triangolo');
  for (const hertz of [440, 1500, 7777, 17_368]) assert.ok(decibel(ampiezza(x, hertz), fondamentale) < -80, `rumore a ${hertz} Hz`);
  vicino(ampiezza(suona(5), 1000) / fondamentale, 1 / 3, 0.001, 'volume 5 su 15');
  assert.ok(suona(0).every((v) => v === 0));
  const quadra = suona(15, QUADRA);
  assert.ok(decibel(ampiezza(quadra, 2000), ampiezza(quadra, 1000)) < -60, 'la quadra al 50% non ha armoniche pari');
});

test('filtro: frequenza di taglio, uscite, risonanza e voce 3 esclusa', () => {
  const HERTZ = 2000;
  const livello = (codice: number, uscite: number, risonanza = 0, voce = 0) => {
    const s = nuovo();
    s.campionaA(AUDIO);
    s.scrivi(SID.TAGLIO, codice & 7);
    s.scrivi(SID.TAGLIO_ALTO, codice >> 3);
    s.scrivi(SID.RISONANZA, (risonanza << 4) | (uscite & 0x70 ? 1 << voce : 0));
    s.scrivi(SID.VOLUME, uscite | 15);
    imposta(s, voce, { hertz: HERTZ, controllo: TRIANGOLO | GATE });
    return ampiezza(campiona(s, 0.5), HERTZ);
  };
  const s = nuovo();
  assert.equal(s.hertzTaglio, 30);
  s.scrivi(SID.TAGLIO, 0xff);
  s.scrivi(SID.TAGLIO_ALTO, 0xff);
  assert.equal(s.hertzTaglio, 12_000);

  const diretto = livello(0, 0);
  const codice = Math.round(((HERTZ - 30) / 11_970) * 2047);
  const [BASSO, BANDA, ALTO] = [0x10, 0x20, 0x40];
  for (const [nome, uscite] of [['basso', BASSO], ['banda', BANDA], ['alto', ALTO]] as const) {
    vicino(decibel(livello(codice, uscite), diretto), -3, 0.3, `passa ${nome} al taglio`);
  }
  vicino(decibel(livello(2047, BASSO), diretto), 0, 0.2, 'passa basso tutto aperto');
  vicino(decibel(livello(codice >> 2, BASSO), diretto), -24, 1.5, 'due ottave sopra il taglio');
  vicino(decibel(livello(2047, ALTO), diretto), -31, 1.5, 'passa alto sotto il taglio');
  assert.ok(decibel(livello(codice, BASSO | ALTO), diretto) < -30, 'basso e alto insieme: a quella frequenza si annullano');
  vicino(decibel(livello(codice, BASSO, 15), diretto), 8.3, 0.4, 'risonanza massima');
  assert.equal(livello(0, 0x80, 0, 2), 0);
  assert.ok(livello(0, 0x80, 0, 1) > 0.1);
});

test('audio: silenzio vero dopo una nota, e ripresa', () => {
  const s = nuovo();
  s.campionaA(AUDIO);
  s.scrivi(SID.VOLUME, 15);
  imposta(s, 0, { hertz: 500, controllo: SEGA | GATE });
  assert.ok(campiona(s, 0.1).some((v) => Math.abs(v) > 0.1));
  s.scrivi(SID.CONTROLLO, SEGA);
  const coda = campiona(s, 2);
  assert.ok(coda.slice(-AUDIO / 2).every((v) => v === 0));
  vicino(coda.length, 2 * AUDIO, 2, 'campioni anche nel silenzio');
  s.scrivi(SID.CONTROLLO, SEGA | GATE);
  assert.ok(campiona(s, 0.1).some((v) => Math.abs(v) > 0.1));
  s.campionaA(0);
  s.avanza(100_000);
  assert.equal(s.pronti, 0);
});

test('registri a più byte: ogni parte cambia solo i suoi bit', () => {
  const s = nuovo();
  const [, voce] = s.voci;
  const scrivi = (r: number, v: number) => s.scrivi(SID.VOCE + r, v);
  scrivi(SID.FREQ, 0x34);
  scrivi(SID.FREQ_ALTA, 0x12);
  assert.equal(voce.frequenza, 0x1234);
  scrivi(SID.FREQ, 0xcd);
  scrivi(SID.FREQ_ALTA, 0xab);
  assert.equal(voce.frequenza, 0xabcd);
  scrivi(SID.IMPULSO_ALTO, 0xf5);
  scrivi(SID.IMPULSO, 0x67);
  assert.equal(voce.impulso, 0x567);
  scrivi(SID.IMPULSO, 0x01);
  scrivi(SID.IMPULSO_ALTO, 0x02);
  assert.equal(voce.impulso, 0x201);
  assert.deepEqual([s.voci[0].frequenza, s.voci[2].frequenza], [0, 0]);
  // Il taglio ha 11 bit, i tre più bassi nel primo registro.
  const codice = () => Math.round(((s.hertzTaglio - 30) / 11_970) * 2047);
  s.scrivi(SID.TAGLIO, 0xfd);
  assert.equal(codice(), 5);
  s.scrivi(SID.TAGLIO_ALTO, 0x81);
  assert.equal(codice(), 0x81 * 8 + 5);
  s.scrivi(SID.TAGLIO, 0x02);
  assert.equal(codice(), 0x81 * 8 + 2);
  s.scrivi(SID.TAGLIO_ALTO, 0);
  assert.equal(codice(), 2);
});

test('TEST ferma la voce a fase zero, senza far scattare il SYNC di un\'altra', () => {
  const s = nuovo();
  const [a, b] = s.voci;
  s.scrivi(SID.FREQ_ALTA, 0x80);
  s.scrivi(SID.VOCE + SID.FREQ, 1);
  s.scrivi(SID.VOCE + SID.CONTROLLO, SEGA | SYNC);
  s.avanza(100);
  s.scrivi(SID.CONTROLLO, SEGA | TEST);
  b.fase = 0x1000;
  s.avanza(1000);
  assert.deepEqual([a.fase, b.fase], [0, 0x1000 + 1000]);
  s.scrivi(SID.CONTROLLO, SEGA);
  s.avanza(1);
  assert.equal(a.fase, 0x8000);
});

test('rumore insieme a un\'altra forma d\'onda: restano i bit a 1 in tutte e due', () => {
  const s = nuovo();
  const [voce] = s.voci;
  const uscita = (controllo: number) => { s.scrivi(SID.CONTROLLO, controllo); return voce.uscita(); };
  voce.fase = 0xabcdef;
  const [rumore, sega] = [uscita(RUMORE), uscita(SEGA)];
  assert.equal(uscita(RUMORE | SEGA), rumore & sega);
  assert.ok((rumore & sega) !== rumore && (rumore & sega) !== sega);
});

test('la voce 3 si toglie dall\'uscita diretta, non dal filtro', () => {
  const picco = (instrada: number, volume: number, voce: number) => {
    const s = nuovo();
    s.campionaA(AUDIO);
    s.scrivi(SID.TAGLIO_ALTO, 0xff);
    s.scrivi(SID.RISONANZA, instrada);
    s.scrivi(SID.VOLUME, volume);
    imposta(s, voce, { hertz: 500, controllo: TRIANGOLO | GATE });
    return campiona(s, 0.1).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  };
  const [ESCLUSA, BASSO] = [0x80, 0x10];
  assert.ok(picco(0, 15, 2) > 0.2);
  assert.equal(picco(0, 15 | ESCLUSA, 2), 0);
  assert.ok(picco(4, 15 | ESCLUSA | BASSO, 2) > 0.2, 'passando dal filtro si sente');
  assert.equal(picco(4, 15, 2), 0, 'nel filtro senza uscite scelte non si sente');
  assert.ok(picco(3, 15, 2) > 0.2, 'il bit 2 riguarda solo la voce 3');
  assert.equal(picco(2, 15, 1), 0);
});

test('l\'uscita resta tra -1 e 1 e non ha componente continua', () => {
  const s = nuovo();
  s.campionaA(AUDIO);
  s.scrivi(SID.TAGLIO_ALTO, 0x20);
  s.scrivi(SID.RISONANZA, 0xf7);
  s.scrivi(SID.VOLUME, 0x7f);
  for (const voce of [0, 1, 2]) imposta(s, voce, { hertz: 1500 + voce, controllo: QUADRA | GATE });
  const forte = campiona(s, 1);
  const estremi = [Math.min(...forte.slice(1000)), Math.max(...forte.slice(1000))];
  assert.deepEqual(estremi, [-1, 1], 'con la risonanza al massimo il segnale si taglia');

  // Un impulso stretto sta quasi sempre dallo stesso lato: senza il condensatore avrebbe una media alta.
  const impulso = nuovo();
  impulso.campionaA(AUDIO);
  impulso.scrivi(SID.VOLUME, 15);
  imposta(impulso, 0, { hertz: 480, controllo: QUADRA | GATE, impulso: 0x199 });
  const x = campiona(impulso, 1).slice(-AUDIO / 2);
  assert.ok(Math.max(...x.map(Math.abs)) > 0.2);
  vicino(x.reduce((somma, v) => somma + v, 0) / x.length, 0, 0.002, 'media');
});

test('il filtro di ricampionamento passa le frequenze udibili e ferma le altre', () => {
  const ingresso = CLOCK / 4;
  const fir = creaFir(ingresso);
  assert.equal(fir.length, PRESE * FASI);
  for (const fase of [0, 17, FASI - 1]) {
    const riga = fir.subarray(fase * PRESE, (fase + 1) * PRESE);
    const guadagno = (hertz: number) => {
      let re = 0;
      let im = 0;
      riga.forEach((x, k) => {
        re += x * Math.cos((2 * Math.PI * hertz * k) / ingresso);
        im += x * Math.sin((2 * Math.PI * hertz * k) / ingresso);
      });
      return 20 * Math.log10(Math.hypot(re, im));
    };
    vicino(guadagno(0), 0, 0.001, 'continua');
    for (const hertz of [1000, 8000, 13_000]) vicino(guadagno(hertz), 0, 0.1, `${hertz} Hz`);
    for (const hertz of [25_000, 40_000, 90_000]) assert.ok(guadagno(hertz) < -55, `${hertz} Hz: ${guadagno(hertz)}`);
  }
  // L'ultima fase è la prima spostata di un campione intero.
  for (let k = 1; k < PRESE; k++) vicino(fir[(FASI - 1) * PRESE + k], fir[k - 1], 1e-6, `coefficiente ${k}`);
});

test('i due SID sul bus: $D400 a sinistra, $D420 a destra, muti all\'accensione', () => {
  const m = new C24({ rom: ROM });
  for (const s of m.sid) s.scrivi(SID.VOLUME, 15);
  for (let i = 0; i < 12; i++) m.eseguiQuadro();
  const suoni = () => {
    m.eseguiQuadro(); // la coda del suono di prima
    for (const s of m.sid) s.pronti = 0;
    for (let i = 0; i < 6; i++) m.eseguiQuadro();
    return m.sid.map((s) => s.campioni.subarray(0, s.pronti).some((v) => Math.abs(v) > 0.05));
  };
  for (const s of m.sid) {
    s.campionaA(AUDIO);
    imposta(s, 0, { hertz: 440, controllo: SEGA | GATE });
  }
  assert.deepEqual(suoni(), [false, false], 'il Kernal ha azzerato il volume');
  m.scrivi(0xd418, 15);
  assert.deepEqual(suoni(), [true, false]);
  m.scrivi(0xd418, 0);
  m.scrivi(0xd438, 15);
  assert.deepEqual(suoni(), [false, true]);
  vicino(m.sid[0].pronti, (6 * AUDIO) / 60.05, 2, 'campioni in 6 quadri');
  assert.equal(m.leggi(0xd43b), 0);
  m.scrivi(0xd432, RUMORE);
  assert.equal(m.leggi(0xd43b), 0xfe, 'OSC3 del secondo');
  assert.equal(m.leggi(0xd41b), 0);
});

test('dal BASIC: una nota con POKE, l\'inviluppo con PEEK e RUN/STOP con RESTORE', () => {
  for (const standard of ['NTSC', 'PAL'] as const) {
    const t = new Terminale({ standard });
    t.batti('S=54272:POKE S+24,15:POKE S+19,0:POKE S+20,240:POKE S+14,154:POKE S+15,28:POKE S+18,33');
    assert.match(t.batti('PRINT PEEK(S+28)'), / 255 /);
    const [sid] = t.m.sid;
    const clock = standard === 'NTSC' ? 28_636_364 / 28 : 28_375_160 / 29;
    sid.campionaA(AUDIO);
    let x: number[] = [];
    for (let i = 0; i < 40; i++) { t.m.eseguiQuadro(); x = [...x, ...sid.campioni.subarray(0, sid.pronti)]; sid.pronti = 0; }
    const hertz = (7322 * clock) / 2 ** 24; // circa un LA
    const suono = Float32Array.from(x);
    assert.ok(ampiezza(suono, hertz) > 0.1);
    assert.ok(ampiezza(suono, hertz * 1.03) < ampiezza(suono, hertz) / 20);

    t.m.tastiera.premi('stop', [posizione('STOP')]);
    for (let i = 0; i < 3; i++) t.m.eseguiQuadro();
    t.m.restore();
    for (let i = 0; i < 5; i++) t.m.eseguiQuadro();
    sid.pronti = 0;
    t.m.eseguiQuadro();
    assert.ok(sid.pronti > 700 && sid.campioni.subarray(0, sid.pronti).every((v) => Math.abs(v) < 0.01), 'silenzio');
  }
});
