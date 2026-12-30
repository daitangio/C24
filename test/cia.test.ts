// CIA tests. The cases and the expected values come from test/cia_test.c of
// ChronoCoders/C64 (MIT license, see src/chip/LICENSE-ChronoCoders-C64.txt).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Cia, CIA } from '../src/chip/cia.ts';

const start = (latch: number, cra: number, before?: (c: Cia) => void): Cia => {
  const c = new Cia(1_022_727);
  before?.(c);
  c.write(CIA.TALO, latch & 0xff);
  c.write(CIA.TAHI, latch >> 8);
  c.write(CIA.CRA, cra);
  return c;
};
const run = (c: Cia, cycles: number) => { for (let i = 0; i < cycles; i++) c.clock(); };

test('continuous timer A: with latch 2 it reads 2, 2, 1 (Lorenz, CIA1TAB)', () => {
  const c = start(2, 0x11);
  run(c, 6);
  const values = Array.from({ length: 9 }, () => { c.clock(); return c.read(CIA.TALO); });
  assert.deepEqual(values.slice(0, 6), values.slice(3));
  assert.deepEqual([...values].sort(), [1, 1, 1, 2, 2, 2, 2, 2, 2]);
});

test('a continuous timer has period latch + 1', () => {
  const c = start(99, 0x11, (x) => x.write(CIA.ICR, 0x81));
  let interrupt = 0;
  for (let i = 0; i < 10_010; i++) {
    c.clock();
    if (c.irq) { interrupt++; c.read(CIA.ICR); }
  }
  assert.equal(interrupt, 100);
});

test('one-shot: the timer stops and raises the flag', () => {
  const c = start(3, 0x19);
  run(c, 12);
  assert.equal(c.read(CIA.CRA) & 1, 0);
  assert.equal(c.read(CIA.ICR), 1);
});

test('cascaded timer B counts the underflows of timer A', () => {
  const c = start(9, 0x11, (x) => {
    x.write(CIA.TBLO, 0xff);
    x.write(CIA.TBHI, 0);
    x.write(CIA.CRB, 0x41);
  });
  run(c, 10 * 20 + 8);
  assert.equal(0xff - c.read(CIA.TBLO), 20);
});

test('the interrupt line follows the flag with a delay of one cycle', () => {
  const next = () => start(3, 0x19, (x) => x.write(CIA.ICR, 0x81));
  let when = 0;
  for (let k = 1; k <= 12 && !when; k++) {
    const c = next();
    run(c, k);
    if (c.read(CIA.ICR) & 1) when = k;
  }
  const c = next();
  run(c, when);
  assert.equal(c.irq, false);
  c.clock();
  assert.equal(c.irq, true);
  assert.equal(c.read(CIA.ICR), 0x81);
  assert.equal(c.irq, false, 'reading releases the line');
});

test('a masked source raises the flag but not the line', () => {
  const c = start(2, 0x11);
  run(c, 20);
  assert.equal(c.irq, false);
  assert.equal(c.read(CIA.ICR), 1);
});

test('clock: BCD carries, AM/PM and frozen reading', () => {
  const c = new Cia(1_022_727);
  const target = (o: number, m: number, s: number, d: number) => {
    c.write(CIA.HOURS, o); c.write(CIA.MINUTES, m); c.write(CIA.SECONDS, s); c.write(CIA.TENTHS, d);
  };
  const time = () => [CIA.HOURS, CIA.MINUTES, CIA.SECONDS, CIA.TENTHS].map((r) => c.read(r));
  target(0x11, 0x59, 0x59, 9);
  c.tickTenth();
  assert.deepEqual(time(), [0x92, 0, 0, 0], '11:59 becomes 12 PM');
  target(0x92, 0x59, 0x59, 9);
  assert.equal(c.read(CIA.HOURS), 0x92);
  c.tickTenth();
  assert.equal(c.read(CIA.SECONDS), 0x59, 'reading the hours freezes the rest');
  c.read(CIA.TENTHS);
  assert.deepEqual(time(), [0x81, 0, 0, 0]);
});

test('the ports go through the pins, a free input reads 1', () => {
  const c = new Cia(1_022_727, (a, b) => [a, b & (a & 1 ? 0xff : 0xfb)]);
  c.write(CIA.DDRA, 0xff);
  c.write(CIA.PRA, 0xff);
  assert.equal(c.read(CIA.PRB), 0xff);
  c.write(CIA.PRA, 0xfe);
  assert.equal(c.read(CIA.PRB), 0xfb);
});

