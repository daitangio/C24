// Joystick e paddle della pagina: dito o mouse, frecce e spazio, gamepad.
//
// Qui non c'è nulla del DOM: il pannello riferisce che cosa si tocca e "aggiorna", a ogni
// quadro, chiude i contatti e gira i potenziometri delle porte del C24.

import { JOY, type Porta } from '../macchina/porte.ts';

// Coordinate da -1 a 1, con y che cresce verso il basso.
export interface Punto { x: number; y: number }
export type Tipo = 'NIENTE' | 'JOYSTICK' | 'PADDLE';
// Ciò che serve di un Gamepad del browser.
export interface StatoGamepad {
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean }[];
}

interface Comando extends Punto { primo: boolean; secondo: boolean }

const { SU, GIU, SINISTRA, DESTRA, FUOCO } = JOY;
// In senso orario a partire da destra, una ogni 45 gradi.
const DIREZIONI = [DESTRA, DESTRA | GIU, GIU, GIU | SINISTRA, SINISTRA, SINISTRA | SU, SU, SU | DESTRA];
const ZONA_MORTA = 0.35;
// Con frecce e gamepad la manopola fa tutta la corsa in poco più di un secondo.
const GIRO = 2 / 64;
// Pulsanti della croce nel "layout standard" dei gamepad: https://www.w3.org/TR/gamepad/#remapping
const CROCE = { SU: 12, GIU: 13, SINISTRA: 14, DESTRA: 15 };

const limita = (v: number): number => Math.min(1, Math.max(-1, v));
const aRiposo = ({ x, y }: Punto): boolean => Math.hypot(x, y) < ZONA_MORTA;
const direzioni = (p: Punto): number => (aRiposo(p) ? 0 : DIREZIONI[Math.round(Math.atan2(p.y, p.x) / (Math.PI / 4)) & 7]);
// I potenziometri danno il valore più basso a fine corsa in senso orario, qui a destra e in basso.
const valorePot = (v: number): number => Math.round(127.5 * (1 - v));

function daGamepad({ axes: [x = 0, y = 0], buttons }: StatoGamepad): Comando {
  const premuto = (n: number): boolean => buttons[n]?.pressed ?? false;
  return {
    x: x + Number(premuto(CROCE.DESTRA)) - Number(premuto(CROCE.SINISTRA)),
    y: y + Number(premuto(CROCE.GIU)) - Number(premuto(CROCE.SU)),
    primo: premuto(0) || premuto(2),
    secondo: premuto(1) || premuto(3),
  };
}

// Un browser può non avere i gamepad, o vietarli alle pagine dentro altre pagine.
export function leggiGamepad(navigatore: { getGamepads?(): readonly (StatoGamepad | null)[] }): StatoGamepad[] {
  try {
    return [...navigatore.getGamepads?.() ?? []].filter((g) => g !== null);
  } catch {
    return [];
  }
}

export function puntoIn({ left, top, width, height }: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, x: number, y: number): Punto {
  return { x: ((x - left) / width) * 2 - 1, y: ((y - top) / height) * 2 - 1 };
}

// Ciò che un programma BASIC legge dalla porta.
export function lettura(tipo: Tipo, numero: number, { premuti, paddle }: Porta): string {
  if (tipo === 'JOYSTICK') {
    return numero === 0 ? `PEEK($DD01) = ${255 & ~premuti}` : `PEEK($DD00) AND 248 = ${248 & ~(premuti << 3)}`;
  }
  if (tipo === 'PADDLE') {
    const [x, y] = numero === 0 ? ['$D419', '$D41A'] : ['$D439', '$D43A'];
    return `PEEK(${x}) = ${paddle[0]}, PEEK(${y}) = ${paddle[1]}`;
  }
  return '';
}

export class Comandi {
  tipo: Tipo = 'NIENTE';
  // La porta dei comandi della pagina; un secondo gamepad va nell'altra.
  scelta: 0 | 1 = 1;
  dito: Punto | null = null;
  readonly pulsanti: [primo: boolean, secondo: boolean] = [false, false];
  // Posizione da disegnare.
  leva: Punto = { x: 0, y: 0 };

  private readonly tasti = new Set<string>();
  private readonly manopole: readonly [Punto, Punto] = [{ x: 0, y: 0 }, { x: 0, y: 0 }];

  // Un tasto del computer di chi gioca, con il nome di KeyboardEvent.code. Vero se serve qui.
  premi(codice: string): boolean {
    const serve = codice === 'Space' || /^Arrow(Up|Down|Left|Right)$/.test(codice);
    if (serve) this.tasti.add(codice);
    return serve;
  }

  lascia(codice: string): boolean { return this.tasti.delete(codice); }

  lasciaTutto(): void {
    this.tasti.clear();
    this.dito = null;
    this.pulsanti.fill(false);
  }

  aggiorna(porte: readonly [Porta, Porta], gamepad: readonly StatoGamepad[] = []): void {
    const altra = 1 - this.scelta;
    this.leva = this.muovi(porte[this.scelta], this.manopole[this.scelta], this.daPagina(gamepad[0]), this.dito);
    this.muovi(porte[altra], this.manopole[altra], gamepad[1] ? daGamepad(gamepad[1]) : null, null);
  }

  private daPagina(gamepad: StatoGamepad | undefined): Comando {
    const { x, y, primo, secondo } = daGamepad(gamepad ?? { axes: [], buttons: [] });
    const premuto = (tasto: string): number => Number(this.tasti.has(tasto));
    return {
      x: limita(x + premuto('ArrowRight') - premuto('ArrowLeft')),
      y: limita(y + premuto('ArrowDown') - premuto('ArrowUp')),
      primo: primo || this.pulsanti[0] || this.tasti.has('Space'),
      secondo: secondo || this.pulsanti[1],
    };
  }

  // Applica un comando a una porta e restituisce la posizione della leva o della manopola.
  private muovi(porta: Porta, manopola: Punto, comando: Comando | null, dito: Punto | null): Punto {
    porta.premuti = 0;
    porta.paddle.fill(255);
    if (!comando || this.tipo === 'NIENTE') return { x: 0, y: 0 };
    const { primo, secondo } = comando;
    if (this.tipo === 'JOYSTICK') {
      const { x, y } = dito ?? comando;
      porta.premuti = direzioni({ x, y }) | (primo || secondo ? FUOCO : 0);
      const fuori = Math.max(1, Math.hypot(x, y));
      return { x: x / fuori, y: y / fuori };
    }
    // Il dito dà la posizione, frecce e gamepad la velocità.
    const giro = aRiposo(comando) ? 0 : GIRO;
    manopola.x = limita(dito ? dito.x : manopola.x + comando.x * giro);
    manopola.y = limita(dito ? dito.y : manopola.y + comando.y * giro);
    porta.paddle[0] = valorePot(manopola.x);
    porta.paddle[1] = valorePot(manopola.y);
    porta.premuti = (primo ? SINISTRA : 0) | (secondo ? DESTRA : 0);
    return { ...manopola };
  }
}
