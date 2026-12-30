// Original drawings of the scenes. A pixel is about 2.3 times taller than it is wide, so a
// round shape 28 pixels wide is 12 lines tall.

import type { Drawing } from '../chip/graphics.ts';

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

// 32×32 balloon. Colors: 1-3 dark, medium and light gores; 4-5 alternating gores; 6 basket;
// 7 highlight and ropes.
export function balloon(x: number, y: number): number {
  const dx = x - 15.5;
  if (y >= 26 && y <= 30) {
    if (Math.abs(dx) > 4) return 0;
    return y === 26 ? 7 : 6;
  }
  if (y >= 21 && y < 26) return Math.abs(Math.abs(dx) - 3.5) < 0.6 ? 7 : 0;
  if (y > 20) return 0;
  const width = y <= 9
    ? 14.5 * Math.sqrt(Math.max(0, 1 - ((y - 9) / 9.6) ** 2))
    : 14.5 * Math.cos(((y - 9) / 12) * Math.PI / 2) ** 0.75 + 1.6;
  if (Math.abs(dx) > width) return 0;
  if (y >= 19) return 1;
  const u = dx / width;
  const gore = Math.floor((Math.asin(clamp(u, -1, 1)) / Math.PI + 0.5) * 6.999);
  const shade = u * 0.8 + (y - 7) / 14;
  if (Math.abs(u + 0.42) < 0.09 && y > 3 && y < 9) return 7;
  if (gore % 2) return shade > 0.35 ? 4 : 5;
  return shade > 0.75 ? 1 : shade > -0.05 ? 2 : 3;
}

const BIRDS = [
  ['........', '11....11', '.11..11.', '..1111..', '...11...'],
  ['........', '........', '..1111..', '111..111', '1......1'],
];
export const bird = (phase: 0 | 1): Drawing => (x, y) => Number(BIRDS[phase][y]?.[x] === '1');

// Faceted 32×32 gem, lit from the top left.
export function gem(x: number, y: number): number {
  const dx = Math.abs(x - 15.5) / 15.5;
  const crown = y < 9;
  const edge = crown ? 0.62 + 0.38 * (y / 9) : 1 - (y - 9) / 22.5;
  if (y > 31 || dx > edge) return 0;
  if (edge - dx < 0.07 || y === 0 || y === 9) return 7;
  const side = x < 15.5 ? 0 : 1;
  const inner = dx < edge * 0.45;
  if (crown) return inner ? 6 : side ? 3 : 5;
  return inner ? (side ? 3 : 4) : side ? 1 : 2;
}

export function pearl(x: number, y: number): number {
  const d = ((x - 3.5) / 4) ** 2 + ((y - 3.5) / 4) ** 2;
  if (d > 1) return 0;
  return x < 3 && y < 3 ? 7 : d > 0.55 ? 2 : 4;
}