test('forced load: the counter takes the latch and bit 4 does not stay written', () => {
  const c = new Cia(1_022_727);
  c.write(CIA.TBLO, 0x40);
  c.write(CIA.TBHI, 0x12);
  c.write(CIA.CRB, 0x01);
  run(c, 100);
  c.write(CIA.CRB, 0x10); // stopped, with load
  c.clock();
  assert.deepEqual([c.read(CIA.TBLO), c.read(CIA.TBHI)], [0x40, 0x12]);
  assert.equal(c.read(CIA.CRB), 0);
});

test('writing the high byte loads the counter only when the timer is stopped', () => {
  const c = start(0x1234, 0x00);
  assert.deepEqual([c.read(CIA.TALO), c.read(CIA.TAHI)], [0x34, 0x12]);
  c.write(CIA.CRA, 0x01);
  run(c, 10);
  c.write(CIA.TALO, 0x00);
  c.write(CIA.TAHI, 0x40);
  run(c, 10);
  assert.equal(c.read(CIA.TAHI), 0x12, 'while running the new value waits for the next round');
});

// Edges on CNT, with enough time to cross the pipeline of the timer.
const cnt = (c: Cia, level: boolean) => { c.cnt = level; run(c, 8); };

test('timer A can count the rising edges of CNT', () => {
  const c = start(0xff, 0x31); // load, start, input from CNT
  const count = () => 0xff - c.read(CIA.TALO);
  run(c, 14);
  assert.equal(count(), 0, 'the clock does not count');
  cnt(c, false);
  assert.equal(count(), 0, 'the falling edge does not count');
  cnt(c, true);
  run(c, 8);
  assert.equal(count(), 1, 'a rising edge counts only once');
  cnt(c, false);
  cnt(c, true);
  assert.equal(count(), 2);
  // An edge that arrived while the timer was counting the clock is not recovered later.
  c.write(CIA.CRA, 0x00);
  cnt(c, false);
  cnt(c, true);
  c.write(CIA.CRA, 0x21);
  run(c, 8);
  assert.equal(count(), 2);
});

test('timer B counts the edges of CNT, but not when stopped', () => {
  for (const [crb, counted] of [[0x31, 1], [0x30, 0]]) {
    const c = new Cia(1_022_727);
    c.write(CIA.TBLO, 0xff);
    c.write(CIA.TBHI, 0);
    c.write(CIA.CRB, crb);
    run(c, 14);
    cnt(c, false);
    cnt(c, true);
    assert.equal(0xff - c.read(CIA.TBLO), counted);
    assert.equal(c.read(CIA.TBHI), 0);
  }
});

test('in cascade CNT can gate timer B', () => {
  const counted = (crb: number, level: boolean) => {
    const c = new Cia(1_022_727);
    c.cnt = level;
    c.write(CIA.TBLO, 0xff);
    c.write(CIA.TBHI, 0);
    c.write(CIA.CRB, crb);
    c.write(CIA.TALO, 2);
    c.write(CIA.TAHI, 0);
    c.write(CIA.CRA, 0x11);
    run(c, 60);
    return 0xff - c.read(CIA.TBLO);
  };
  const isFree = counted(0x41, true);
  assert.ok(isFree > 10);
  assert.equal(counted(0x41, false), isFree, 'without the gate CNT does not matter');
  assert.equal(counted(0x61, true), isFree);
  assert.equal(counted(0x61, false), 0);
  assert.equal(counted(0x60, true), 0, 'timer B stopped');
});

test('cascaded timer B: reaches zero, reloads and, in one-shot mode, stops', () => {
  // A underflows every 10 cycles and B counts 3 underflows: together a 32-bit timer, with
  // period 10 × 4.
  const prepare = (crb: number) => start(9, 0x11, (x) => {
    x.write(CIA.ICR, 0x82);
    x.write(CIA.TBLO, 3);
    x.write(CIA.TBHI, 0);
    x.write(CIA.CRB, crb);
  });
  const interrupt = (c: Cia, cycles: number) => {
    const when: number[] = [];
    for (let i = 0; i < cycles; i++) { c.clock(); if (c.irq) { when.push(i); c.read(CIA.ICR); } }
    return when;
  };
  const when = interrupt(prepare(0x41), 420);
  assert.equal(when.length, 10);
  for (let i = 1; i < when.length; i++) assert.equal(when[i] - when[i - 1], 40);
  const c = prepare(0x49);
  assert.equal(interrupt(c, 420).length, 1);
  assert.deepEqual([c.read(CIA.TBLO), c.read(CIA.CRB) & 1], [3, 0], 'it stays at the starting value');
});

