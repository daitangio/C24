// Font del C24: 8×8, 1 bit per pixel, disegnato per pixel alti e stretti.
//
// I glifi sono definiti su una griglia di 5 colonne, una coppia di cifre
// esadecimali per riga. Ogni punto diventa largo 2 pixel, così i tratti
// verticali restano leggibili a 80 colonne. I glifi che non stanno in 5 colonne
// e i semigrafici sono scritti direttamente a 8 bit.

const STRETTI: Record<string, string> = {
  '!': '0404040404000400', '"': '1212120000000000', '$': '040F140E051E0400',
  "'": '0C04080000000000', '(': '0204080808040200', ')': '0804020202040800',
  '*': '00040E1F0E040000', '+': '0004041F04040000', ',': '0000000000040408',
  '-': '0000001F00000000', '.': '0000000000000400', '/': '0001020408100000',
  0: '0E11131519110E00', 1: '040C040404040E00', 2: '0E11010204081F00',
  3: '1F02040201110E00', 4: '02060A121F020200', 5: '1F101E0101110E00',
  6: '0608101E11110E00', 7: '1F01020408080800', 8: '0E11110E11110E00',
  9: '0E11110F01020C00', ':': '0000040000040000', ';': '0000040000040408',
  '<': '0204081008040200', '=': '00001F001F000000', '>': '0804020102040800',
  '?': '0E11010204000400',
  A: '0E11111F11111100', B: '1E11111E11111E00', C: '0E11101010110E00',
  D: '1C12111111121C00', E: '1F10101E10101F00', F: '1F10101E10101000',
  G: '0E11101311110F00', H: '1111111F11111100', I: '0E04040404040E00',
  J: '0702020202120C00', K: '1112141814121100', L: '1010101010101F00',
  O: '0E11111111110E00', P: '1E11111E10101000', Q: '0E111111110E0300',
  R: '1E11111E14121100', S: '0F10100E01011E00', T: '1F04040404040400',
  U: '1111111111110E00', V: '11111111110A0400', X: '11110A040A111100',
  Y: '1111110A04040400', Z: '1F01020408101F00',
  '[': '0E08080808080E00', '\\': '0010080402010000', ']': '0E02020202020E00',
  '^': '040A110000000000', _: '000000000000001F', '`': '0804020000000000',
  a: '00000E010F110F00', b: '1010161911111E00', c: '00000E1010110E00',
  d: '01010D1311110F00', e: '00000E111F100E00', f: '0609081C08080800',
  g: '00000F11110F010E', h: '1010161911111100', i: '04000C0404040E00',
  j: '020006020202120C', k: '1010121418141200', l: '0C04040404040E00',
  n: '0000161911111100', o: '00000E1111110E00', p: '00001E11111E1010',
  q: '00000F11110F0101', r: '0000161910101000', s: '00000E100E011E00',
  t: '08081C0808090600', u: '0000111111130D00', v: '00001111110A0400',
  x: '0000110A040A1100', y: '00001111110F010E', z: '00001F0204081F00',
  '{': '0204040804040200', '|': '0404040404040400', '}': '0804040204040800',
  à: '08040E010F110F00', è: '08040E111F100E00', é: '02040E111F100E00',
  ì: '08000C0404040E00', ò: '08040E1111110E00', ù: '0804111111130D00',
};

const LARGHI: Record<string, string> = {
  '#': '6C6CFE6CFE6C6C00', '%': '00C6CC183066C600', '&': '70D8D870DECC7600',
  '@': '7CC6DED6DEC07C00', '~': '000076DC00000000',
  M: 'C6EEFED6C6C6C600', N: 'C6E6F6DECEC6C600', W: 'C6C6C6D6FEEEC600',
  m: '0000ECFED6D6C600', w: '0000C6D6D6FE6C00',
};

