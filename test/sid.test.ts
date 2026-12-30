// SID tests. Many cases and expected values come from test/sid_test.c of
// ChronoCoders/C64 (MIT license, see src/chip/LICENSE-ChronoCoders-C64.txt).

import test from 'node:test';
import assert from 'node:assert/strict';
import { GATE, PERIODS, SQUARE, RING, NOISE, SAWTOOTH, SID, SYNC, Sid, TEST, TRIANGLE } from '../src/chip/sid.ts';
import { createFir, PHASES, TAPS } from '../src/chip/resample.ts';
import { C24 } from '../src/machine/c24.ts';
import { position } from '../src/machine/keyboard.ts';
import { ROM } from '../src/rom/rom.ts';
import { Terminal } from '../tools/basic.ts';

const CLOCK = 1_022_727;
const AUDIO = 48_000;
const next = () => new Sid(CLOCK);

function setUp(s: Sid, entry: number, { hertz = 0, control = 0, ac = 0, sr = 0xf0, pulse = 0x800 }): void {
  const frequency = Math.round((hertz * 2 ** 24) / CLOCK);
  const r = entry * SID.VOICE;
  s.write(r + SID.FREQ, frequency & 0xff);
  s.write(r + SID.FREQ_HIGH, frequency >> 8);
  s.write(r + SID.PULSE, pulse & 0xff);
  s.write(r + SID.PULSE_HIGH, pulse >> 8);
  s.write(r + SID.ATTACK_DECAY, ac);
  s.write(r + SID.SUSTAIN_RELEASE, sr);
  s.write(r + SID.CONTROL, control);
}

function sample(s: Sid, seconds: number): Float32Array {
  const samples = new Float32Array(Math.ceil(seconds * AUDIO) + 1000);
  let n = 0;
  for (let stays = Math.round(seconds * CLOCK); stays > 0; stays -= 17_045) {
    s.advance(Math.min(stays, 17_045));
    samples.set(s.samples.subarray(0, s.ready), n);
    n += s.ready;
    s.ready = 0;
  }
  return samples.subarray(0, n);
}

// Amplitude of a frequency in the last 16,384 samples, with a Hann window.
function amplitude(x: Float32Array, hertz: number): number {
  const N = 16_384;
  let re = 0;
  let im = 0;
  for (let i = 0; i < N; i++) {
    const v = x[x.length - N + i] * (1 - Math.cos((2 * Math.PI * i) / N));
    const angle = (2 * Math.PI * hertz * i) / AUDIO;
    re += v * Math.cos(angle);
    im += v * Math.sin(angle);
  }
  return (2 * Math.hypot(re, im)) / N;
}
const decibel = (a: number, b: number) => 20 * Math.log10(a / b);
const near = (a: number, b: number, tolerance: number, what: string) => assert.ok(Math.abs(a - b) <= tolerance, `${what}: ${a}, expected ${b}`);

test('noise: the first value is $FE and stays so after the first step', () => {
  const s = next();
  setUp(s, 2, { control: NOISE });
  assert.equal(s.read(SID.OSC3), 0xfe);
  s.write(2 * SID.VOICE + SID.FREQ_HIGH, 0x80);
  s.advance(16);
  assert.equal(s.read(SID.OSC3), 0xfe);
  const seen = new Set<number>();
  for (let i = 0; i < 4000; i++) { s.advance(32); seen.add(s.read(SID.OSC3)); }
  assert.ok(seen.size > 250, 'then it takes almost all values');
});

