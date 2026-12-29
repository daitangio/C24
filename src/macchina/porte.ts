// Le due porte per joystick, paddle e mouse, con la piedinatura del C64.
//
// Ogni contatto chiuso porta a massa la sua linea della CIA 2: la porta 1 usa PB0-PB4,
// la porta 2 usa PA3-PA7. I pulsanti dei due paddle sono sulle linee SINISTRA e DESTRA.

import type { Piedini } from '../chip/cia.ts';

export const JOY = { SU: 1, GIU: 2, SINISTRA: 4, DESTRA: 8, FUOCO: 16 } as const;

export interface Porta {
  // Contatti chiusi, una somma di valori di JOY.
  premuti: number;
  // Piedini POT X e POT Y, letti dal SID della porta: 255 se non c'è nulla.
  readonly paddle: [x: number, y: number];
}

export const lineePorte = ([prima, seconda]: readonly [Porta, Porta]): Piedini =>
  (a, b) => [a & ~(seconda.premuti << 3), b & ~prima.premuti];
