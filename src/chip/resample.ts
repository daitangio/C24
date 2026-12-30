// FIR filter that converts from the SID clock to the sample rate of the sound card.
//
// It is a cardinal sine with a Kaiser window, like the one in src/sid.c of ChronoCoders/C64
// (MIT license, see LICENSE-ChronoCoders-C64.txt): it passes up to about 14 kHz and
// attenuates by 60 dB beyond 24. Here the coefficients are computed at startup, in several
// versions shifted by a fraction of a sample: without them the distance between samples
// would wobble and high notes would have background noise.

export const TAPS = 96;
export const PHASES = 65; // the first and the last are one input sample apart
const CUTOFF = 19_000;
const BETA = 5.65;

function bessel(x: number): number {
  let sum = 1;
  let term = 1;
  for (let k = 1; term > 1e-9 * sum; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
  }
  return sum;
}

// Coefficients in phase order, TAPS for each one, from the newest sample to the oldest.
export function createFir(frequency: number): Float32Array {
  const fir = new Float32Array(TAPS * PHASES);
  const center = TAPS / 2;
  const w = (2 * Math.PI * CUTOFF) / frequency;
  for (let f = 0; f < PHASES; f++) {
    const row = fir.subarray(f * TAPS, (f + 1) * TAPS);
    for (let k = 0; k < TAPS; k++) {
      const t = k - center + 1 - f / (PHASES - 1);
      const taper = Math.max(0, 1 - (t / center) ** 2);
      row[k] = (t === 0 ? 1 : Math.sin(w * t) / (w * t)) * bessel(BETA * Math.sqrt(taper));
    }
    const total = row.reduce((s, x) => s + x, 0);
    row.forEach((x, k) => { row[k] = x / total; });
  }
  return fir;
}