test('noise: only together with another waveform does it lose bits, and TEST restores it', () => {
  const after = (control: number) => {
    const s = next();
    s.write(SID.FREQ_HIGH, 0x80);
    s.write(SID.CONTROL, control);
    s.advance(8192);
    return s;
  };
  const alone = after(NOISE).voices[0].noise;
  assert.equal(after(SAWTOOTH).voices[0].noise, alone);
  const mixed = after(NOISE | SAWTOOTH);
  assert.notEqual(mixed.voices[0].noise, alone);
  // A single step: output bits are cleared where the other waveform is 0, the others are not.
  const step = (control: number) => {
    const s = next();
    s.write(SID.CONTROL, control);
    s.voices[0].noise = 0x7fffff;
    s.voices[0].phase = 0xa7ffff;
    s.write(SID.FREQ, 1);
    s.advance(1); // bit 19 goes to 1 and the sawtooth is $A80
    return s.voices[0].output() >> 4;
  };
  assert.deepEqual([step(NOISE), step(NOISE | SAWTOOTH)], [0xff, 0xa8]);
  mixed.write(SID.CONTROL, TEST);
  assert.equal(mixed.voices[0].noise, 0x7ffff8);
});

test('simple waveforms', () => {
  const s = next();
  const [entry] = s.voices;
  const outputs = (control: number, phases: number[]) => {
    s.write(SID.CONTROL, control);
    return phases.map((phase) => { entry.phase = phase; return entry.output(); });
  };
  assert.deepEqual(outputs(SAWTOOTH, [0, 0x800000, 0xabcdef]), [0, 0x800, 0xabc]);
  assert.deepEqual(outputs(TRIANGLE, [0, 0x800000, 0xabcdef]), [0, 0xfff, 0xa86]);
  s.write(SID.PULSE_HIGH, 0xf8); // only the 4 low bits count
  assert.deepEqual(outputs(SQUARE, [0, 0x7fffff, 0x800000]), [0, 0, 0xfff]);
  assert.deepEqual(outputs(SQUARE | TEST, [0x400000]), [0xfff], 'TEST keeps the square wave high');
  s.write(SID.PULSE_HIGH, 0);
  assert.deepEqual(outputs(SQUARE, [0, 0xffffff]), [0xfff, 0xfff], 'with pulse 0 it never changes');
  outputs(SAWTOOTH, [0x123456]);
  assert.deepEqual(outputs(0, [0xffffff]), [0x123], 'without a waveform the last value remains');
});

test('combined waveforms: weaker than the simple ones, but not silent', () => {
  const s = next();
  const [entry] = s.voices;
  s.write(SID.PULSE_HIGH, 8);
  for (const waveforms of [TRIANGLE | SAWTOOTH, SQUARE | SAWTOOTH, SQUARE | TRIANGLE, SQUARE | TRIANGLE | SAWTOOTH]) {
    s.write(SID.CONTROL, waveforms);
    const values = Array.from({ length: 4096 }, (_, i) => { entry.phase = i << 12; return entry.output(); });
    const maximum = Math.max(...values);
    assert.ok(maximum > 0x400 && maximum < 0xc00, `${waveforms}: maximum ${maximum}`);
    if (waveforms & SQUARE) assert.ok(values.slice(0, 2048).every((v) => v === 0), 'the low square wave zeroes everything');
  }
});

test('RING and SYNC use the previous voice', () => {
  const s = next();
  const [a, b, c] = s.voices;
  s.write(SID.CONTROL, TRIANGLE | RING);
  a.phase = 0x100000;
  const before = a.output();
  b.phase = 0x800000;
  assert.equal(a.output(), before);
  c.phase = 0x800000;
  assert.equal(a.output(), 0xfff - before);

  s.write(SID.CONTROL, SAWTOOTH | SYNC);
  s.write(SID.FREQ, 1);
  s.write(2 * SID.VOICE + SID.FREQ, 1);
  c.phase = 0x7ffffe;
  a.phase = 0x400000;
  s.advance(1);
  assert.equal(a.phase, 0x400001);
  s.advance(1);
  assert.equal(a.phase, 0, 'it restarts when the high bit of voice 3 rises');
});

test('envelope: attack and decay times', () => {
  const s = next();
  const [entry] = s.voices;
  setUp(s, 0, { control: SAWTOOTH | GATE, sr: 0 });
  s.advance(255 * PERIODS[0] - 1);
  assert.ok(entry.level < 255);
  s.advance(1);
  assert.equal(entry.level, 255);
  let cycles = 0;
  while (entry.level > 0 && cycles < 20_000) { s.advance(1); cycles++; }
  assert.equal(cycles, 756 * PERIODS[0], 'the fall lasts three times the rise');
});

