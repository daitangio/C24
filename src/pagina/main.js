// La pagina: disegna lo schermo e la barra degli accessi, e fa scorrere i quadri
// alla frequenza giusta (60,05 Hz NTSC, 49,97 Hz PAL).

import { LARGHEZZA, ALTEZZA, ACCESSI_PER_LINEA, CICLI_PER_LINEA } from '../chip/parametri.js';
import { Macchina } from '../demo/macchina.js';
import { SCENE, eseguiScena } from '../demo/scene.js';
import { C24 } from '../macchina/c24.js';
import { ROM } from '../rom/rom.js';

const id = (nome) => document.getElementById(nome);
const CLOCK_PIXEL = { NTSC: 14_318_182, PAL: 14_187_580 };

const PROGRAMMA = {
  id: 'programma',
  nome: 'Programma in ROM',
  testo: 'La CPU 65C816 emulata esegue un programma in linguaggio macchina. A ogni linea un interrupt cambia il colore del cielo; a ogni quadro il programma sposta 128 sprite.',
};

// Le scene in JavaScript usano solo il chip video; il programma in ROM usa tutta
// la macchina. In entrambi i casi la pagina guarda "ppu".
const macchina = new Macchina();
let computer = null;
let ppu, quadro;
let scena = PROGRAMMA;
let tempo = 0;
let lavoro = 0;
let standard = 'NTSC';
let spriteAccesi = true;
let fermo = matchMedia('(prefers-reduced-motion: reduce)').matches;

const schermo = id('schermo').getContext('2d');

// Barra degli accessi: un pixel per accesso e uno per linea. Accanto allo schermo
// è verticale, sotto lo schermo (telefono) è girata.
const COLORI = [['refresh', 0xff94a2a8], ['mappa', 0xffc8863f], ['caratteri', 0xff1fa5e2], ['sprite', 0xff2f38d2]];
const PIENO = 0xff4f58ff;
const VUOTO = 0xff2a2624;
const stretto = matchMedia('(max-width: 700px)');
let metro, barra;
function preparaMetro() {
  const tela = id('metro');
  [tela.width, tela.height] = stretto.matches ? [ALTEZZA, ACCESSI_PER_LINEA] : [ACCESSI_PER_LINEA, ALTEZZA];
  metro = tela.getContext('2d');
  barra = metro.createImageData(tela.width, tela.height);
}
stretto.addEventListener('change', () => { preparaMetro(); mostra(); });

function disegnaMetro() {
  const punti = new Uint32Array(barra.data.buffer);
  const girata = stretto.matches;
  for (let y = 0; y < ALTEZZA; y++) {
    let a = 0;
    const totale = COLORI.reduce((s, [uso]) => s + ppu.uso[uso][y], 0);
    const metti = (colore, fino) => {
      for (; a < fino; a++) punti[girata ? (ACCESSI_PER_LINEA - 1 - a) * ALTEZZA + y : y * ACCESSI_PER_LINEA + a] = colore;
    };
    for (const [uso, colore] of COLORI) metti(uso === 'sprite' && totale === ACCESSI_PER_LINEA ? PIENO : colore, a + ppu.uso[uso][y]);
    metti(VUOTO, ACCESSI_PER_LINEA);
  }
  metro.putImageData(barra, 0, 0);
}

function mostra() {
  schermo.putImageData(quadro, 0, 0);
  disegnaMetro();
}

function mostraNumeri() {
  let carico = 0;
  for (let y = 0; y < ALTEZZA; y++) carico = Math.max(carico, COLORI.reduce((s, [uso]) => s + ppu.uso[uso][y], 0));
  id('carico').textContent = carico;
  id('contati').textContent = Math.max(...ppu.spriteLinea);
  id('saltati').textContent = Math.max(...ppu.saltatiLinea);
  id('cpu').textContent = computer ? `${Math.round(lavoro * 100)}%` : 'no';
  id('cpu-nota').textContent = computer ? 'del tempo' : 'scena in JavaScript';
}

function avanza() {
  const controllo = ppu.reg[0];
  if (controllo & 1) ppu.scrivi(0, spriteAccesi ? controllo | 2 : controllo & ~2);
  if (computer) lavoro = computer.eseguiQuadro();
  else eseguiScena(macchina, scena, tempo++);
}

function scegli(nuova) {
  scena = nuova;
  tempo = 0;
  if (scena === PROGRAMMA) {
    computer = new C24({ rom: ROM, standard });
    ppu = computer.ppu;
  } else {
    computer = null;
    ppu = macchina.ppu;
    ppu.standard = standard;
    macchina.azzera();
    scena.avvia(macchina);
  }
  quadro = new ImageData(new Uint8ClampedArray(ppu.pixel.buffer), LARGHEZZA, ALTEZZA);
  // I primi quadri servono alla preparazione: l'avvio del programma ne prende 3.
  for (let i = 0; i < 6; i++) avanza();
  id('testo').textContent = scena.testo;
  for (const b of id('scene').children) b.setAttribute('aria-pressed', b.dataset.id === scena.id);
  mostra();
  mostraNumeri();
}

function impostaPausa(valore) {
  fermo = valore;
  id('pausa').textContent = fermo ? 'Riprendi' : 'Pausa';
}

for (const s of [PROGRAMMA, ...SCENE]) {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.id = s.id;
  b.textContent = s.nome;
  b.onclick = () => scegli(s);
  id('scene').append(b);
}
id('pausa').onclick = () => impostaPausa(!fermo);
id('avanti').onclick = () => { impostaPausa(true); avanza(); mostra(); mostraNumeri(); };
id('sprite').onclick = (e) => {
  spriteAccesi = !spriteAccesi;
  e.currentTarget.setAttribute('aria-pressed', spriteAccesi);
  if (fermo) { avanza(); mostra(); mostraNumeri(); }
};
id('pal').onclick = (e) => {
  standard = standard === 'PAL' ? 'NTSC' : 'PAL';
  ppu.standard = standard;
  e.currentTarget.setAttribute('aria-pressed', standard === 'PAL');
};

let ultimo = 0;
let resto = 0;
let disegnati = 0;
function ciclo(adesso) {
  requestAnimationFrame(ciclo);
  const durata = (CICLI_PER_LINEA * ppu.linee * 1000) / CLOCK_PIXEL[ppu.standard];
  // Una tolleranza di 1 ms evita di alternare 0 e 2 quadri sugli schermi a 60 Hz.
  resto = Math.min(resto + adesso - ultimo, durata * 3);
  ultimo = adesso;
  if (fermo) { resto = 0; return; }
  let nuovi = 0;
  while (resto >= durata - 1) { avanza(); resto -= durata; nuovi++; }
  if (!nuovi) return;
  mostra();
  if (++disegnati % 12 === 0) mostraNumeri();
}

preparaMetro();
scegli(PROGRAMMA);
impostaPausa(fermo);
requestAnimationFrame(ciclo);
