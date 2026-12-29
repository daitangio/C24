// Le scene di prova. Ogni scena prepara la memoria, poi a ogni quadro sposta gli
// sprite nella tabella in RAM, come farebbe un programma nel VBlank.

import { REG } from '../chip/ppu.ts';
import { colore, scriviColori } from '../chip/grafica.ts';
import type { Macchina } from './macchina.ts';
import { mongolfiera, uccello, gemma, perla } from './disegni.ts';

// "avvia" prepara la memoria e le immagini e restituisce le funzioni da chiamare a
// ogni quadro e, se serve, prima di ogni linea.
export interface Animazione {
  passo(t: number): void;
  linea?(y: number): void;
}

export interface Scena {
  id: string;
  nome: string;
  testo: string;
  avvia(m: Macchina): Animazione;
}

const DAVANTI = 32;
const PRIMO_COLORE_SPRITE = 64;
const palette = (m: Macchina, numero: number, colori: string[]) => scriviColori(m.ppu, numero * 8, colori.map(colore));
const paletteSprite = (m: Macchina, numero: number, colori: string[]) => scriviColori(m.ppu, PRIMO_COLORE_SPRITE + numero * 8, colori.map(colore));
const giro = (v: number, n: number) => ((v % n) + n) % n;

// Colori: sfondo trasparente, 3 toni, 2 toni alternati, cesta o faccia, riflesso.
const TINTE = [
  ['#000000', '#8e1b2e', '#d83a3a', '#f4735a', '#c98a2b', '#ffd670', '#7a4a26', '#fff3d6'],
  ['#000000', '#134a63', '#1f82a0', '#54bcc9', '#c9d8cf', '#f6f7ea', '#7a4a26', '#ffffff'],
  ['#000000', '#8a4a12', '#e08a1e', '#f8bd4a', '#8d2f4a', '#d85a72', '#6a3f22', '#fff6d0'],
  ['#000000', '#1d5a3e', '#3a9a5e', '#7dcc80', '#cfae3a', '#fbe88a', '#7a4a26', '#f7ffe6'],
  ['#000000', '#4a2a63', '#8450a0', '#b98ad0', '#b8c4d8', '#eef2fa', '#6a3f22', '#ffffff'],
  ['#000000', '#7a2a5a', '#c44f86', '#ee90b0', '#2c5a94', '#6aa0d8', '#7a4a26', '#fff0f4'],
  ['#000000', '#5a5148', '#a89a86', '#d8cbb4', '#8e1b2e', '#d83a3a', '#6a3f22', '#ffffff'],
];

function tinte(m: Macchina): void {
  TINTE.forEach((t, i) => paletteSprite(m, i, t));
  paletteSprite(m, 7, ['#000000', '#2a2440', '#54607a', '#8a90a8', '#c8ccd8', '#e8eaf0', '#ffffff', '#ffffff']);
}

// Gemme: sei toni dello stesso colore, dal più scuro, e il bordo bianco.
const GEMME = [
  ['#000000', '#5e0f22', '#8e1b2e', '#c2303a', '#e2604f', '#f6937a', '#ffc9b0', '#ffffff'],
  ['#000000', '#0c3448', '#145a78', '#1f82a0', '#46a8bc', '#86d0d8', '#c8f0f0', '#ffffff'],
  ['#000000', '#6a3408', '#a05a10', '#d8861c', '#f0ac38', '#fbcc66', '#fdeaa8', '#ffffff'],
  ['#000000', '#10402c', '#1d6a44', '#35965c', '#62ba78', '#98d89c', '#d0f4c8', '#ffffff'],
  ['#000000', '#36194e', '#5a3280', '#8450a0', '#a878c4', '#cda6e0', '#ecd6f6', '#ffffff'],
  ['#000000', '#5a1840', '#8c2c62', '#c04a84', '#dc7ca4', '#f0a8c0', '#fbd8e2', '#ffffff'],
  ['#000000', '#2c3444', '#4c586c', '#748298', '#9cacbe', '#c4d0dc', '#e8eef4', '#ffffff'],
];
const tinteGemme = (m: Macchina) => GEMME.forEach((t, i) => paletteSprite(m, i, t));

// Il cielo: una sfumatura lunga quanto lo schermo. Il colore 0 cambia a ogni linea.
const CIELO = ['#24386e', '#3f5c98', '#7c86b4', '#c99aa8', '#f3b08c', '#fbd3a0'];
export const SFUMATURA = Array.from({ length: 200 }, (_, y) => {
  const t = Math.min(0.9999, y / 150) * (CIELO.length - 1);
  const i = Math.floor(t);
  const canale = (c: string, k: number) => parseInt(c.slice(1 + k * 2, 3 + k * 2), 16);
  const misto = [0, 1, 2].map((k) => Math.round(canale(CIELO[i], k) + (canale(CIELO[i + 1], k) - canale(CIELO[i], k)) * (t - i)));
  return colore('#' + misto.map((v) => v.toString(16).padStart(2, '0')).join(''));
});