test('envelope: sustain and release', () => {
  for (const sustain of [0, 8, 15]) {
    const s = next();
    setUp(s, 0, { control: SAWTOOTH | GATE, sr: sustain << 4 });
    s.advance(10_000);
    assert.equal(s.voices[0].level, sustain * 17);
    s.write(SID.CONTROL, SAWTOOTH);
    s.advance(10_000);
    assert.equal(s.voices[0].level, 0);
  }
  const s = next();
  setUp(s, 2, { control: SAWTOOTH | GATE, sr: 0x80 });
  s.advance(10_000);
  assert.equal(s.read(SID.ENV3), 136);
  s.write(2 * SID.VOICE + SID.SUSTAIN_RELEASE, 0xf0);
  s.advance(10_000);
  assert.equal(s.read(SID.ENV3), 0, 'raising the sustain does not raise the level again');
});

test('envelope: a counter already past the new period goes all the way around', () => {
  for (const past of [0, 1, 291]) {
    const s = next();
    const [entry] = s.voices;
    setUp(s, 0, { control: SAWTOOTH | GATE, ac: 0xf0 });
    while (entry.counter !== PERIODS[0] + past) s.advance(1);
    s.write(SID.ATTACK_DECAY, 0);
    let cycles = 0;
    while (entry.level === 0) { s.advance(1); cycles++; }
    assert.equal(cycles, 0x8000 - past);
  }
});

test('idle voices advance in one go, with the same result', () => {
  let seed = 3;
  const testCase = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
  const [together, oneByOne] = [next(), next()];
  const state = (s: Sid) => s.voices.map((v) => [v.phase, v.noise, v.level, v.counter, v.output()]);
  for (let i = 0; i < 400; i++) {
    const register = testCase(21);
    // Short attack and release, so that the voices often go idle.
    const value = register % 7 >= 5 ? testCase(256) & 0x33 : register % 7 === 4 && testCase(4) ? testCase(16) << 4 : testCase(256);
    for (const s of [together, oneByOne]) s.write(register, value);
    const cycles = 1 + testCase(40_000);
    together.advance(cycles);
    for (let k = 0; k < cycles; k++) oneByOne.advance(1);
    assert.deepEqual(state(together), state(oneByOne), `step ${i}`);
  }
});

test('control registers cannot be read; missing paddles give 255', () => {
  const s = next();
  for (let r = 0; r <= SID.VOLUME; r++) s.write(r, 0xff);
  for (let r = 0; r <= SID.VOLUME; r++) assert.equal(s.read(r), 0);
  assert.deepEqual([s.read(SID.POT_X), s.read(SID.POT_Y)], [255, 255]);
  s.paddle[1] = 40;
  assert.equal(s.read(SID.POT_Y), 40);
});

test('audio: number of samples, pitch, harmonics and volume', () => {
  const playing = (volume: number, control = TRIANGLE) => {
    const s = next();
    s.sampleAt(AUDIO);
    s.write(SID.VOLUME, volume);
    setUp(s, 0, { hertz: 1000, control: control | GATE });
    return sample(s, 0.6);
  };
  const x = playing(15);
  near(x.length, 0.6 * AUDIO, 2, 'samples');
  const fundamental = amplitude(x, 1000);
  near(fundamental, 0.189, 0.002, 'amplitude');
  near(decibel(amplitude(x, 3000), fundamental), -19.1, 0.2, 'third harmonic of the triangle');
  for (const hertz of [440, 1500, 7777, 17_368]) assert.ok(decibel(amplitude(x, hertz), fundamental) < -80, `noise at ${hertz} Hz`);
  near(amplitude(playing(5), 1000) / fundamental, 1 / 3, 0.001, 'volume 5 out of 15');
  assert.ok(playing(0).every((v) => v === 0));
  const square = playing(15, SQUARE);
  assert.ok(decibel(amplitude(square, 2000), amplitude(square, 1000)) < -60, 'a 50% square wave has no even harmonics');
});