// Semigrafici del C64, in un solo spessore: 8 bit per riga. Dove possibile il
// numero del glifo è il codice del C64 meno 160.
const GRAFICI: Record<number, string> = {
  0: '000000FFFF000000', 1: 'F0F0F0F0F0F0F0F0', 2: '00000000FFFFFFFF', 3: 'FFFF000000000000',
  4: '000000000000FFFF', 5: 'C0C0C0C0C0C0C0C0', 6: 'CCCC3333CCCC3333', 7: '0303030303030303',
  8: '1818181818181818', 9: 'FFFEFCF8F0E0C080', 10: 'FF7F3F1F0F070301', 11: '1818181F1F181818',
  12: '000000000F0F0F0F', 13: '1818181F1F000000', 14: '000000F8F8181818', 15: '181818FFFF181818',
  16: '0000001F1F181818', 17: '181818FFFF000000', 18: '000000FFFF181818', 19: '181818F8F8181818',
  26: '0103066C78300000', 27: '00000000F0F0F0F0', 28: '0F0F0F0F00000000', 29: '181818F8F8000000',
  30: 'F0F0F0F000000000', 31: 'F0F0F0F00F0F0F0F', 127: '00007E2424664600',
};

const ACCENTATE = 'àèéìòù';
const PRIMA_ACCENTATA = 20;

// Numero del glifo: ASCII da 32 a 126, accentate italiane da 20. I glifi da 128
// a 255 sono gli stessi, con sfondo e inchiostro scambiati.
export function codice(lettera: string): number {
  const i = ACCENTATE.indexOf(lettera);
  if (i >= 0) return PRIMA_ACCENTATA + i;
  const c = lettera.charCodeAt(0);
  return c >= 32 && c <= 126 ? c : 63;
}

const byte = (testo: string, riga: number) => parseInt(testo.slice(riga * 2, riga * 2 + 2), 16);

function allarga(cinque: number): number {
  let otto = 0;
  for (let c = 0; c < 5; c++) if (cinque & (16 >> c)) otto |= 0xc0 >> c;
  return otto;
}

// 128 glifi da 8 byte, come nella ROM a $80:4000.
export const FONT = new Uint8Array(1024);
for (const [lettera, righe] of Object.entries(STRETTI)) {
  for (let r = 0; r < 8; r++) FONT[codice(lettera) * 8 + r] = allarga(byte(righe, r));
}
for (const [lettera, righe] of Object.entries(LARGHI)) {
  for (let r = 0; r < 8; r++) FONT[codice(lettera) * 8 + r] = byte(righe, r);
}
for (const [glifo, righe] of Object.entries(GRAFICI)) {
  for (let r = 0; r < 8; r++) FONT[Number(glifo) * 8 + r] = byte(righe, r);
}

// Copia il font in RAM da 1 a 3 bit per pixel, poi la sua metà inversa. Ogni
// riga occupa 4 byte, uno per ciascun bit del colore: per scrivere con il colore
// 1 basta riempire il primo.
export function espandiFont(ram: Uint8Array, indirizzo: number): void {
  ram.fill(0, indirizzo, indirizzo + 8192);
  for (let i = 0; i < FONT.length; i++) {
    ram[indirizzo + i * 4] = FONT[i];
    ram[indirizzo + (FONT.length + i) * 4] = ~FONT[i];
  }
}

// Glifi dei codici da 160 a 255 del Kernal, come nella ROM. Da 193 a 218 ci sono
// le minuscole. I semigrafici che nel C64 cambiano solo nello spessore usano lo
// stesso glifo; le accentate stanno alla posizione che hanno in Latin-1.
const SOSTITUTI: Record<number, number> = {
  160: 32, 168: 6, 170: 7, 175: 4, 180: 5, 181: 5, 182: 7, 183: 3, 184: 3, 185: 4,
  192: 0, 219: 15, 220: 6, 221: 8, 222: 127, 223: 10, 255: 127,
};
export const GLIFI_ALTI = Uint8Array.from({ length: 96 }, (_, i) => {
  const c = 160 + i;
  const accentata = ACCENTATE.indexOf(String.fromCharCode(c));
  if (accentata >= 0) return PRIMA_ACCENTATA + accentata;
  // Da 224 a 254 si ripetono i semigrafici da 160 a 190, come nel C64.
  const base = c >= 224 && c < 255 ? c - 64 : c;
  return SOSTITUTI[base] ?? (base < 192 ? base - 160 : base - 96);
});

// Il percorso inverso, per rileggere lo schermo: codice dei glifi da 0 a 31.
export const CODICI_GRAFICI = Uint8Array.from({ length: 32 }, (_, glifo) => {
  const i = GLIFI_ALTI.indexOf(glifo);
  if (i < 0) throw new Error(`Il glifo ${glifo} non ha un codice`);
  return 160 + i;
});
