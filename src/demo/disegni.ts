// Disegni originali delle scene. Un pixel è alto circa 2,3 volte la propria
// larghezza, quindi una figura tonda larga 28 pixel è alta 12 linee.

import type { Disegno } from '../chip/grafica.ts';

const limita = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

// Mongolfiera 32×32. Colori: 1-3 spicchi scuri, medi e chiari; 4-5 spicchi
// alternati; 6 cesta; 7 riflesso e funi.
export function mongolfiera(x: number, y: number): number {
  const dx = x - 15.5;
  if (y >= 26 && y <= 30) {
    if (Math.abs(dx) > 4) return 0;
    return y === 26 ? 7 : 6;
  }
  if (y >= 21 && y < 26) return Math.abs(Math.abs(dx) - 3.5) < 0.6 ? 7 : 0;
  if (y > 20) return 0;
  const larghezza = y <= 9
    ? 14.5 * Math.sqrt(Math.max(0, 1 - ((y - 9) / 9.6) ** 2))
    : 14.5 * Math.cos(((y - 9) / 12) * Math.PI / 2) ** 0.75 + 1.6;
  if (Math.abs(dx) > larghezza) return 0;
  if (y >= 19) return 1;
  const u = dx / larghezza;
  const spicchio = Math.floor((Math.asin(limita(u, -1, 1)) / Math.PI + 0.5) * 6.999);
  const ombra = u * 0.8 + (y - 7) / 14;
  if (Math.abs(u + 0.42) < 0.09 && y > 3 && y < 9) return 7;
  if (spicchio % 2) return ombra > 0.35 ? 4 : 5;
  return ombra > 0.75 ? 1 : ombra > -0.05 ? 2 : 3;
}

const UCCELLI = [
  ['........', '11....11', '.11..11.', '..1111..', '...11...'],
  ['........', '........', '..1111..', '111..111', '1......1'],
];
export const uccello = (fase: 0 | 1): Disegno => (x, y) => Number(UCCELLI[fase][y]?.[x] === '1');

// Gemma 32×32 a facce, con la luce da in alto a sinistra.
export function gemma(x: number, y: number): number {
  const dx = Math.abs(x - 15.5) / 15.5;
  const corona = y < 9;
  const bordo = corona ? 0.62 + 0.38 * (y / 9) : 1 - (y - 9) / 22.5;
  if (y > 31 || dx > bordo) return 0;
  if (bordo - dx < 0.07 || y === 0 || y === 9) return 7;
  const lato = x < 15.5 ? 0 : 1;
  const interna = dx < bordo * 0.45;
  if (corona) return interna ? 6 : lato ? 3 : 5;
  return interna ? (lato ? 3 : 4) : lato ? 1 : 2;
}

export function perla(x: number, y: number): number {
  const d = ((x - 3.5) / 4) ** 2 + ((y - 3.5) / 4) ** 2;
  if (d > 1) return 0;
  return x < 3 && y < 3 ? 7 : d > 0.55 ? 2 : 4;
}