test('filter: cutoff frequency, outputs, resonance and voice 3 muted', () => {
  const HERTZ = 2000;
  const level = (code: number, outputs: number, resonance = 0, entry = 0) => {
    const s = next();
    s.sampleAt(AUDIO);
    s.write(SID.CUTOFF, code & 7);
    s.write(SID.CUTOFF_HIGH, code >> 3);
    s.write(SID.RESONANCE, (resonance << 4) | (outputs & 0x70 ? 1 << entry : 0));
    s.write(SID.VOLUME, outputs | 15);
    setUp(s, entry, { hertz: HERTZ, control: TRIANGLE | GATE });
    return amplitude(sample(s, 0.5), HERTZ);
  };
  const s = next();
  assert.equal(s.cutoffHertz, 30);
  s.write(SID.CUTOFF, 0xff);
  s.write(SID.CUTOFF_HIGH, 0xff);
  assert.equal(s.cutoffHertz, 12_000);

  const direct = level(0, 0);
  const code = Math.round(((HERTZ - 30) / 11_970) * 2047);
  const [LOW_PASS, BAND_PASS, HIGH_PASS] = [0x10, 0x20, 0x40];
  for (const [name, outputs] of [['low', LOW_PASS], ['band', BAND_PASS], ['high', HIGH_PASS]] as const) {
    near(decibel(level(code, outputs), direct), -3, 0.3, `pass ${name} at the cutoff`);
  }
  near(decibel(level(2047, LOW_PASS), direct), 0, 0.2, 'low-pass fully open');
  near(decibel(level(code >> 2, LOW_PASS), direct), -24, 1.5, 'two octaves above the cutoff');
  near(decibel(level(2047, HIGH_PASS), direct), -31, 1.5, 'high-pass below the cutoff');
  assert.ok(decibel(level(code, LOW_PASS | HIGH_PASS), direct) < -30, 'low and high together: at that frequency they cancel out');
  near(decibel(level(code, LOW_PASS, 15), direct), 8.3, 0.4, 'maximum resonance');
  assert.equal(level(0, 0x80, 0, 2), 0);
  assert.ok(level(0, 0x80, 0, 1) > 0.1);
});

test('audio: true silence after a note, and resuming', () => {
  const s = next();
  s.sampleAt(AUDIO);
  s.write(SID.VOLUME, 15);
  setUp(s, 0, { hertz: 500, control: SAWTOOTH | GATE });
  assert.ok(sample(s, 0.1).some((v) => Math.abs(v) > 0.1));
  s.write(SID.CONTROL, SAWTOOTH);
  const queue = sample(s, 2);
  assert.ok(queue.slice(-AUDIO / 2).every((v) => v === 0));
  near(queue.length, 2 * AUDIO, 2, 'samples even in silence');
  s.write(SID.CONTROL, SAWTOOTH | GATE);
  assert.ok(sample(s, 0.1).some((v) => Math.abs(v) > 0.1));
  s.sampleAt(0);
  s.advance(100_000);
  assert.equal(s.ready, 0);
});

test('multi-byte registers: each part changes only its own bits', () => {
  const s = next();
  const [, entry] = s.voices;
  const write = (r: number, v: number) => s.write(SID.VOICE + r, v);
  write(SID.FREQ, 0x34);
  write(SID.FREQ_HIGH, 0x12);
  assert.equal(entry.frequency, 0x1234);
  write(SID.FREQ, 0xcd);
  write(SID.FREQ_HIGH, 0xab);
  assert.equal(entry.frequency, 0xabcd);
  write(SID.PULSE_HIGH, 0xf5);
  write(SID.PULSE, 0x67);
  assert.equal(entry.pulse, 0x567);
  write(SID.PULSE, 0x01);
  write(SID.PULSE_HIGH, 0x02);
  assert.equal(entry.pulse, 0x201);
  assert.deepEqual([s.voices[0].frequency, s.voices[2].frequency], [0, 0]);
  // The cutoff has 11 bits, the three lowest in the first register.
  const code = () => Math.round(((s.cutoffHertz - 30) / 11_970) * 2047);
  s.write(SID.CUTOFF, 0xfd);
  assert.equal(code(), 5);
  s.write(SID.CUTOFF_HIGH, 0x81);
  assert.equal(code(), 0x81 * 8 + 5);
  s.write(SID.CUTOFF, 0x02);
  assert.equal(code(), 0x81 * 8 + 2);
  s.write(SID.CUTOFF_HIGH, 0);
  assert.equal(code(), 2);
});