test('serial output: eight bits, one every two underflows of timer A, then the interrupt', () => {
  const c = start(9, 0x51, (x) => x.write(CIA.ICR, 0x88)); // serial output, one underflow every 10 cycles
  c.write(CIA.SDR, 0xa5);
  assert.equal(c.read(CIA.SDR), 0xa5);
  let cycles = 0;
  while (!c.irq && cycles < 1000) { c.clock(); cycles++; }
  assert.ok(cycles >= 160 && cycles < 175, `${cycles} cycles`);
  assert.equal(c.read(CIA.ICR) & 0x88, 0x88);
  run(c, 400);
  assert.equal(c.irq, false, 'without another byte nothing else happens');

  const input = start(9, 0x11);
  input.write(CIA.SDR, 0xa5);
  run(input, 400);
  assert.equal(input.read(CIA.ICR) & 0x08, 0, 'as an input the timer does not send');
});

test('alarm: it fires only when the whole time matches, and does not change the clock', () => {
  const FIRED = 4;
  const setUp = (c: Cia, values: number[]) => [CIA.HOURS, CIA.MINUTES, CIA.SECONDS, CIA.TENTHS].forEach((r, i) => c.write(r, values[i]));
  const time = [0x05, 0x10, 0x20, 0x04];
  for (const [alarm, fires] of [
    [[0x05, 0x10, 0x20, 0x05], true], [[0x85, 0x10, 0x20, 0x05], false], [[0x05, 0x11, 0x20, 0x05], false],
    [[0x05, 0x10, 0x21, 0x05], false], [[0x05, 0x10, 0x20, 0x06], false],
  ] as [number[], boolean][]) {
    const c = new Cia(1_022_727);
    setUp(c, time);
    c.write(CIA.CRB, 0x80);
    setUp(c, alarm);
    c.write(CIA.CRB, 0x00);
    assert.deepEqual([CIA.HOURS, CIA.MINUTES, CIA.SECONDS, CIA.TENTHS].map((r) => c.read(r)), time);
    assert.equal(c.read(CIA.ICR), 0);
    c.tickTenth();
    assert.equal(c.read(CIA.ICR), fires ? FIRED : 0, alarm.join());
  }
});

test('the clock stops when the hours are written, restarts from the tenths and follows the clock input', () => {
  const c = new Cia(1000); // a tenth every 100 cycles
  c.write(CIA.HOURS, 0x09);
  run(c, 1000);
  assert.deepEqual([c.read(CIA.HOURS), c.read(CIA.TENTHS)], [0x09, 0]);
  c.write(CIA.MINUTES, 0x59);
  c.write(CIA.SECONDS, 0x58);
  c.write(CIA.TENTHS, 0);
  run(c, 1000);
  assert.deepEqual([c.read(CIA.SECONDS), c.read(CIA.TENTHS)], [0x59, 0], 'one second later');
  run(c, 350);
  assert.equal(c.read(CIA.TENTHS), 3);
  run(c, 700);
  assert.deepEqual([CIA.HOURS, CIA.MINUTES, CIA.SECONDS].map((r) => c.read(r)), [0x10, 0, 0], 'after 9 comes 10, in BCD');
});

test('FLAG raises bit 4; the mask is turned on and off one bit at a time', () => {
  const c = new Cia(1_022_727);
  const edge = () => { c.flagEdge(); run(c, 3); return c.irq; };
  assert.equal(edge(), false);
  assert.equal(c.read(CIA.ICR), 0x10);
  c.write(CIA.ICR, 0x91); // enables FLAG and timer A
  assert.equal(edge(), true);
  assert.equal(c.read(CIA.ICR), 0x90);
  c.write(CIA.ICR, 0x01); // disables only timer A
  assert.equal(edge(), true);
  c.read(CIA.ICR);
  c.write(CIA.ICR, 0x10);
  assert.equal(edge(), false);
  c.write(CIA.ICR, 0x81);
  assert.equal(edge(), false, 'enabling timer A does not enable FLAG');
});

test('reset: ports as inputs, timers stopped, interrupts and clock cleared', () => {
  const c = start(5, 0x11, (x) => { x.write(CIA.ICR, 0x9f); x.write(CIA.PRA, 0); x.write(CIA.DDRA, 0xff); x.write(CIA.SDR, 7); });
  c.write(CIA.MINUTES, 0x12);
  run(c, 50);
  assert.equal(c.irq, true);
  c.reset();
  assert.equal(c.irq, false);
  assert.deepEqual([CIA.PRA, CIA.PRB, CIA.DDRA, CIA.DDRB].map((r) => c.read(r)), [0xff, 0xff, 0, 0]);
  assert.deepEqual([CIA.TALO, CIA.TAHI, CIA.TBLO, CIA.TBHI].map((r) => c.read(r)), [0xff, 0xff, 0xff, 0xff]);
  assert.deepEqual([CIA.MINUTES, CIA.SDR, CIA.CRA, CIA.CRB].map((r) => c.read(r)), [0, 0, 0, 0]);
  c.flagEdge();
  run(c, 50);
  assert.equal(c.irq, false, 'the mask is cleared too');
  assert.equal(c.read(CIA.TALO), 0xff);
});
