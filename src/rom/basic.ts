// Le parti del BASIC che servono da fuori: jump table per le cartucce e memoria.
//
// Come per il Kernal, da qui nascono sia le costanti dell'assembly
// (rom/dati/basic.inc) sia quelle usate dai test. Una voce nuova va in fondo.

// 16 voci da 4 byte all'inizio della ROM, da chiamare con JSL. Le prime due servono al
// Kernal per l'avvio a freddo e a caldo.
export const JUMP_TABLE_BASIC = 0x800000;
export const VOCI_BASIC = [
  'COLD', 'WARM', 'EXTEND', 'CHRGET', 'CHRGOT', 'FRMEVL', 'FRMNUM', 'GETBYT',
  'GETADR', 'SYNCHR', 'PTRGET', 'GETSTR', 'PUTNUM', 'PUTSTR', 'ERROR',
] as const;
export type VoceBasic = typeof VOCI_BASIC[number];
export const indirizzoVoceBasic = (voce: VoceBasic): number => JUMP_TABLE_BASIC + VOCI_BASIC.indexOf(voce) * 4;

// Il programma sta in un banco, variabili e stringhe in un altro. Il terzo serve solo
// durante la pulizia delle stringhe e RENUMBER, e il suo contenuto si perde.
export const MEMORIA_BASIC = {
  PROGRAMMA: 0x020801,
  FINE_PROGRAMMA: 0x02fff0,
  VARIABILI: 0x030c00,
  FINE_STRINGHE: 0x03ffff,
  LAVORO: 0x0f0000,
} as const;
