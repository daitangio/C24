// Fa suonare i due SID con la Web Audio API.
//
// A ogni aggiornamento della pagina i campioni appena calcolati diventano un pezzetto di
// audio, messo in coda esattamente dopo il precedente. Il computer va al passo dello
// schermo e la scheda audio al suo: per tenere la coda sempre uguale i SID danno qualche
// campione in più o in meno, con uno scarto di intonazione che non si sente.

import type { Sid } from '../chip/sid.ts';

type Coppia = readonly [Sid, Sid];

const CODA = 0.08;        // secondi di audio pronti, contro gli scatti della pagina
const CODA_MASSIMA = 0.25;
const SCARTO = 0.004;     // 7 centesimi di semitono

export interface Suono {
  acceso: boolean;
  mono: boolean;
  // Da chiamare prima di eseguire i quadri, dicendo se si devono sentire.
  prepara(sid: Coppia, serve: boolean): void;
  // E subito dopo.
  invia(sid: Coppia): void;
}

export function creaSuono(): Suono {
  let contesto: AudioContext | null = null;
  let prossimo = 0; // campione della scheda audio da cui parte il prossimo pezzetto

  // I browser fanno partire l'audio solo dopo un gesto di chi guarda la pagina.
  function sblocca(): void {
    if (!contesto) {
      // Sugli iPhone il suono di una pagina segue altrimenti l'interruttore del silenzioso.
      const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
      if (audioSession) audioSession.type = 'playback';
      contesto = new AudioContext();
    }
    if (contesto.state !== 'running') contesto.resume().catch(() => {});
  }
  for (const gesto of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(gesto, sblocca, { capture: true });

  const suono: Suono = {
    acceso: true,
    mono: false,

    prepara(sid, serve) {
      const suona = serve && suono.acceso && contesto?.state === 'running';
      let frequenza = 0;
      if (suona && contesto) {
        const coda = prossimo / contesto.sampleRate - contesto.currentTime;
        frequenza = contesto.sampleRate * (1 + Math.max(-SCARTO, Math.min(SCARTO, (CODA - coda) * 0.1)));
      }
      for (const s of sid) {
        s.campionaA(frequenza);
        s.pronti = 0;
      }
    },

    invia([sinistro, destro]) {
      const n = Math.min(sinistro.pronti, destro.pronti);
      if (!contesto || !n) return;
      const { sampleRate, currentTime, destination } = contesto;
      const adesso = Math.ceil(currentTime * sampleRate);
      if (prossimo <= adesso) prossimo = adesso + Math.round(CODA * sampleRate);
      if (prossimo > adesso + CODA_MASSIMA * sampleRate) return;
      const pezzo = contesto.createBuffer(2, n, sampleRate);
      const [a, b] = [sinistro.campioni.subarray(0, n), destro.campioni.subarray(0, n)];
      if (suono.mono) for (let i = 0; i < n; i++) a[i] = b[i] = (a[i] + b[i]) / 2;
      pezzo.copyToChannel(a, 0);
      pezzo.copyToChannel(b, 1);
      const sorgente = contesto.createBufferSource();
      sorgente.buffer = pezzo;
      sorgente.connect(destination);
      sorgente.start(prossimo / sampleRate);
      prossimo += n;
    },
  };
  return suono;
}
