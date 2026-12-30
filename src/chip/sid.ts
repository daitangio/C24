// SID 8580: three voices, filter and audio output.
//
// TypeScript translation of src/sid.c from the ChronoCoders/C64 project, under the
// MIT license (see LICENSE-ChronoCoders-C64.txt in this folder).
//   https://github.com/ChronoCoders/C64, commit 14b5d5c0ae8adcf3217bae5da6245edf31035eb1
// That code emulates the 6581. For the 8580, these come from jsSID 0.9.1 by Mihaly Horvath
// (Hermit), see LICENSE-jsSID.txt: combined waveforms, resonance, signs of the filter
// outputs, polarity of the pulse wave and measured periods of the envelope.
//
// The digital part runs one cycle at a time. The filter is linear: the cutoff frequency
// goes from 30 Hz to 12 kHz, as in the data sheet, and the 8580 follows it well. Distortion,
// the external input and the faint sound made by writing to the volume are missing.

import { createFir, PHASES, TAPS } from './resample.ts';

// Registers of a voice and common registers.
export const SID = {
  FREQ: 0, FREQ_HIGH: 1, PULSE: 2, PULSE_HIGH: 3, CONTROL: 4, ATTACK_DECAY: 5, SUSTAIN_RELEASE: 6,
  VOICE: 7, // distance between two voices
  CUTOFF: 0x15, CUTOFF_HIGH: 0x16, RESONANCE: 0x17, VOLUME: 0x18,
  POT_X: 0x19, POT_Y: 0x1a, OSC3: 0x1b, ENV3: 0x1c,
} as const;

export const GATE = 0x01;
export const SYNC = 0x02;
export const RING = 0x04;
export const TEST = 0x08;
export const TRIANGLE = 0x10;
export const SAWTOOTH = 0x20;
export const SQUARE = 0x40;
export const NOISE = 0x80;

const LOW_PASS = 0x10; // filter outputs, in the volume register
const BAND_PASS = 0x20;
const HIGH_PASS = 0x40;
const MUTE_VOICE_3 = 0x80;

const MIN_CUTOFF = 30;
const MAX_CUTOFF = 12_000;

const PHASE_MASK = 0xffffff;
const MSB = 0x800000;
const BIT19 = 0x080000;

// Noise: 23-bit shift register. The output bits are those measured by Asger Alstrup
// Nielsen; the first value read is $FE.
const SEED = 0x7ffff8;
const NOISE_OUTPUTS = [2, 4, 7, 11, 13, 16, 20, 22];

// Envelope: cycles between two steps for each of the 16 values, and how many steps it takes
// to go down one level. The fall slows down towards the bottom, like an exponential.
export const PERIODS = [9, 32, 63, 95, 149, 220, 267, 313, 392, 977, 1954, 3126, 3907, 11720, 19532, 31251];
const STEPS = Uint8Array.from({ length: 256 }, (_, level) => {
  if (level === 0 || level > 93) return 1;
  return level > 54 ? 2 : level > 26 ? 4 : level > 14 ? 8 : level > 6 ? 16 : 30;
});
const COUNTER_MASK = 0x7fff;

const ATTACK = 0;
const DECAY = 1;
const RELEASE = 2;

// With several waveforms together, neighboring bits influence each other: each one is 1 if
// the weighted sum of the others exceeds a threshold.
function combinedWave(weight: number, distance: number, threshold: number): Uint16Array {
  return Uint16Array.from({ length: 4096 }, (_, i) => {
    let value = 0;
    for (let j = 0; j < 12; j++) {
      let level = 0;
      for (let k = 0; k < 12; k++) level += (weight / distance ** Math.abs(k - j)) * (((i >> k) & 1) - 0.5);
      if (level >= threshold) value += 2 ** j;
    }
    return value * 0.75;
  });
}
const TRIANGLE_SAW = combinedWave(0.8, 2.4, 0.64);
const SQUARE_SAW = combinedWave(1.4, 1.9, 0.68); // also square and triangle
const ALL_WAVES = combinedWave(0.8, 2.5, 0.64);

export class Voice {
  // Registers
  frequency = 0;
  pulse = 0;
  control = 0;
  attack = 0;
  decay = 0;
  sustain = 0;
  release = 0;
  // Oscillator. The source of SYNC and RING is the previous voice.
  phase = 0;
  source: Voice = this;
  noise = SEED;
  private bit19 = 0;
  private held = 0; // without a waveform the output stays at the last value
  // Envelope
  level = 0;
  counter = 0;
  private steps = 0;
  private state = RELEASE;
  private period = PERIODS[0];