// Somma di seni: periodi in 320 pixel, ampiezza e fase di ognuno.
const onda = (x: number, ...onde: [number, number, number][]) => onde.reduce((s, [periodi, ampiezza, fase]) => s + ampiezza * Math.sin((x / 320) * Math.PI * periodi + fase), 0);
const colline = [
  { colore: 1, cima: (x: number) => 140 + onda(x, [3, 7, 0.4], [7, 3, 1.2]) },
  { colore: 2, cima: (x: number) => 154 + onda(x, [2, 8, 2.1], [5, 3, 0.3]) },
  { colore: 3, cima: (x: number) => 172 + onda(x, [1, 9, 0.2], [4, 3, 2.4]) },
];

function paesaggio(x: number, y: number): number {
  let c = 0;
  for (const collina of colline) {
    const cima = collina.cima(x);
    if (y < cima) continue;
    c = collina.colore;
    if (y < cima + 1.5 && c > 1) c = c === 3 ? 4 : 5;
  }
  // Alberi a cono sulla collina vicina, uno ogni 40 pixel.
  const passo = Math.floor(x / 40);
  const ax = passo * 40 + 12 + (passo * 17) % 16;
  const base = colline[2].cima(ax) + 5;
  const alto = 13 + (passo * 7) % 5;
  const h = base - y;
  if (h >= 0 && h < alto && Math.abs(x - ax) < (1 - h / alto) * 7) return x < ax ? 6 : 7;
  return c;
}

const mongolfiere: Scena = {
  id: 'mongolfiere',
  nome: 'Mongolfiere',
  testo: '60 mongolfiere e 68 uccelli. Le colline sono caratteri con il bit di priorità: coprono gli sprite, il cielo no. La sfumatura cambia un colore a ogni linea.',
  avvia(m) {
    tinte(m);
    palette(m, 0, ['#24386e', '#fff3d6']);
    palette(m, 1, ['#24386e', '#8d7fa6', '#5c7f86', '#2f6350', '#5f9468', '#83a29a', '#1f4a3e', '#173830']);
    palette(m, 2, ['#1a2430', '#f4f1e4', '#d83a3a']);

    // Le righe da 16 a 23 si ripetono specchiate: bastano 40 colonne di tessere.
    const tessere = new Map<string, number>();
    const liberi = [...Array(96).keys()].map((i) => 160 + i).concat([...Array(32).keys()], [...Array(26).keys()].map((i) => 134 + i));
    for (let riga = 16; riga < 24; riga++) {
      for (let colonna = 0; colonna < 40; colonna++) {
        const pixel = Array.from({ length: 64 }, (_, i) => paesaggio(colonna * 8 + (i & 7), riga * 8 + (i >> 3)));
        const chiave = pixel.join('');
        let tessera = tessere.get(chiave);
        if (tessera === undefined) {
          const libero = liberi.shift();
          if (libero === undefined) throw new Error('Il paesaggio usa troppi caratteri');
          tessera = m.carattere(libero, (x, y) => pixel[y * 8 + x]);
          tessere.set(chiave, tessera);
        }
        m.cella(colonna, riga, tessera, 1 | DAVANTI);
        m.cella(79 - colonna, riga, tessera, 1 | DAVANTI | 8);
      }
    }
    m.riempi(0, 24, 80, 1, ' ', 2 | DAVANTI);
    m.scrivi(1, 24, 'C24   PPU ridotta   80×25 caratteri, 128 sprite, 128 colori'.replace('×', 'x'), 2 | DAVANTI);

    const immagine = m.immagine(32, mongolfiera);
    const piccoli = [m.immagine(8, uccello(0)), m.immagine(8, uccello(1))];
    return {
      passo(t) {
        for (let i = 0; i < 60; i++) {
          const velocita = 0.9 - i * 0.012;
          m.metti(i, {
            x: Math.floor(giro(i * 173 + t * velocita, 720)) - 40,
            y: Math.round(4 + (i * 61) % 118 + 5 * Math.sin(t / 50 + i)) & 255,
            grande: true, palette: i % 7, immagine,
          });
        }
        for (let i = 60; i < 128; i++) {
          const stormo = Math.floor((i - 60) / 17);
          const n = (i - 60) % 17;
          m.metti(i, {
            x: Math.floor(giro(700 - t * (0.5 + stormo * 0.12) + stormo * 190 + Math.abs(n - 8) * 11, 760)) - 60,
            y: 14 + stormo * 27 + n * 3,
            palette: 7, immagine: piccoli[((t >> 3) + n) & 1],
          });
        }
      },
      linea(y) {
        if (y >= 200) return;
        scriviColori(m.ppu, 0, [SFUMATURA[y]]);
        scriviColori(m.ppu, 8, [SFUMATURA[y]]);
      },
    };
  },
};

function fondo(m: Macchina, titolo: string): void {
  palette(m, 0, ['#17202b', '#aeb9c4', '#5d6b7a']);
  palette(m, 2, ['#17202b', '#f4f1e4']);
  m.scrivi(1, 24, titolo, 2);
}

