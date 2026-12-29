// La pagina: disegna lo schermo e la barra degli accessi, e fa scorrere i quadri
// alla frequenza giusta (60,05 Hz NTSC, 49,97 Hz PAL).

import { LARGHEZZA, ALTEZZA, ACCESSI_PER_LINEA, CICLI_PER_LINEA, type Standard } from '../chip/parametri.ts';
import { Macchina } from '../demo/macchina.ts';
import type { PPU, Uso } from '../chip/ppu.ts';
import { SCENE, eseguiScena, type Animazione, type Scena } from '../demo/scene.ts';
import { C24 } from '../macchina/c24.ts';
import { combinazione, daListato, posizione } from '../macchina/tastiera.ts';
import { ROM } from '../rom/rom.ts';
import { ESEMPI } from '../demo/esempi.ts';
import { creaPannelloComandi } from './pannello-comandi.ts';
import { creaPannello } from './pannello-nastro.ts';
import { creaSuono } from './suono.ts';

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

// Scene eseguite da tutto il computer: si accende e, se c'è un comando, lo batte.
interface Accensione { id: string; nome: string; testo: string; comando: string }

const COMPUTER: Accensione = {
  id: 'computer',
  nome: 'Computer',
  testo: 'Il C24 appena acceso, con il BASIC 2.5. Tocca lo schermo e scrivi, per esempio PRINT HEX$(53280), oppure incolla un programma.',
  comando: '',
};
const BASIC: Accensione = {
  id: 'basic',
  nome: 'Programma BASIC',
  testo: 'La pagina scrive un programma, più in fretta del normale, e lo avvia. RUN/STOP lo ferma; poi LIST lo mostra e puoi cambiarlo.',
  comando: `${ESEMPI.ONDA.listato}\nRUN\n`,
};
const MUSICA: Accensione = {
  id: 'musica',
  nome: 'Musica',
  testo: 'Un canone a quattro voci in BASIC: due sul SID 1, a sinistra, e due sul SID 2, a destra. RUN/STOP lo ferma; RUN/STOP con RESTORE spegne anche le note.',
  comando: `${ESEMPI.CANONE.listato}\nRUN\n`,
};
const DEMO: Accensione = {
  id: 'demo',
  nome: 'Linguaggio macchina',
  testo: 'Un programma in ROM, avviato con SYS $804400. A ogni linea un interrupt cambia il colore del cielo; a ogni quadro il programma sposta 128 sprite. RUN/STOP torna al BASIC.',
  comando: 'SYS $804400\n',
};
const GIOCO: Accensione = {
  id: 'gioco',
  nome: 'Gioco',
  testo: 'Muro, scritto in BASIC: rimanda la palla con la racchetta. Il fuoco comincia la partita. Prova a collegare un paddle al posto del joystick.',
  comando: `${ESEMPI.MURO.listato}\nRUN\n`,
};
const ACCENSIONI = [COMPUTER, BASIC, GIOCO, MUSICA, DEMO];

// Le scene in TypeScript usano solo il chip video, le altre tutta la macchina. In
// entrambi i casi la pagina guarda "ppu".
const macchina = new Macchina();
let computer: C24 | null = null;
let animazione: Animazione | null = null;
let ppu: PPU = macchina.ppu;
let quadro = immagineDi(ppu);
let tempo = 0;
let lavoro = 0;
let standard: Standard = 'NTSC';
let spriteAccesi = true;
let fermo = false;
let attuale: Accensione | Scena = COMPUTER;
const pocoMovimento = matchMedia('(prefers-reduced-motion: reduce)');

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
  comandi.mostra(computer);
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
  if (computer) {
    comandi.aggiorna(computer);
    lavoro = computer.eseguiQuadro();
  } else if (animazione) eseguiScena(macchina, animazione, tempo++);
}

function scegli(scena: Accensione | Scena): void {
  attuale = scena;
  tempo = 0;
  if ('avvia' in scena) {
    computer = null;
    ppu = macchina.ppu;
    ppu.standard = standard;
    macchina.azzera();
    animazione = scena.avvia(macchina);
  } else {
    animazione = null;
    computer = new C24({ rom: ROM, standard });
    ppu = computer.ppu;
  }
  quadro = immagineDi(ppu);
  id('testo').textContent = scena.testo;
  id('speciali').hidden = tasti.disabled = !computer;
  nastro.collega(computer);
  if (scena === GIOCO) comandi.scegli('JOYSTICK', 1);
  for (const b of pulsanti) b.setAttribute('aria-pressed', String(b.dataset.id === scena.id));
  // Il computer deve girare per rispondere alla tastiera, le scene no.
  impostaPausa(pocoMovimento.matches && scena !== COMPUTER);
  // I primi quadri servono all'avvio: prima il Kernal non legge la tastiera. Se
  // la scena parte ferma si aspetta anche che il comando sia battuto ed eseguito.
  for (let i = 0; i < 6; i++) avanza();
  if (computer && !('avvia' in scena)) {
    computer.tastiera.batti(daListato(scena.comando));
    while (fermo && computer.tastiera.occupata) avanza();
    for (let i = 0; fermo && i < 60; i++) avanza();
  }
  mostra();
  mostraNumeri();
}

