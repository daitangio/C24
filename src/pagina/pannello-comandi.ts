// Il pannello di joystick e paddle: che cosa è collegato e in quale porta, la leva e i
// pulsanti da toccare. Le regole sono in comandi.ts.

import type { C24 } from '../macchina/c24.ts';
import { Comandi, leggiGamepad, lettura, puntoIn, type Tipo } from './comandi.ts';

const TIPI: [tipo: Tipo, nome: string][] = [['NIENTE', 'Niente'], ['JOYSTICK', 'Joystick'], ['PADDLE', 'Paddle']];
const PORTE: [porta: 0 | 1, nome: string][] = [[0, 'Porta 1'], [1, 'Porta 2']];

export interface PannelloComandi {
  // Collega un joystick o un paddle; senza porta resta quella scelta.
  scegli(tipo: Tipo, porta?: 0 | 1): void;
  // Da chiamare prima di ogni quadro del computer.
  aggiorna(computer: C24): void;
  // Da chiamare quando si disegna lo schermo. Senza computer il pannello sparisce.
  mostra(computer: C24 | null): void;
}

// I tasti che non servono alla leva vanno alla tastiera del C24.
interface Tastiera { premi(e: KeyboardEvent): void; lascia(e: KeyboardEvent): void; lasciaTutti(): void }

export function creaPannelloComandi(id: (nome: string) => HTMLElement, tastiera: Tastiera): PannelloComandi {
  const comandi = new Comandi();
  const leva = id('leva');
  const fuochi = [id('fuoco'), id('fuoco-y')];
  let scritta = '';

  const scelte = <T>(gruppo: HTMLElement, voci: [T, string][], scegli: (valore: T) => void) => voci.map(([valore, nome]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = nome;
    b.onclick = () => {
      scegli(valore);
      leva.focus({ preventScroll: true });
    };
    gruppo.append(b);
    return { b, valore };
  });
  const tipi = scelte(id('tipo-comando'), TIPI, (tipo) => scegli(tipo));
  const porte = scelte(id('scelta-porta'), PORTE, (porta) => scegli(comandi.tipo, porta));

  function scegli(tipo: Tipo, porta = comandi.scelta): void {
    comandi.tipo = tipo;
    comandi.scelta = porta;
    for (const { b, valore } of tipi) b.setAttribute('aria-pressed', String(valore === tipo));
    for (const { b, valore } of porte) b.setAttribute('aria-pressed', String(valore === porta));
    const paddle = tipo === 'PADDLE';
    id('comando').hidden = tipo === 'NIENTE';
    id('comando').dataset.tipo = tipo;
    leva.ariaLabel = paddle ? 'Manopole dei paddle: frecce per girarle, spazio per il pulsante' : 'Leva del joystick: frecce per muoverla, spazio per il fuoco';
    fuochi[0].textContent = paddle ? 'X' : 'Fuoco';
    fuochi[0].ariaLabel = paddle ? 'Pulsante del paddle X' : 'Fuoco';
    fuochi[1].hidden = !paddle;
  }

  const segui = (e: PointerEvent): void => { comandi.dito = puntoIn(leva.getBoundingClientRect(), e.clientX, e.clientY); };
  leva.onpointerdown = (e) => {
    if (comandi.dito) return; // comanda il primo dito
    leva.setPointerCapture(e.pointerId);
    segui(e);
  };
  leva.onpointermove = (e) => { if (leva.hasPointerCapture(e.pointerId)) segui(e); };
  leva.onlostpointercapture = () => { comandi.dito = null; };

  leva.onkeydown = (e) => {
    const combinata = e.ctrlKey || e.metaKey || e.altKey;
    if (!combinata && comandi.premi(e.code)) e.preventDefault();
    else tastiera.premi(e);
  };
  leva.onkeyup = (e) => { if (!comandi.lascia(e.code)) tastiera.lascia(e); };
  leva.onblur = () => {
    comandi.lasciaTutto();
    tastiera.lasciaTutti();
  };

  fuochi.forEach((b, n) => {
    b.onpointerdown = (e) => {
      // Le frecce continuano a muovere la leva, e il telefono non chiude la tastiera.
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      comandi.pulsanti[n] = true;
    };
    b.onmousedown = (e) => e.preventDefault();
    b.onkeydown = (e) => { if (e.code === 'Space' || e.code === 'Enter') comandi.pulsanti[n] = true; };
    b.onlostpointercapture = b.onkeyup = b.onblur = () => { comandi.pulsanti[n] = false; };
  });
  id('comando').oncontextmenu = (e) => e.preventDefault();

  scegli('NIENTE');

  return {
    scegli,
    aggiorna(computer) {
      comandi.aggiorna(computer.porte, comandi.tipo === 'NIENTE' ? [] : leggiGamepad(navigator));
    },
    mostra(computer) {
      id('porte').hidden = !computer;
      id('comando').hidden = !computer || comandi.tipo === 'NIENTE';
      if (!computer) return;
      leva.style.setProperty('--x', String(comandi.leva.x));
      leva.style.setProperty('--y', String(comandi.leva.y));
      const { premuti } = computer.porte[comandi.scelta];
      const [primo, secondo] = comandi.tipo === 'PADDLE' ? [4, 8] : [16, 16];
      fuochi[0].toggleAttribute('data-premuto', (premuti & primo) !== 0);
      fuochi[1].toggleAttribute('data-premuto', (premuti & secondo) !== 0);
      const nuova = lettura(comandi.tipo, comandi.scelta, computer.porte[comandi.scelta]);
      if (nuova !== scritta) id('lettura').textContent = scritta = nuova;
    },
  };
}
