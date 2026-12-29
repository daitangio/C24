// La pagina: disegna lo schermo e la barra degli accessi, e fa scorrere i quadri
// alla frequenza giusta (60,05 Hz NTSC, 49,97 Hz PAL).

import { LARGHEZZA, ALTEZZA, ACCESSI_PER_LINEA, CICLI_PER_LINEA } from '../chip/parametri.js';
import { Macchina } from '../demo/macchina.js';
import { SCENE, eseguiScena } from '../demo/scene.js';

const id = (nome) => document.getElementById(nome);
const CLOCK_PIXEL = { NTSC: 14_318_182, PAL: 14_187_580 };

const macchina = new Macchina();
const { ppu } = macchina;
let scena = SCENE[0];
let tempo = 0;
let fermo = matchMedia('(prefers-reduced-motion: reduce)').matches;

const schermo = id('schermo').getContext('2d');
const quadro = new ImageData(new Uint8ClampedArray(ppu.pixel.buffer), LARGHEZZA, ALTEZZA);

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
  id('collisione').textContent = ppu.collisione ? 'sì' : 'no';
}

function avanza() {
  eseguiScena(macchina, scena, tempo++);
}

function scegli(nuova) {
  scena = nuova;
  tempo = 0;
  macchina.azzera();
  scena.avvia(macchina);
  avanza();
  avanza();
  id('testo').textContent = scena.testo;
  for (const b of id('scene').children) b.setAttribute('aria-pressed', b.dataset.id === scena.id);
  mostra();
  mostraNumeri();
}

function impostaPausa(valore) {
  fermo = valore;
  id('pausa').textContent = fermo ? 'Riprendi' : 'Pausa';
}

for (const s of SCENE) {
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
  macchina.sprite = !macchina.sprite;
  macchina.controllo();
  e.currentTarget.setAttribute('aria-pressed', macchina.sprite);
  if (fermo) { avanza(); mostra(); mostraNumeri(); }
};
id('pal').onclick = (e) => {
  ppu.standard = ppu.standard === 'PAL' ? 'NTSC' : 'PAL';
  e.currentTarget.setAttribute('aria-pressed', ppu.standard === 'PAL');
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
scegli(SCENE[0]);
impostaPausa(fermo);
requestAnimationFrame(ciclo);
