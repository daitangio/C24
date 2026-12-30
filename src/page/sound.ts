// Plays the two SIDs with the Web Audio API.
//
// On every update of the page the samples just computed become a small chunk of audio, queued
// exactly after the previous one. The computer follows the pace of the screen and the sound
// card its own: to keep the queue always the same length the SIDs give a few more or fewer
// samples, with a pitch deviation that cannot be heard.

import type { Sid } from '../chip/sid.ts';

type Pair = readonly [Sid, Sid];

const QUEUE = 0.08;        // seconds of audio ready, against page stutters
const MAX_QUEUE = 0.25;
const MAX_DEVIATION = 0.004;     // 7 hundredths of a semitone

export interface Sound {
  enabled: boolean;
  mono: boolean;
  // To be called before running the frames, telling whether they should be heard.
  prepare(sid: Pair, audible: boolean): void;
  // And right after.
  send(sid: Pair): void;
}

export function createSound(): Sound {
  let context: AudioContext | null = null;
  let next = 0; // sample of the sound card where the next chunk starts

  // Browsers start audio only after a gesture by whoever is looking at the page.
  function unlock(): void {
    if (!context) {
      // On iPhones the sound of a page otherwise follows the silent switch.
      const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
      if (audioSession) audioSession.type = 'playback';
      context = new AudioContext();
    }
    if (context.state !== 'running') context.resume().catch(() => {});
  }
  for (const gesture of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(gesture, unlock, { capture: true });

  const sound: Sound = {
    enabled: true,
    mono: false,

    prepare(sid, audible) {
      const playing = audible && sound.enabled && context?.state === 'running';
      let frequency = 0;
      if (playing && context) {
        const queue = next / context.sampleRate - context.currentTime;
        frequency = context.sampleRate * (1 + Math.max(-MAX_DEVIATION, Math.min(MAX_DEVIATION, (QUEUE - queue) * 0.1)));
      }
      for (const s of sid) {
        s.sampleAt(frequency);
        s.ready = 0;
      }
    },

    send([left, right]) {
      const n = Math.min(left.ready, right.ready);
      if (!context || !n) return;
      const { sampleRate, currentTime, destination } = context;
      const now = Math.ceil(currentTime * sampleRate);
      if (next <= now) next = now + Math.round(QUEUE * sampleRate);
      if (next > now + MAX_QUEUE * sampleRate) return;
      const chunk = context.createBuffer(2, n, sampleRate);
      const [a, b] = [left.samples.subarray(0, n), right.samples.subarray(0, n)];
      if (sound.mono) for (let i = 0; i < n; i++) a[i] = b[i] = (a[i] + b[i]) / 2;
      chunk.copyToChannel(a, 0);
      chunk.copyToChannel(b, 1);
      const source = context.createBufferSource();
      source.buffer = chunk;
      source.connect(destination);
      source.start(next / sampleRate);
      next += n;
    },
  };
  return sound;
}