const piena: Scena = {
  id: 'piena',
  nome: 'Linea piena',
  testo: 'Quattro fasce da 30 sprite 32×32 e 2 da 8×8, il massimo previsto. Dove ci sono tutti e 32 il chip usa 182 accessi su 182, senza perdere uno sprite.',
  avvia(m) {
    tinteGemme(m);
    fondo(m, '4 fasce x 32 sprite = 128 sprite');
    const immagine = m.immagine(32, gemma);
    const piccolo = m.immagine(8, perla);
    return {
      passo(t) {
        for (let fascia = 0; fascia < 4; fascia++) {
          const y = 6 + fascia * 47;
          const verso = fascia % 2 ? -1 : 1;
          for (let n = 0; n < 30; n++) {
            const fase = t / 40 * verso + n * 0.21 + fascia;
            m.metti(fascia * 32 + n, {
              x: Math.round(24 + n * 19.3 + 16 * Math.sin(fase)),
              y, grande: true, palette: (n + fascia) % 7, immagine,
            });
          }
          for (let n = 0; n < 2; n++) {
            m.metti(fascia * 32 + 30 + n, {
              x: n ? 624 : 8, y: y + 12, palette: 1, immagine: piccolo,
            });
          }
        }
      },
    };
  },
};

const troppi: Scena = {
  id: 'troppi',
  nome: 'Troppi sprite',
  testo: '128 sprite 32×32 che si ammassano. Oltre i 30 per linea il chip salta quelli con il numero più alto e alza il flag: le gemme mancanti o tagliate sono il limite, non un errore.',
  avvia(m) {
    tinteGemme(m);
    fondo(m, '128 sprite da 32x32');
    const immagine = m.immagine(32, gemma);
    return {
      passo(t) {
        const ampiezza = 46 + 40 * Math.sin(t / 110);
        for (let i = 0; i < 128; i++) {
          m.metti(i, {
            x: Math.round(giro(i * 41 + t * 1.2, 700)) - 40,
            y: Math.round(80 + ampiezza * Math.sin(i * 0.61 + t / 38)) & 255,
            grande: true, palette: i % 7, immagine,
          });
        }
      },
    };
  },
};

const caratteri: Scena = {
  id: 'caratteri',
  nome: 'Caratteri',
  testo: 'Il font nuovo, 1 bit per pixel in ROM, espanso in RAM a 3 bit. Ogni cella sceglie una delle 8 palette e i flip.',
  avvia(m) {
    tinte(m);
    const coppie = [['#17202b', '#f4f1e4'], ['#d83a3a', '#fff3d6'], ['#e08a1e', '#2a1a08'], ['#f0cf4a', '#2a2408'], ['#3a9a5e', '#f7ffe6'], ['#1f82a0', '#f2fbff'], ['#8450a0', '#fbf2ff'], ['#d8cbb4', '#2a241c']];
    coppie.forEach((c, i) => palette(m, i, c));
    m.scrivi(3, 1, 'ASCII da 32 a 126 e accentate');
    for (let c = 32; c < 134; c++) {
      if (c === 127) continue;
      const i = c - 32;
      m.cella(3 + (i % 16) * 2, 3 + (i >> 4) * 2, c, 0);
    }
    m.scrivi(42, 1, '8 palette per il testo');
    for (let p = 0; p < 8; p++) m.scrivi(42, 3 + p, `  Palette ${p}: sfondo e testo      `, p);
    m.scrivi(42, 12, 'Flip di ogni cella');
    ['normale', 'orizzontale', 'verticale', 'entrambi'].forEach((nome, f) => {
      [...'C24 PRF'].forEach((l, i) => m.cella(42 + i, 14 + f, l.charCodeAt(0), 5 | (f << 3)));
      m.scrivi(51, 14 + f, nome);
    });
    m.scrivi(3, 19, 'Le accentate: perché, già, lì, però, più.   10 PRINT "CIAO"', 0);
    m.scrivi(3, 21, 'PPU ridotta: 640x200 pixel, celle da 16 bit, 256 caratteri per volta', 0);
    const immagine = m.immagine(32, mongolfiera);
    return {
      passo(t) {
        for (let i = 0; i < 4; i++) {
          m.metti(i, { x: Math.floor(giro(i * 170 + t * 0.7, 700)) - 40, y: 164 + Math.round(3 * Math.sin(t / 30 + i)), grande: true, palette: i, immagine });
        }
      },
    };
  },
};

export const SCENE: Scena[] = [mongolfiere, piena, troppi, caratteri];

export function scenaDi(id: string): Scena {
  const scena = SCENE.find((s) => s.id === id);
  if (!scena) throw new Error(`Scena sconosciuta: ${id}`);
  return scena;
}

// Prepara un quadro: tabella sprite aggiornata, poi tutte le linee.
export function eseguiScena(m: Macchina, animazione: Animazione, t: number): void {
  animazione.passo(t);
  m.ppu.leggi(REG.STATO);
  m.ppu.eseguiQuadro(animazione.linea?.bind(animazione));
}