function impostaPausa(valore: boolean): void {
  fermo = valore;
  id('pausa').textContent = fermo ? 'Riprendi' : 'Pausa';
}

// ---- Tastiera ---------------------------------------------------------------
//
// Un'area di testo trasparente sopra lo schermo riceve ciò che si scrive. Con una
// tastiera vera bastano gli eventi dei tasti; quelle dei telefoni spesso non li
// mandano, e allora si guarda come cambia il testo.
const tasti = id<HTMLTextAreaElement>('tasti');
const SHIFT = posizione('SHIFT');
const FISICI: Record<string, number[]> = {
  Enter: [posizione('RETURN')],
  Backspace: [posizione('DEL')],
  Delete: [posizione('DEL')],
  Insert: [SHIFT, posizione('DEL')],
  Home: [posizione('HOME')],
  Escape: [posizione('STOP')],
  ArrowRight: [posizione('DESTRA')],
  ArrowLeft: [SHIFT, posizione('DESTRA')],
  ArrowDown: [posizione('GIU')],
  ArrowUp: [SHIFT, posizione('GIU')],
};

// CTRL e C= dei pulsanti valgono per il tasto seguente.
let modificatore: number | null = null;
function impostaModificatore(nuovo: number | null): void {
  modificatore = nuovo;
  for (const b of id('speciali').querySelectorAll<HTMLElement>('[data-tieni]')) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.tieni) === nuovo));
  }
}

function conModificatore(premuti: number[]): number[] {
  if (modificatore === null) return premuti;
  const insieme = [modificatore, ...premuti.slice(-1)];
  impostaModificatore(null);
  return insieme;
}

function scrivi(testo: string): void {
  for (const lettera of testo) {
    const premuti = combinazione(lettera);
    if (premuti) computer?.tastiera.battiTasti(...conModificatore(premuti));
  }
}

function premiTasto(e: KeyboardEvent): void {
  if (!computer || e.isComposing) return;
  // Con AltGr si scrivono caratteri normali; le altre combinazioni sono del browser.
  if ((e.ctrlKey || e.metaKey) && !e.getModifierState('AltGraph')) return;
  const carattere = [...e.key].length === 1;
  const premuti = carattere ? combinazione(e.key) : FISICI[e.key];
  if (!premuti && !carattere) return;
  e.preventDefault();
  if (premuti && !e.repeat) {
    computer.tastiera.premi(e.code || e.key, e.key === 'Home' && e.shiftKey ? [SHIFT, ...premuti] : conModificatore(premuti));
  }
}
const lasciaTasto = (e: KeyboardEvent): void => computer?.tastiera.lascia(e.code || e.key);
const lasciaTasti = (): void => computer?.tastiera.lasciaTutti();
tasti.addEventListener('keydown', premiTasto);
tasti.addEventListener('keyup', lasciaTasto);
tasti.addEventListener('blur', lasciaTasti);
tasti.addEventListener('paste', (e) => {
  e.preventDefault();
  scrivi(daListato((e.clipboardData?.getData('text') ?? '').replaceAll('\r\n', '\n')));
});

// Gli spazi iniziali fanno sentire anche la cancellazione su un'area vuota.
const VUOTO_TASTI = '    ';
let scritto = VUOTO_TASTI;
function svuotaTasti(): void {
  tasti.value = scritto = VUOTO_TASTI;
  tasti.setSelectionRange(VUOTO_TASTI.length, VUOTO_TASTI.length);
}
tasti.addEventListener('focus', svuotaTasti);
tasti.addEventListener('input', (e) => {
  const nuovo = tasti.value;
  let uguali = 0;
  while (uguali < nuovo.length && nuovo[uguali] === scritto[uguali]) uguali++;
  for (let i = scritto.length; i > uguali; i--) computer?.tastiera.battiTasti(...FISICI.Backspace);
  scrivi(nuovo.slice(uguali));
  scritto = nuovo;
  if (!(e instanceof InputEvent && e.isComposing)) svuotaTasti();
});
tasti.addEventListener('compositionend', svuotaTasti);

