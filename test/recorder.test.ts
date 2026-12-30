import test from 'node:test';
import assert from 'node:assert/strict';
import { TAP_CLOCK, type Pulses } from '../src/machine/tape.ts';
import { TAPE_LENGTH, Recorder } from '../src/machine/recorder.ts';

// A recorder whose clock runs like the durations of TAP files, with the motor on.
function prepare(pulses: Pulses) {
  const edges: number[] = [];
  let lineCycle = 0;
  const r = new Recorder(TAP_CLOCK, () => edges.push(lineCycle));
  const cycles = (n: number) => { for (let i = 0; i < n; i++) { lineCycle++; r.clock(); } };
  // A recorded pulse: the edge arrives after "duration" cycles.
  const record = (...durations: number[]) => {
    for (const d of durations) { cycles(d - 100); r.lines(true, true); cycles(100); r.lines(true, false); }
  };
  r.insert(pulses);
  r.lines(true, false);
  return { r, edges, cycles, record };
}
const hundred = () => Array.from({ length: 100 }, () => 1000);
const integers = (pulses: Pulses) => pulses.map(Math.round);
const position = (r: Recorder) => Math.round(r.seconds * TAP_CLOCK);

test('recording over a tape changes only that stretch', () => {
  let edges = 0;
  const r = new Recorder(TAP_CLOCK, () => { edges++; });
  const cycles = (n: number) => { for (let i = 0; i < n; i++) r.clock(); };
  r.insert(Array.from({ length: 100 }, () => 1000));
  r.press('PLAY');
  cycles(5000);
  assert.deepEqual([edges, r.seconds], [0, 0], 'without the motor it does not move');
  r.lines(true, false);
  cycles(10_500);
  assert.equal(edges, 10);
  r.stop();
  r.press('REC');
  for (let i = 0; i < 5; i++) { cycles(700); r.lines(true, true); cycles(300); r.lines(true, false); }
  r.stop();
  const after = r.extract();
  assert.deepEqual(after.slice(9, 18).map(Math.round), [1000, 1200, 1000, 1000, 1000, 1000, 800, 1000, 1000]);
  assert.equal(Math.round(after.reduce((s, d) => s + d, 0)), 100_000, 'the rest of the tape does not shift');
  r.goTo(0.05);
  r.press('PLAY');
  edges = 0;
  cycles(20_000);
  assert.ok(Math.abs(edges - 20) <= 1);
  r.press('REWIND');
  cycles(TAP_CLOCK / 10 + 5000);
  assert.deepEqual([r.key, r.seconds], [null, 0]);
});

test('pulses are read at the right distance, at any clock', () => {
  const durations = [400, 600, 5000, 350];
  const { r, edges, cycles } = prepare(durations);
  r.press('PLAY');
  cycles(10_000);
  assert.deepEqual(edges, [400, 1000, 6000, 6350]);
  // With a double clock the same tape lasts twice as many cycles.
  let count = 0;
  const fast = new Recorder(2 * TAP_CLOCK, () => { count++; });
  fast.insert(durations);
  fast.lines(true, false);
  fast.press('PLAY');
  for (let i = 0; i < 1999; i++) fast.clock();
  assert.equal(count, 1);
  fast.clock();
  assert.equal(count, 2);
});

test('switching keys opens the contact for a tenth of a second', () => {
  const { r, cycles } = prepare(hundred());
  r.press('PLAY');
  assert.deepEqual([r.keyDown, r.key, r.turning], [true, 'PLAY', true], 'when stopped the key goes down at once');
  r.press('FORWARD');
  assert.deepEqual([r.keyDown, r.turning], [false, false]);
  cycles(TAP_CLOCK / 10 - 2);
  assert.equal(r.keyDown, false);
  cycles(4);
  assert.deepEqual([r.keyDown, r.key], [true, 'FORWARD']);
  r.press('PLAY');
  r.stop();
  cycles(TAP_CLOCK / 5);
  assert.equal(r.key, null, 'Stop also cancels the key on its way');
});

test('FORWARD and REWIND are 25 times faster and send no pulses', () => {
  const { r, edges, cycles } = prepare(hundred());
  r.press('FORWARD');
  cycles(2000);
  assert.deepEqual([position(r), edges.length], [50_000, 0]);
  r.stop();
  r.press('REWIND');
  cycles(780);
  assert.deepEqual([position(r), edges.length], [30_500, 0]);
  // Reading resumes halfway through the thirty-first pulse.
  r.stop();
  r.press('PLAY');
  const start = edges.length;
  cycles(1600);
  assert.equal(edges.length - start, 2);
  assert.equal(edges[1] - edges[0], 1000);
  assert.equal(position(r), 32_100);
});

test('at both ends of the tape the keys pop up', () => {
  const { r, edges, cycles } = prepare(hundred());
  r.press('FORWARD');
  cycles(1000);
  r.stop();
  r.press('REWIND');
  cycles(1100);
  assert.deepEqual([r.key, r.seconds], [null, 0]);
  r.press('PLAY');
  cycles(1000);
  assert.equal(edges.length, 1, 'from the start the first pulse is whole');

  r.goTo(30 * 60 - 0.01); // one side of a C60 lasts half an hour
  assert.equal(TAPE_LENGTH, 30 * 60 * TAP_CLOCK);
  r.press('PLAY');
  cycles(TAP_CLOCK / 100 - 10);
  assert.equal(r.key, 'PLAY');
  cycles(20);
  assert.equal(r.key, null);
});