test('TEST stops the voice at phase zero, without firing the SYNC of another', () => {
  const s = next();
  const [a, b] = s.voices;
  s.write(SID.FREQ_HIGH, 0x80);
  s.write(SID.VOICE + SID.FREQ, 1);
  s.write(SID.VOICE + SID.CONTROL, SAWTOOTH | SYNC);
  s.advance(100);
  s.write(SID.CONTROL, SAWTOOTH | TEST);
  b.phase = 0x1000;
  s.advance(1000);
  assert.deepEqual([a.phase, b.phase], [0, 0x1000 + 1000]);
  s.write(SID.CONTROL, SAWTOOTH);
  s.advance(1);
  assert.equal(a.phase, 0x8000);
});

test('noise together with another waveform: the bits that are 1 in both remain', () => {
  const s = next();
  const [entry] = s.voices;
  const output = (control: number) => { s.write(SID.CONTROL, control); return entry.output(); };
  entry.phase = 0xabcdef;
  const [noise, sawtooth] = [output(NOISE), output(SAWTOOTH)];
  assert.equal(output(NOISE | SAWTOOTH), noise & sawtooth);
  assert.ok((noise & sawtooth) !== noise && (noise & sawtooth) !== sawtooth);
});

test('voice 3 is removed from the direct output, not from the filter', () => {
  const peak = (routing: number, volume: number, entry: number) => {
    const s = next();
    s.sampleAt(AUDIO);
    s.write(SID.CUTOFF_HIGH, 0xff);
    s.write(SID.RESONANCE, routing);
    s.write(SID.VOLUME, volume);
    setUp(s, entry, { hertz: 500, control: TRIANGLE | GATE });
    return sample(s, 0.1).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  };
  const [MUTED, LOW_PASS] = [0x80, 0x10];
  assert.ok(peak(0, 15, 2) > 0.2);
  assert.equal(peak(0, 15 | MUTED, 2), 0);
  assert.ok(peak(4, 15 | MUTED | LOW_PASS, 2) > 0.2, 'through the filter it can be heard');
  assert.equal(peak(4, 15, 2), 0, 'in the filter without selected outputs it cannot be heard');
  assert.ok(peak(3, 15, 2) > 0.2, 'bit 2 concerns only voice 3');
  assert.equal(peak(2, 15, 1), 0);
});

test('the output stays between -1 and 1 and has no DC component', () => {
  const s = next();
  s.sampleAt(AUDIO);
  s.write(SID.CUTOFF_HIGH, 0x20);
  s.write(SID.RESONANCE, 0xf7);
  s.write(SID.VOLUME, 0x7f);
  for (const entry of [0, 1, 2]) setUp(s, entry, { hertz: 1500 + entry, control: SQUARE | GATE });
  const loud = sample(s, 1);
  const extremes = [Math.min(...loud.slice(1000)), Math.max(...loud.slice(1000))];
  assert.deepEqual(extremes, [-1, 1], 'with resonance at maximum the signal clips');

  // A narrow pulse stays almost always on the same side: without the capacitor it would
  // have a high mean.
  const pulse = next();
  pulse.sampleAt(AUDIO);
  pulse.write(SID.VOLUME, 15);
  setUp(pulse, 0, { hertz: 480, control: SQUARE | GATE, pulse: 0x199 });
  const x = sample(pulse, 1).slice(-AUDIO / 2);
  assert.ok(Math.max(...x.map(Math.abs)) > 0.2);
  near(x.reduce((sum, v) => sum + v, 0) / x.length, 0, 0.002, 'mean');
});

