// Filtro FIR per passare dal clock del SID alla frequenza della scheda audio.
//
// È un seno cardinale con finestra di Kaiser, come quello di src/sid.c di
// ChronoCoders/C64 (licenza MIT, vedi LICENZA-ChronoCoders-C64.txt): passa fino a circa
// 14 kHz e attenua di 60 dB oltre i 24. Qui i coefficienti si calcolano all'avvio, in più
// versioni spostate di una frazione di campione: senza, la distanza tra i campioni
// oscillerebbe e le note acute avrebbero un rumore di fondo.

export const PRESE = 96;
export const FASI = 65; // la prima e l'ultima distano un campione d'ingresso
const TAGLIO = 19_000;
const BETA = 5.65;

function bessel(x: number): number {
  let somma = 1;
  let termine = 1;
  for (let k = 1; termine > 1e-9 * somma; k++) {
    termine *= (x / (2 * k)) ** 2;
    somma += termine;
  }
  return somma;
}

// Coefficienti in ordine di fase, PRESE per ognuna, dal campione più recente al più vecchio.
export function creaFir(frequenza: number): Float32Array {
  const fir = new Float32Array(PRESE * FASI);
  const centro = PRESE / 2;
  const w = (2 * Math.PI * TAGLIO) / frequenza;
  for (let f = 0; f < FASI; f++) {
    const riga = fir.subarray(f * PRESE, (f + 1) * PRESE);
    for (let k = 0; k < PRESE; k++) {
      const t = k - centro + 1 - f / (FASI - 1);
      const finestra = Math.max(0, 1 - (t / centro) ** 2);
      riga[k] = (t === 0 ? 1 : Math.sin(w * t) / (w * t)) * bessel(BETA * Math.sqrt(finestra));
    }
    const totale = riga.reduce((s, x) => s + x, 0);
    riga.forEach((x, k) => { riga[k] = x / totale; });
  }
  return fir;
}