test('going back from the blank stretch the last pulse is found again', () => {
  const { r, edges, cycles } = prepare([1000, 1000, 4000]);
  r.goTo(10_000 / TAP_CLOCK);
  r.press('REWIND');
  cycles(100); // 2500 cycles further back: still blank
  assert.equal(position(r), 7500);
  cycles(100); // at 5000, inside the last pulse, which ends at 6000
  r.stop();
  r.press('PLAY');
  cycles(3000);
  assert.deepEqual(edges, [200 + 1000]);
  // Even further back, to the middle of the first pulse, all of them are read again.
  r.goTo(7500 / TAP_CLOCK);
  r.press('REWIND');
  cycles(280);
  r.stop();
  assert.equal(position(r), 500);
  r.press('PLAY');
  cycles(6000);
  assert.deepEqual(edges.slice(1), [3480 + 500, 3480 + 1500, 3480 + 5500]);
});

test('recording silence erases the stretch and does not shift the rest', () => {
  const { r, cycles } = prepare(hundred());
  r.goTo(10_400 / TAP_CLOCK);
  r.press('REC');
  cycles(2000);
  r.stop();
  // The first 10 edges remain; those at 11,000 and 12,000 are gone.
  const after = integers(r.extract());
  assert.deepEqual(after.slice(9, 12), [1000, 3000, 1000]);
  assert.equal(after.length, 98);
  assert.equal(position(r), 12_400);
  // Reading can resume from there: the next edge is at 13,000.
  const { r: other, edges, cycles: run } = prepare(hundred());
  other.goTo(10_400 / TAP_CLOCK);
  other.press('REC');
  run(2000);
  other.stop();
  other.press('PLAY');
  run(1700);
  assert.deepEqual(edges, [2600, 3600]);
});

test('recording after the end keeps the blank stretch', () => {
  const { r, record } = prepare([1000, 1000]);
  r.goTo(7000 / TAP_CLOCK);
  r.press('REC');
  record(500, 700);
  r.stop();
  assert.deepEqual(integers(r.extract()), [1000, 1000, 5400, 700]);
  // The same on a blank tape that was wound forward.
  const empty = prepare([]);
  empty.r.goTo(3000 / TAP_CLOCK);
  empty.r.press('REC');
  empty.record(500);
  empty.r.stop();
  assert.deepEqual(integers(empty.r.extract()), [3400]);
});

test('recording over the last pulse does not lose its end', () => {
  const { r, edges, cycles, record } = prepare([1000, 9000]);
  r.goTo(1000 / TAP_CLOCK);
  r.press('REC');
  record(500, 500);
  r.stop();
  assert.deepEqual(integers(r.extract()), [1000, 400, 500, 8100]);
  // Without rewinding, the rest is read: the old edge was at 10,000 and we are at 2000.
  const start = 1000; // cycles spent recording
  r.press('PLAY');
  cycles(9000);
  assert.deepEqual(edges, [start + 8000]);
});

test('two recordings with REC always down stay separate, even if the page reads the tape in between', () => {
  const unread = prepare([]);
  unread.r.press('REC');
  unread.record(500, 600);
  unread.cycles(3000);
  unread.record(700);
  const reread = prepare([]);
  reread.r.press('REC');
  reread.record(500, 600);
  assert.equal(reread.r.extract().length, 2);
  assert.deepEqual([reread.r.key, reread.r.hasRecording], ['REC', false]);
  reread.cycles(1000);
  reread.r.extract();
  reread.cycles(2000);
  reread.record(700);
  assert.deepEqual(integers(unread.r.extract()), [400, 600, 3700]);
  assert.deepEqual(integers(reread.r.extract()), [400, 600, 3700]);
});

test('if the computer writes without REC the tape stays as it was and there is a warning', () => {
  const { r, record } = prepare(hundred());
  record(500);
  assert.equal(r.lostWrite, false, 'with the keys up the computer is not recording');
  r.press('PLAY');
  assert.equal(r.lostWrite, false);
  record(500, 500);
  assert.equal(r.lostWrite, true);
  assert.deepEqual(r.extract(), hundred());
  r.stop();
  r.press('REC');
  assert.equal(r.lostWrite, false, 'pressing a key removes the warning');
  // With the motor off the line moves but the tape does not.
  r.lines(false, false);
  r.lines(false, true);
  r.lines(true, true);
  assert.equal(r.hasRecording, false);
});

test('inserting a tape puts it at the start and pops up the keys', () => {
  const { r, edges, cycles, record } = prepare([]);
  assert.equal(r.empty, true);
  r.press('REC');
  record(500);
  assert.deepEqual([r.empty, r.hasRecording], [false, true]);
  r.insert([1000, 1000]);
  assert.deepEqual([r.key, r.seconds, r.empty, r.hasRecording], [null, 0, false, false]);
  assert.deepEqual(r.extract(), [1000, 1000], 'nothing remains of the recording on the previous tape');
  r.press('PLAY');
  const before = 500;
  cycles(5000);
  assert.deepEqual(edges, [before + 1000, before + 2000]);
});