  // Idle: the envelope is at zero and stays there, so many cycles can be skipped at once.
  // Not with combined noise: each of its steps depends on the phase at that moment.
  get stop(): boolean {
    const { control } = this;
    return this.level === 0 && this.state !== ATTACK && !(control & NOISE && control & 0x70);
  }

  write(register: number, value: number): void {
    switch (register) {
      case SID.FREQ: this.frequency = (this.frequency & 0xff00) | value; break;
      case SID.FREQ_HIGH: this.frequency = (this.frequency & 0xff) | (value << 8); break;
      case SID.PULSE: this.pulse = (this.pulse & 0xf00) | value; break;
      case SID.PULSE_HIGH: this.pulse = (this.pulse & 0xff) | ((value & 0xf) << 8); break;
      case SID.CONTROL: this.setControl(value); break;
      case SID.ATTACK_DECAY: this.attack = value >> 4; this.decay = value & 0xf; break;
      default: this.sustain = (value >> 4) * 17; this.release = value & 0xf;
    }
    this.choosePeriod();
  }

  private setControl(value: number): void {
    const before = this.control;
    if (before & 0xf0 && !(value & 0xf0)) this.held = this.output();
    this.control = value;
    if (~before & value & GATE) this.state = ATTACK;
    else if (before & ~value & GATE) this.state = RELEASE;
    if (value & TEST) {
      this.phase = 0;
      this.bit19 = 0;
      this.noise = SEED;
    }
  }

  // The counter does not restart when the period changes: if it is already past it, it goes
  // all the way around. This is the envelope delay that can be heard in the real chip too.
  private choosePeriod(): void {
    this.period = PERIODS[this.state === ATTACK ? this.attack : this.state === DECAY ? this.decay : this.release];
  }

  // One oscillator cycle. Returns true if the highest bit goes to 1.
  oscillate(): boolean {
    if (this.control & TEST) return false;
    const before = this.phase;
    this.phase = (before + this.frequency) & PHASE_MASK;
    return (~before & this.phase & MSB) !== 0;
  }

  // The rest of the cycle, after a possible SYNC.
  complete(): void {
    const bit19 = this.phase & BIT19;
    if (bit19 !== this.bit19) {
      this.bit19 = bit19;
      if (bit19) this.shiftNoise();
    }
    this.counter = (this.counter + 1) & COUNTER_MASK;
    if (this.counter === this.period) this.step();
  }

  private shiftNoise(): void {
    const { noise, control } = this;
    let next = ((noise << 1) | (((noise >> 22) ^ (noise >> 17)) & 1)) & 0x7fffff;
    // Together with another waveform the noise loses bits, until TEST restores it.
    if (control & NOISE && control & 0x70) {
      const other = this.wave(control & 0x70);
      NOISE_OUTPUTS.forEach((bit, j) => { if (!((other >> (4 + j)) & 1)) next &= ~(1 << bit); });
    }
    this.noise = next;
  }

  private step(): void {
    this.counter = 0;
    if (this.state === ATTACK) {
      if (this.level < 255) this.level++;
      if (this.level === 255) {
        this.state = DECAY;
        this.steps = 0;
        this.choosePeriod();
      }
      return;
    }
    if (++this.steps < STEPS[this.level]) return;
    this.steps = 0;
    // If the sustain rises above the level, the level still falls all the way to zero.
    if (this.level !== 0 && !(this.state === DECAY && this.level === this.sustain)) this.level--;
  }

  // Many cycles at once, for an idle voice without SYNC.
  skip(cycles: number): void {
    if (!(this.control & TEST) && this.frequency) {
      // Bit 19 rises once every 2^20 of phase.
      const end = this.phase + this.frequency * cycles;
      const rises = Math.floor((end + BIT19) / 0x100000) - Math.floor((this.phase + BIT19) / 0x100000);
      for (let i = 0; i < rises; i++) this.shiftNoise();
      this.phase = end % 0x1000000;
      this.bit19 = this.phase & BIT19;
    }
    const remaining = ((this.period - this.counter - 1) & COUNTER_MASK) + 1;
    this.counter = cycles < remaining ? this.counter + cycles & COUNTER_MASK : (cycles - remaining) % this.period;
    if (cycles >= remaining) this.steps = 0;
  }