test('the resampling filter passes the audible frequencies and stops the others', () => {
  const input = CLOCK / 4;
  const fir = createFir(input);
  assert.equal(fir.length, TAPS * PHASES);
  for (const phase of [0, 17, PHASES - 1]) {
    const row = fir.subarray(phase * TAPS, (phase + 1) * TAPS);
    const gain = (hertz: number) => {
      let re = 0;
      let im = 0;
      row.forEach((x, k) => {
        re += x * Math.cos((2 * Math.PI * hertz * k) / input);
        im += x * Math.sin((2 * Math.PI * hertz * k) / input);
      });
      return 20 * Math.log10(Math.hypot(re, im));
    };
    near(gain(0), 0, 0.001, 'DC');
    for (const hertz of [1000, 8000, 13_000]) near(gain(hertz), 0, 0.1, `${hertz} Hz`);
    for (const hertz of [25_000, 40_000, 90_000]) assert.ok(gain(hertz) < -55, `${hertz} Hz: ${gain(hertz)}`);
  }
  // The last phase is the first one shifted by a whole sample.
  for (let k = 1; k < TAPS; k++) near(fir[(PHASES - 1) * TAPS + k], fir[k - 1], 1e-6, `coefficient ${k}`);
});

test('the two SIDs on the bus: $D400 on the left, $D420 on the right, silent at power-on', () => {
  const m = new C24({ rom: ROM });
  for (const s of m.sid) s.write(SID.VOLUME, 15);
  for (let i = 0; i < 12; i++) m.runFrame();
  const sounds = () => {
    m.runFrame(); // the tail of the previous sound
    for (const s of m.sid) s.ready = 0;
    for (let i = 0; i < 6; i++) m.runFrame();
    return m.sid.map((s) => s.samples.subarray(0, s.ready).some((v) => Math.abs(v) > 0.05));
  };
  for (const s of m.sid) {
    s.sampleAt(AUDIO);
    setUp(s, 0, { hertz: 440, control: SAWTOOTH | GATE });
  }
  assert.deepEqual(sounds(), [false, false], 'the Kernal has cleared the volume');
  m.write(0xd418, 15);
  assert.deepEqual(sounds(), [true, false]);
  m.write(0xd418, 0);
  m.write(0xd438, 15);
  assert.deepEqual(sounds(), [false, true]);
  near(m.sid[0].ready, (6 * AUDIO) / 60.05, 2, 'samples in 6 frames');
  assert.equal(m.read(0xd43b), 0);
  m.write(0xd432, NOISE);
  assert.equal(m.read(0xd43b), 0xfe, 'OSC3 of the second');
  assert.equal(m.read(0xd41b), 0);
});

test('from BASIC: a note with POKE, the envelope with PEEK and RUN/STOP with RESTORE', () => {
  for (const standard of ['NTSC', 'PAL'] as const) {
    const t = new Terminal({ standard });
    t.typeText('S=54272:POKE S+24,15:POKE S+19,0:POKE S+20,240:POKE S+14,154:POKE S+15,28:POKE S+18,33');
    assert.match(t.typeText('PRINT PEEK(S+28)'), / 255 /);
    const [sid] = t.m.sid;
    const clock = standard === 'NTSC' ? 28_636_364 / 28 : 28_375_160 / 29;
    sid.sampleAt(AUDIO);
    let x: number[] = [];
    for (let i = 0; i < 40; i++) { t.m.runFrame(); x = [...x, ...sid.samples.subarray(0, sid.ready)]; sid.ready = 0; }
    const hertz = (7322 * clock) / 2 ** 24; // about an A
    const sound = Float32Array.from(x);
    assert.ok(amplitude(sound, hertz) > 0.1);
    assert.ok(amplitude(sound, hertz * 1.03) < amplitude(sound, hertz) / 20);

    t.m.keyboard.press('stop', [position('STOP')]);
    for (let i = 0; i < 3; i++) t.m.runFrame();
    t.m.restore();
    for (let i = 0; i < 5; i++) t.m.runFrame();
    sid.ready = 0;
    t.m.runFrame();
    assert.ok(sid.ready > 700 && sid.samples.subarray(0, sid.ready).every((v) => Math.abs(v) < 0.01), 'silence');
  }
});
