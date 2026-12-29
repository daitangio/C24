import test from 'node:test';
import assert from 'node:assert/strict';
import type { Sid } from '../src/chip/sid.ts';
import { creaSuono } from '../src/pagina/suono.ts';

const FREQUENZA = 48_000;

interface Pezzo { inizio: number; canali: Float32Array[] }

// Al posto del browser: una scheda audio che annota i pezzi ricevuti, e i gesti sulla pagina.
class Contesto {
  static ultimo: Contesto | null = null;
  readonly sampleRate = FREQUENZA;
  readonly destination = {};
  currentTime = 0;
  state = 'suspended';
  readonly pezzi: Pezzo[] = [];
  constructor() { Contesto.ultimo = this; }
  resume(): Promise<void> { this.state = 'running'; return Promise.resolve(); }
  createBuffer(canali: number, lunghezza: number): object {
    const dati = Array.from({ length: canali }, () => new Float32Array(lunghezza));
    return { dati, copyToChannel: (x: Float32Array, n: number) => dati[n].set(x) };
  }
  createBufferSource(): object {
    const sorgente = {
      buffer: { dati: [] as Float32Array[] },
      connect: () => {},
      start: (quando: number) => { this.pezzi.push({ inizio: Math.round(quando * FREQUENZA), canali: sorgente.buffer.dati }); },
    };
    return sorgente;
  }
}

// Un SID finto, che ricorda la frequenza chiesta e dà i campioni che vogliamo.
class SidFinto {
  frequenza = -1;
  pronti = 0;
  readonly campioni = new Float32Array(20_000);
  campionaA(frequenza: number): void { this.frequenza = frequenza; }
  produci(quanti: number, valore: number): void { this.campioni.fill(valore, 0, quanti); this.pronti = quanti; }
}

function prepara({ gesto = true } = {}) {
  const ascoltatori: Record<string, () => void> = {};
  Contesto.ultimo = null;
  Object.assign(globalThis, {
    AudioContext: Contesto,
    addEventListener: (nome: string, funzione: () => void) => { ascoltatori[nome] = funzione; },
  });
  const suono = creaSuono();
  const [sinistro, destro] = [new SidFinto(), new SidFinto()];
  const sid = [sinistro, destro] as unknown as readonly [Sid, Sid];
  // Un aggiornamento della pagina, con questi campioni pronti nei due SID.
  const aggiorna = (quanti = 800, serve = true) => {
    suono.prepara(sid, serve);
    sinistro.produci(quanti, 0.5);
    destro.produci(quanti, -0.25);
    suono.invia(sid);
  };
  if (gesto) ascoltatori.pointerup();
  return { suono, sinistro, destro, ascoltatori, aggiorna, scheda: Contesto.ultimo as Contesto | null };
}

test('il suono parte dal primo gesto sulla pagina', () => {
  const { sinistro, destro, aggiorna, ascoltatori } = prepara({ gesto: false });
  aggiorna();
  assert.equal(Contesto.ultimo, null, 'prima del gesto non si crea nulla');
  assert.deepEqual([sinistro.frequenza, destro.frequenza], [0, 0]);
  ascoltatori.keydown();
  const scheda = Contesto.ultimo as Contesto | null;
  assert.equal(scheda?.state, 'running');
  aggiorna();
  assert.ok(sinistro.frequenza > 47_000 && destro.frequenza === sinistro.frequenza);
  assert.equal(scheda?.pezzi.length, 1);
  // Se il telefono sospende l'audio, il gesto seguente lo riprende senza creare un'altra scheda.
  scheda!.state = 'suspended';
  aggiorna();
  assert.equal(sinistro.frequenza, 0);
  ascoltatori.touchend();
  assert.deepEqual([scheda?.state, Contesto.ultimo === scheda], ['running', true]);
});

test('i pezzi sono contigui e il primo parte 80 millesimi dopo', () => {
  const { aggiorna, scheda } = prepara();
  scheda!.currentTime = 1;
  for (const n of [800, 801, 799, 1600]) {
    aggiorna(n);
    scheda!.currentTime += n / FREQUENZA;
  }
  assert.deepEqual(scheda!.pezzi.map((p) => p.inizio), [51_840, 52_640, 53_441, 54_240]);
  assert.deepEqual(scheda!.pezzi.map((p) => p.canali[0].length), [800, 801, 799, 1600]);
  aggiorna(0);
  assert.equal(scheda!.pezzi.length, 4, 'senza campioni non si manda nulla');
});

test('dopo un ritardo della pagina la coda riparte, e se è troppo lunga si salta', () => {
  const { aggiorna, scheda } = prepara();
  aggiorna();
  scheda!.currentTime = 2; // la coda è finita da un pezzo
  aggiorna();
  assert.equal(scheda!.pezzi[1].inizio, 2 * FREQUENZA + 0.08 * FREQUENZA);
  // Il computer produce più in fretta della scheda: la coda non supera 0,25 secondi più un pezzo.
  for (let i = 0; i < 50; i++) aggiorna(1000);
  const ultimo = scheda!.pezzi.at(-1)!;
  const coda = ultimo.inizio + 1000 - 2 * FREQUENZA;
  assert.ok(coda > 0.25 * FREQUENZA && coda <= 0.25 * FREQUENZA + 1000, `${coda} campioni`);
  scheda!.currentTime = 2.2;
  aggiorna(1000);
  assert.equal(scheda!.pezzi.at(-1)!.inizio - ultimo.inizio, 1000, 'poi si riprende da dove si era');
});

test('la frequenza dei SID segue la coda, entro 7 centesimi di semitono', () => {
  const { sinistro, aggiorna, scheda } = prepara();
  aggiorna(FREQUENZA * 0.08); // coda: 0,16 secondi, il doppio del voluto
  aggiorna(1);
  assert.ok(sinistro.frequenza < FREQUENZA && sinistro.frequenza >= FREQUENZA * 0.996);
  scheda!.currentTime = 0.08 + 1 / FREQUENZA; // coda giusta
  aggiorna(1);
  assert.ok(Math.abs(sinistro.frequenza / FREQUENZA - 1) < 1e-5);
  scheda!.currentTime = 0.15;
  aggiorna(1);
  assert.equal(sinistro.frequenza, FREQUENZA * 1.004);
  assert.ok(1200 * Math.log2(1.004) < 7);
});

test('Mono mette la media dei due SID in tutti e due i canali', () => {
  const { suono, aggiorna, scheda } = prepara();
  aggiorna(3);
  assert.deepEqual(scheda!.pezzi[0].canali.map((c) => [...c]), [[0.5, 0.5, 0.5], [-0.25, -0.25, -0.25]]);
  suono.mono = true;
  aggiorna(3);
  assert.deepEqual(scheda!.pezzi[1].canali.map((c) => [...c]), [[0.125, 0.125, 0.125], [0.125, 0.125, 0.125]]);
});

test('con il suono spento, o quando il computer corre, i SID non danno campioni', () => {
  const { suono, sinistro, destro, aggiorna } = prepara();
  aggiorna(800, false);
  assert.deepEqual([sinistro.frequenza, destro.frequenza], [0, 0]);
  aggiorna();
  assert.ok(sinistro.frequenza > 0);
  suono.acceso = false;
  sinistro.pronti = 5;
  suono.prepara([sinistro, destro] as unknown as readonly [Sid, Sid], true);
  assert.deepEqual([sinistro.frequenza, sinistro.pronti], [0, 0], 'e quelli vecchi si buttano');
});