  // 12-bit output.
  output(): number {
    const waveforms = this.control & 0xf0;
    if (waveforms === 0) return this.held;
    if (!(waveforms & NOISE)) return this.wave(waveforms);
    let noise = 0;
    for (let j = 0; j < 8; j++) noise |= ((this.noise >> NOISE_OUTPUTS[j]) & 1) << (4 + j);
    return waveforms === NOISE ? noise : noise & this.wave(waveforms & 0x70);
  }

  private wave(waveforms: number): number {
    const { phase } = this;
    const high = phase >> 12;
    if (waveforms === SAWTOOTH) return high;
    if (waveforms & SQUARE && high < this.pulse && !(this.control & TEST)) return 0;
    if (waveforms === SQUARE) return 0xfff;
    if (waveforms === (TRIANGLE | SAWTOOTH)) return TRIANGLE_SAW[high];
    if (waveforms === (SQUARE | SAWTOOTH)) return SQUARE_SAW[high];
    if (waveforms === (TRIANGLE | SAWTOOTH | SQUARE)) return ALL_WAVES[high];
    // RING: the highest bit of the source inverts the triangle.
    const sign = this.control & RING ? phase ^ this.source.phase : phase;
    const triangle = ((sign & MSB ? ~phase : phase) >> 11) & 0xfff;
    return waveforms === TRIANGLE ? triangle : SQUARE_SAW[triangle];
  }
}

// Three voices at maximum, at full volume and without filter, reach about 0.7.
const SCALE = 1 / 2 ** 25;
// The signal at the SID clock is averaged in groups of 4 cycles, then the FIR gives the samples.
const GROUP = 4;
const HISTORY = 128;
const SILENCE = 1e-6;

export class Sid {
  readonly voices: readonly [Voice, Voice, Voice] = [new Voice(), new Voice(), new Voice()];
  // Position of the paddles, from 0 to 255. Without paddles it reads 255.
  readonly paddle: [x: number, y: number] = [255, 255];
  // Ready samples, from -1 to 1. Whoever uses them resets "ready".
  readonly samples = new Float32Array(1 << 14);
  ready = 0;

  private readonly frequency: number;
  // Filter
  private cutoff = 0;
  private cutoffCode = 0;
  private damping = 0;
  private routing = 0;
  private volume = 0;
  private outputs = 0;
  private low = 0;
  private band = 0;
  // Audio output, off while step is 0: groups of cycles for each sample.
  private step = 0;
  private wait = 0;
  private sum = 0;
  private summed = 0;
  private readonly history = new Float32Array(HISTORY);
  private historyIndex = 0;
  private silentGroups = 0; // silent groups in a row
  private leftover = 0; // silent cycles that do not make up a group yet
  private dc = 0;
  private readonly fir: Float32Array;

  constructor(frequency: number) {
    this.frequency = frequency;
    this.fir = createFir(frequency / GROUP);
    const [a, b, c] = this.voices;
    a.source = c;
    b.source = a;
    c.source = b;
    this.reset();
  }

  reset(): void {
    for (let r = 0; r <= SID.VOLUME; r++) this.write(r, 0);
    for (const voice of this.voices) Object.assign(voice, { phase: 0, noise: SEED, level: 0, counter: 0 });
    this.low = this.band = 0;
  }

  // Samples per second to produce; 0 turns the output off, and the chip works much less.
  // It can be adjusted while playing, to follow the clock of the sound card.
  sampleAt(frequency: number): void {
    this.step = frequency ? this.frequency / GROUP / frequency : 0;
    if (!frequency) {
      this.history.fill(0);
      this.ready = this.sum = this.summed = this.wait = this.dc = this.low = this.band = 0;
      this.silentGroups = HISTORY;
    }
  }

  read(register: number): number {
    switch (register) {
      case SID.POT_X: return this.paddle[0];
      case SID.POT_Y: return this.paddle[1];
      case SID.OSC3: return this.voices[2].output() >> 4;
      case SID.ENV3: return this.voices[2].level;
      default: return 0; // the others are write-only
    }
  }

