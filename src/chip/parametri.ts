// Parametri del chip video, dalle specifiche 0.15 (docs/specifiche.md).

export const LARGHEZZA = 640;
export const ALTEZZA = 200;
export const COLONNE = 80;
export const RIGHE = 25;

// Un accesso del chip alla RAM dura 5 cicli pixel e legge 32 bit.
export const CICLI_PER_LINEA = 910;
export const CICLI_PER_ACCESSO = 5;
export const BYTE_PER_ACCESSO = 4;
export const ACCESSI_PER_LINEA = CICLI_PER_LINEA / CICLI_PER_ACCESSO;

export type Standard = 'NTSC' | 'PAL';
export const LINEE: Record<Standard, number> = { NTSC: 262, PAL: 312 };

// Accessi fissi di ogni linea visibile.
export const ACCESSI_MAPPA = 5;
export const ACCESSI_CARATTERI = 80;
export const ACCESSI_REFRESH = 5;
export const ACCESSI_SPRITE =
  ACCESSI_PER_LINEA - ACCESSI_MAPPA - ACCESSI_CARATTERI - ACCESSI_REFRESH;

// Lato di uno sprite, in pixel.
export type Lato = 8 | 32;

export const SPRITE = {
  totale: 128,
  perLinea: 32,
  byteTabella: 6,
  // Accessi per caricare una linea di uno sprite.
  accessi: { 8: 1, 32: 3 },
  byteImmagine: { 8: 32, 32: 384 },
} as const;

export const FINESTRA = 64 * 1024;
export const BYTE_MAPPA = COLONNE * RIGHE * 2;
export const BYTE_CARATTERI = 256 * 32;
export const BYTE_TABELLA_SPRITE = SPRITE.totale * SPRITE.byteTabella;
