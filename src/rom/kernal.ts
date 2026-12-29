// La parte pubblica del Kernal: jump table, vettori e uso della memoria.
//
// Da qui nascono sia le costanti dell'assembly (rom/dati/kernal.inc) sia quelle
// usate dai test. Una voce nuova si aggiunge in fondo, così le altre non
// cambiano indirizzo.

// Voci da 4 byte da $00:FE00, da chiamare con JSL.
export const JUMP_TABLE = 0xfe00;
export const VOCI = [
  'CINT', 'IOINIT', 'RESTOR', 'CHROUT', 'CHRIN', 'GETIN', 'STOP', 'STROUT',
  'PLOT', 'CURSOR', 'COLOR', 'RDTIM', 'SETTIM', 'SETLFS', 'SETNAM', 'SETMSG',
  'READST', 'OPEN', 'CLOSE', 'CHKIN', 'CHKOUT', 'CLRCHN', 'CLALL', 'LOAD', 'SAVE',
] as const;
export type Voce = typeof VOCI[number];
export const indirizzoVoce = (voce: Voce): number => JUMP_TABLE + VOCI.indexOf(voce) * 4;

// Vettori in RAM da 3 byte. I primi tre servono gli interrupt, gli altri
// permettono di sostituire una routine del Kernal o, da ERROR in poi, del BASIC.
export const VETTORI = 0x0300;
export const NOMI_VETTORI = [
  'IRQ', 'NMI', 'BRK', 'CHROUT', 'CHRIN', 'GETIN', 'STOP',
  'ERROR', 'MAIN', 'CRUNCH', 'LIST', 'GONE', 'EVAL', 'USR',
] as const;
export const indirizzoVettore = (nome: typeof NOMI_VETTORI[number]): number => VETTORI + NOMI_VETTORI.indexOf(nome) * 3;

// Tabella delle parole aggiunte da una cartuccia (3 byte, zero se non c'è).
export const TABELLA_ESTENSIONI = VETTORI + NOMI_VETTORI.length * 3;

// Un byte che chiunque può leggere: il bit 7 vale 1 mentre RUN/STOP è premuto.
export const TASTO_STOP = 0x0200;
// Dispositivi in cui scrive CHROUT e da cui leggono CHRIN e GETIN: 1 è il nastro. Con 0,
// come all'accensione, sono lo schermo e la tastiera.
export const DISPOSITIVO_USCITA = 0x0202;
export const DISPOSITIVO_INGRESSO = 0x0204;

// Finestra video nel banco $01.
export const FINESTRA = { BANCO: 0x01, MAPPA: 0x0000, CARATTERI: 0x1000, SPRITE: 0x3000, IMMAGINI: 0x3400 } as const;
