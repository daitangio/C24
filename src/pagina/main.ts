// La pagina: disegna lo schermo e la barra degli accessi, e fa scorrere i quadri
// alla frequenza giusta (60,05 Hz NTSC, 49,97 Hz PAL).

import { LARGHEZZA, ALTEZZA, ACCESSI_PER_LINEA, CICLI_PER_LINEA, type Standard } from '../chip/parametri.ts';
import { Macchina } from '../demo/macchina.ts';
import type { PPU, Uso } from '../chip/ppu.ts';
import { SCENE, eseguiScena, type Animazione, type Scena } from '../demo/scene.ts';
import { C24 } from '../macchina/c24.ts';
import { ROM } from '../rom/rom.ts';

function id<T extends HTMLElement = HTMLElement>(nome: string): T {
  const elemento = document.getElementById(nome);
  if (!elemento) throw new Error(`Manca l'elemento "${nome}"`);
  return elemento as T;
}

function contesto(tela: HTMLCanvasElement): CanvasRenderingContext2D {
  const c = tela.getContext('2d');
  if (!c) throw new Error('Il browser non offre il canvas 2D');
  return c;
}

const CLOCK_PIXEL: Record<Standard, number> = { NTSC: 14_318_182, PAL: 14_187_580 };

const PROGRAMMA = {
  id: 'programma',
  nome: 'Programma in ROM',
  testo: 'La CPU 65C816 emulata esegue un programma in linguaggio macchina. A ogni linea un interrupt cambia il colore del cielo; a ogni quadro il programma sposta 128 sprite.',
};

// Le scene in TypeScript usano solo il chip video; il programma in ROM usa tutta
// la macchina. In entrambi i casi la pagina guarda "ppu".
const macchina = new Macchina();
let computer: C24 | null = null;
let animazione: Animazione | null = null;
let ppu: PPU = macchina.ppu;
let quadro = immagineDi(ppu);
let tempo = 0;
let lavoro = 0;
let standard: Standard = 'NTSC';
let spriteAccesi = true;
let fermo = matchMedia('(prefers-reduced-motion: reduce)').matches;

const schermo = contesto(id<HTMLCanvasElement>('schermo'));

function immagineDi({ pixel }: PPU): ImageData {
  return new ImageData(new Uint8ClampedArray(pixel.buffer), LARGHEZZA, ALTEZZA);
}

// Barra degli accessi: un pixel per accesso e uno per linea. Accanto allo schermo
// è verticale, sotto lo schermo (telefono) è girata.
const COLORI: [Uso, number][] = [['refresh', 0xff94a2a8], ['mappa', 0xffc8863f], ['caratteri', 0xff1fa5e2], ['sprite', 0xff2f38d2]];
const PIENO = 0xff4f58ff;
const VUOTO = 0xff2a2624;
const stretto = matchMedia('(max-width: 700px)');
const tela = id<HTMLCanvasElement>('metro');
const metro = contesto(tela);
let barra = metro.createImageData(ACCESSI_PER_LINEA, ALTEZZA);
function preparaMetro(): void {
  [tela.width, tela.height] = stretto.matches ? [ALTEZZA, ACCESSI_PER_LINEA] : [ACCESSI_PER_LINEA, ALTEZZA];
  barra = metro.createImageData(tela.width, tela.height);
}
stretto.addEventListener('change', () => { preparaMetro(); mostra(); });

function disegnaMetro(): void {
  const punti = new Uint32Array(barra.data.buffer);
  const girata = stretto.matches;
  for (let y = 0; y < ALTEZZA; y++) {
    let a = 0;
    const totale = COLORI.reduce((s, [uso]) => s + ppu.uso[uso][y], 0);
    const metti = (colore: number, fino: number) => {
      for (; a < fino; a++) punti[girata ? (ACCESSI_PER_LINEA - 1 - a) * ALTEZZA + y : y * ACCESSI_PER_LINEA + a] = colore;
    };
    for (const [uso, colore] of COLORI) metti(uso === 'sprite' && totale === ACCESSI_PER_LINEA ? PIENO : colore, a + ppu.uso[uso][y]);
    metti(VUOTO, ACCESSI_PER_LINEA);
  }
  metro.putImageData(barra, 0, 0);
}

function mostra(): void {
  schermo.putImageData(quadro, 0, 0);
  disegnaMetro();
}

function mostraNumeri(): void {
  let carico = 0;
  for (let y = 0; y < ALTEZZA; y++) carico = Math.max(carico, COLORI.reduce((s, [uso]) => s + ppu.uso[uso][y], 0));
  id('carico').textContent = String(carico);
  id('contati').textContent = String(Math.max(...ppu.spriteLinea));
  id('saltati').textContent = String(Math.max(...ppu.saltatiLinea));
  id('cpu').textContent = computer ? `${Math.round(lavoro * 100)}%` : 'no';
  id('cpu-nota').textContent = computer ? 'del tempo' : 'scena senza CPU';
}

function avanza(): void {
  const controllo = ppu.reg[0];
  if (controllo & 1) ppu.scrivi(0, spriteAccesi ? controllo | 2 : controllo & ~2);
  if (computer) lavoro = computer.eseguiQuadro();
  else if (animazione) eseguiScena(macchina, animazione, tempo++);
}

function scegli(scena: typeof PROGRAMMA | Scena): void {
  tempo = 0;
  if (!('avvia' in scena)) {
    animazione = null;
    computer = new C24({ rom: ROM, standard });
    ppu = computer.ppu;
  } else {
    computer = null;
    ppu = macchina.ppu;
    ppu.standard = standard;
    macchina.azzera();
    animazione = scena.avvia(macchina);
  }
  quadro = immagineDi(ppu);
  // I primi quadri servono alla preparazione: l'avvio del programma ne prende 3.
  for (let i = 0; i < 6; i++) avanza();
  id('testo').textContent = scena.testo;
  for (const b of pulsanti) b.setAttribute('aria-pressed', String(b.dataset.id === scena.id));
  mostra();
  mostraNumeri();
}

function impostaPausa(valore: boolean): void {
  fermo = valore;
  id('pausa').textContent = fermo ? 'Riprendi' : 'Pausa';
}

const pulsanti = [PROGRAMMA, ...SCENE].map((s) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.id = s.id;
  b.textContent = s.nome;
  b.onclick = () => scegli(s);
  return b;
});
id('scene').append(...pulsanti);
id('pausa').onclick = () => impostaPausa(!fermo);
id('avanti').onclick = () => { impostaPausa(true); avanza(); mostra(); mostraNumeri(); };
id('sprite').onclick = () => {
  spriteAccesi = !spriteAccesi;
  id('sprite').setAttribute('aria-pressed', String(spriteAccesi));
  if (fermo) { avanza(); mostra(); mostraNumeri(); }
};
id('pal').onclick = () => {
  standard = standard === 'PAL' ? 'NTSC' : 'PAL';
  ppu.standard = standard;
  id('pal').setAttribute('aria-pressed', String(standard === 'PAL'));
};

let ultimo = 0;
let resto = 0;
let disegnati = 0;
function ciclo(adesso: number): void {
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