  write(register: number, value: number): void {
    if (register < SID.CUTOFF) this.voices[Math.floor(register / SID.VOICE)].write(register % SID.VOICE, value);
    else if (register === SID.CUTOFF) this.setCutoff((this.cutoffCode & 0x7f8) | (value & 7));
    else if (register === SID.CUTOFF_HIGH) this.setCutoff((this.cutoffCode & 7) | (value << 3));
    else if (register === SID.RESONANCE) {
      this.routing = value & 7;
      this.damping = 2 ** ((4 - (value >> 4)) / 8);
    } else if (register === SID.VOLUME) {
      this.volume = value & 0xf;
      this.outputs = value & 0xf0;
    }
  }

  private setCutoff(code: number): void {
    this.cutoffCode = code;
    this.cutoff = 2 * Math.sin((Math.PI * this.cutoffHertz) / this.frequency);
  }

  get cutoffHertz(): number {
    return MIN_CUTOFF + ((MAX_CUTOFF - MIN_CUTOFF) * this.cutoffCode) / 2047;
  }

  advance(cycles: number): void {
    const [a, b, c] = this.voices;
    if (a.stop && b.stop && c.stop && !((a.control | b.control | c.control) & SYNC)
      && (!this.step || this.quiet)) {
      for (const voice of this.voices) voice.skip(cycles);
      if (this.step) this.skipSamples(cycles);
      return;
    }
    const playing = this.step !== 0;
    for (; cycles > 0; cycles--) {
      const aRises = a.oscillate();
      const bRises = b.oscillate();
      const cRises = c.oscillate();
      if (cRises && a.control & SYNC) a.phase = 0;
      if (aRises && b.control & SYNC) b.phase = 0;
      if (bRises && c.control & SYNC) c.phase = 0;
      a.complete();
      b.complete();
      c.complete();
      if (!playing) continue;
      this.sum += this.mix(a, b, c);
      if (++this.summed === GROUP) this.enqueue();
    }
  }

  // One filter cycle: two integrators in a loop, as in the chip. The low-pass and high-pass
  // outputs are inverted with respect to the input, the band-pass one is not.
  private mix(a: Voice, b: Voice, c: Voice): number {
    const { routing, outputs } = this;
    const sa = a.level && (a.output() - 2048) * a.level;
    const sb = b.level && (b.output() - 2048) * b.level;
    const sc = c.level && (c.output() - 2048) * c.level;
    let input = 0;
    let direct = 0;
    if (routing & 1) input += sa; else direct += sa;
    if (routing & 2) input += sb; else direct += sb;
    if (routing & 4) input += sc; else if (!(outputs & MUTE_VOICE_3)) direct += sc;
    const high = input + this.band * this.damping + this.low;
    this.band -= high * this.cutoff;
    this.low += this.band * this.cutoff;
    if (outputs & HIGH_PASS) direct -= high;
    if (outputs & BAND_PASS) direct -= this.band;
    if (outputs & LOW_PASS) direct += this.low;
    return direct * this.volume;
  }

  private get quiet(): boolean {
    return this.silentGroups >= HISTORY && this.summed === 0 && Math.abs(this.dc) < SILENCE;
  }

  private enqueue(): void {
    const value = this.sum * (SCALE / GROUP);
    this.sum = this.summed = 0;
    if (Math.abs(value) < SILENCE && Math.abs(this.low) + Math.abs(this.band) < 1) {
      this.silentGroups++;
      if (this.silentGroups === HISTORY) this.low = this.band = 0;
    } else this.silentGroups = 0;
    this.history[this.historyIndex] = value;
    this.historyIndex = (this.historyIndex + 1) % HISTORY;
    if (--this.wait > 0) return;
    // "wait" is now between -1 and 0: it tells how long before the last group the sample falls.
    const { history, fir, historyIndex } = this;
    let sample = 0;
    let i = Math.round(-this.wait * (PHASES - 1)) * TAPS;
    for (let k = 1; k <= TAPS; k++) sample += fir[i++] * history[(historyIndex - k) & (HISTORY - 1)];
    this.wait += this.step;
    // Removes the DC component, like the output capacitor.
    this.dc += (sample - this.dc) / 2048;
    this.emit(Math.max(-1, Math.min(1, sample - this.dc)));
  }

  private emit(sample: number): void {
    if (this.ready < this.samples.length) this.samples[this.ready++] = sample;
  }

  private skipSamples(cycles: number): void {
    this.leftover += cycles;
    for (; this.leftover >= GROUP; this.leftover -= GROUP) {
      if (--this.wait > 0) continue;
      this.wait += this.step;
      this.emit(0);
    }
  }
}
