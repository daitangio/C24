// The two ports for joysticks, paddles and mice, with the C64 pinout.
//
// Each closed contact pulls its line of CIA 2 to ground: port 1 uses PB0-PB4, port 2 uses
// PA3-PA7. The buttons of the two paddles are on the LEFT and RIGHT lines.

import type { Pins } from '../chip/cia.ts';

export const JOY = { UP: 1, DOWN: 2, LEFT: 4, RIGHT: 8, FIRE: 16 } as const;

export interface Port {
  // Closed contacts, a sum of JOY values.
  pressed: number;
  // POT X and POT Y pins, read by the SID of the port: 255 if there is nothing.
  readonly paddle: [x: number, y: number];
}

export const portLines = ([first, second]: readonly [Port, Port]): Pins =>
  (a, b) => [a & ~(second.pressed << 3), b & ~first.pressed];
