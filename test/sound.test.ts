import test from 'node:test';
import assert from 'node:assert/strict';
import type { Sid } from '../src/chip/sid.ts';
import { createSound } from '../src/page/sound.ts';

const FREQUENCY = 48_000;

interface Chunk { start: number; channels: Float32Array[] }

// In place of the browser: a sound card that notes down the chunks received, and the
// gestures on the page.
class FakeContext {
  static last: FakeContext | null = null;
  readonly sampleRate = FREQUENCY;
  readonly destination = {};
  currentTime = 0;
  state = 'suspended';
  readonly chunks: Chunk[] = [];
  constructor() { FakeContext.last = this; }
  resume(): Promise<void> { this.state = 'running'; return Promise.resolve(); }
  createBuffer(channels: number, length: number): object {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { data, copyToChannel: (x: Float32Array, n: number) => data[n].set(x) };
  }
  createBufferSource(): object {
    const source = {
      buffer: { data: [] as Float32Array[] },
      connect: () => {},
      start: (when: number) => { this.chunks.push({ start: Math.round(when * FREQUENCY), channels: source.buffer.data }); },
    };
    return source;
  }
}

// A fake SID, which remembers the requested frequency and gives the samples we want.
class FakeSid {
  frequency = -1;
  ready = 0;
  readonly samples = new Float32Array(20_000);
  sampleAt(frequency: number): void { this.frequency = frequency; }
  produce(count: number, value: number): void { this.samples.fill(value, 0, count); this.ready = count; }
}

function prepare({ gesture = true } = {}) {
  const listeners: Record<string, () => void> = {};
  FakeContext.last = null;
  Object.assign(globalThis, {
    AudioContext: FakeContext,
    addEventListener: (name: string, fn: () => void) => { listeners[name] = fn; },
  });
  const sound = createSound();
  const [left, right] = [new FakeSid(), new FakeSid()];
  const sid = [left, right] as unknown as readonly [Sid, Sid];
  // An update of the page, with these samples ready in the two SIDs.
  const update = (count = 800, audible = true) => {
    sound.prepare(sid, audible);
    left.produce(count, 0.5);
    right.produce(count, -0.25);
    sound.send(sid);
  };
  if (gesture) listeners.pointerup();
  return { sound, left, right, listeners, update, card: FakeContext.last as FakeContext | null };
}

test('sound starts from the first gesture on the page', () => {
  const { left, right, update, listeners } = prepare({ gesture: false });
  update();
  assert.equal(FakeContext.last, null, 'before the gesture nothing is created');
  assert.deepEqual([left.frequency, right.frequency], [0, 0]);
  listeners.keydown();
  const card = FakeContext.last as FakeContext | null;
  assert.equal(card?.state, 'running');
  update();
  assert.ok(left.frequency > 47_000 && right.frequency === left.frequency);
  assert.equal(card?.chunks.length, 1);
  // If the phone suspends the audio, the next gesture resumes it without creating another card.
  card!.state = 'suspended';
  update();
  assert.equal(left.frequency, 0);
  listeners.touchend();
  assert.deepEqual([card?.state, FakeContext.last === card], ['running', true]);
});

test('chunks are contiguous and the first starts 80 milliseconds later', () => {
  const { update, card } = prepare();
  card!.currentTime = 1;
  for (const n of [800, 801, 799, 1600]) {
    update(n);
    card!.currentTime += n / FREQUENCY;
  }
  assert.deepEqual(card!.chunks.map((p) => p.start), [51_840, 52_640, 53_441, 54_240]);
  assert.deepEqual(card!.chunks.map((p) => p.channels[0].length), [800, 801, 799, 1600]);
  update(0);
  assert.equal(card!.chunks.length, 4, 'without samples nothing is sent');
});

test('after a page delay the queue restarts, and if it is too long it skips', () => {
  const { update, card } = prepare();
  update();
  card!.currentTime = 2; // the queue ended a while ago
  update();
  assert.equal(card!.chunks[1].start, 2 * FREQUENCY + 0.08 * FREQUENCY);
  // The computer produces faster than the card: the queue does not exceed 0.25 seconds plus one chunk.
  for (let i = 0; i < 50; i++) update(1000);
  const last = card!.chunks.at(-1)!;
  const queue = last.start + 1000 - 2 * FREQUENCY;
  assert.ok(queue > 0.25 * FREQUENCY && queue <= 0.25 * FREQUENCY + 1000, `${queue} samples`);
  card!.currentTime = 2.2;
  update(1000);
  assert.equal(card!.chunks.at(-1)!.start - last.start, 1000, 'then it resumes from where it was');
});

test('the frequency of the SIDs follows the queue, within 7 hundredths of a semitone', () => {
  const { left, update, card } = prepare();
  update(FREQUENCY * 0.08); // queue: 0.16 seconds, twice what is wanted
  update(1);
  assert.ok(left.frequency < FREQUENCY && left.frequency >= FREQUENCY * 0.996);
  card!.currentTime = 0.08 + 1 / FREQUENCY; // right queue
  update(1);
  assert.ok(Math.abs(left.frequency / FREQUENCY - 1) < 1e-5);
  card!.currentTime = 0.15;
  update(1);
  assert.equal(left.frequency, FREQUENCY * 1.004);
  assert.ok(1200 * Math.log2(1.004) < 7);
});

test('Mono puts the average of the two SIDs in both channels', () => {
  const { sound, update, card } = prepare();
  update(3);
  assert.deepEqual(card!.chunks[0].channels.map((c) => [...c]), [[0.5, 0.5, 0.5], [-0.25, -0.25, -0.25]]);
  sound.mono = true;
  update(3);
  assert.deepEqual(card!.chunks[1].channels.map((c) => [...c]), [[0.125, 0.125, 0.125], [0.125, 0.125, 0.125]]);
});

test('with sound off, or when the computer runs fast, the SIDs give no samples', () => {
  const { sound, left, right, update } = prepare();
  update(800, false);
  assert.deepEqual([left.frequency, right.frequency], [0, 0]);
  update();
  assert.ok(left.frequency > 0);
  sound.enabled = false;
  left.ready = 5;
  sound.prepare([left, right] as unknown as readonly [Sid, Sid], true);
  assert.deepEqual([left.frequency, left.ready], [0, 0], 'and the old ones are thrown away');
});