const SPECIALI: [nome: string, etichetta: string, premi: () => void, tieni?: number][] = [
  ['STOP', 'RUN/STOP', () => batti(posizione('STOP'))],
  ['RESTORE', 'RUN/STOP con RESTORE, riavvia il Kernal', () => riavvia()],
  ['CTRL', 'CTRL per il tasto seguente', () => tieni(posizione('CTRL')), posizione('CTRL')],
  ['C=', 'C= per il tasto seguente', () => tieni(posizione('C=')), posizione('C=')],
  ['HOME', 'HOME, cursore in alto a sinistra', () => batti(posizione('HOME'))],
  ['CLR', 'CLR, pulisce lo schermo', () => batti(SHIFT, posizione('HOME'))],
  ['INST', 'INST, apre un posto', () => batti(SHIFT, posizione('DEL'))],
  ['DEL', 'DEL, cancella', () => batti(posizione('DEL'))],
  ['←', 'Cursore a sinistra', () => batti(...FISICI.ArrowLeft)],
  ['↑', 'Cursore in su', () => batti(...FISICI.ArrowUp)],
  ['↓', 'Cursore in giù', () => batti(...FISICI.ArrowDown)],
  ['→', 'Cursore a destra', () => batti(...FISICI.ArrowRight)],
];
const batti = (...premuti: number[]): void => computer?.tastiera.battiTasti(...premuti);
const tieni = (tasto: number): void => impostaModificatore(modificatore === tasto ? null : tasto);

// RESTORE da solo non fa nulla: il pulsante preme anche RUN/STOP, come si fa con
// due mani sulla tastiera vera.
function riavvia(): void {
  if (!computer) return;
  const stop = posizione('STOP');
  const { matrice } = computer.tastiera;
  batti(stop);
  for (let i = 0; i < 8 && !(matrice[stop >> 3] & (1 << (stop & 7))); i++) avanza();
  computer.restore();
}

id('speciali').append(...SPECIALI.map(([nome, etichetta, premi, tasto]) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = nome;
  b.ariaLabel = etichetta;
  if (tasto !== undefined) {
    b.dataset.tieni = String(tasto);
    b.setAttribute('aria-pressed', 'false');
  }
  // Chi sta scrivendo non perde il fuoco, e il telefono non chiude la tastiera.
  b.onpointerdown = (e) => e.preventDefault();
  b.onmousedown = (e) => e.preventDefault();
  b.onclick = premi;
  return b;
}));

const comandi = creaPannelloComandi(id, { premi: premiTasto, lascia: lasciaTasto, lasciaTutti: lasciaTasti });
const nastro = creaPannello(id('registratore'), (listato) => scrivi(daListato(listato.replaceAll('\r\n', '\n'))));

// ---- Comandi della pagina ---------------------------------------------------
const pulsanti = [...ACCENSIONI, ...SCENE].map((s) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.id = s.id;
  b.textContent = s.nome;
  b.onclick = () => {
    scegli(s);
    if (s === COMPUTER) tasti.focus({ preventScroll: true });
    if (s === GIOCO) {
      id('leva').focus({ preventScroll: true });
      id('schermo').scrollIntoView({ behavior: pocoMovimento.matches ? 'auto' : 'smooth' });
    }
  };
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
// NTSC e PAL sono due modelli diversi: cambiare vuol dire riaccendere.
id('pal').onclick = () => {
  standard = standard === 'PAL' ? 'NTSC' : 'PAL';
  id('pal').setAttribute('aria-pressed', String(standard === 'PAL'));
  scegli(attuale);
};

const suono = creaSuono();
id('suono').onclick = () => {
  suono.acceso = !suono.acceso;
  id('suono').setAttribute('aria-pressed', String(suono.acceso));
};
id('mono').onclick = () => {
  suono.mono = !suono.mono;
  id('mono').setAttribute('aria-pressed', String(suono.mono));
};

const corri = id<HTMLInputElement>('corri');
function deveCorrere({ tastiera, registratore }: C24): boolean {
  return tastiera.arretrate > 8 || (corri.checked && registratore.gira);
}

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
  if (resto < durata - 1) return;
  // Quando il computer corre l'audio tace: sarebbe troppo acuto.
  const voci = computer && !deveCorrere(computer) ? computer.sid : null;
  if (computer) suono.prepara(computer.sid, voci !== null);
  while (resto >= durata - 1) { avanza(); resto -= durata; }
  if (voci) suono.invia(voci);
  // Chi aspetta il nastro, o un testo lungo da battere, non deve aspettare il tempo vero:
  // il computer corre. Il chip disegna solo l'ultimo quadro.
  const inizio = performance.now();
  while (computer && deveCorrere(computer) && performance.now() - inizio < 11) {
    ppu.disegna = false;
    avanza();
  }
  if (!ppu.disegna) {
    ppu.disegna = true;
    avanza();
  }
  mostra();
  if (++disegnati % 12 === 0) mostraNumeri();
  nastro.aggiorna();
}

preparaMetro();
svuotaTasti();
scegli(COMPUTER);
requestAnimationFrame(ciclo);
