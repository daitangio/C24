import test from 'node:test';
import assert from 'node:assert/strict';
import { C24, type Options } from '../src/machine/c24.ts';
import { JOY } from '../src/machine/ports.ts';

// Minimal ROM: program at address $00:E000, native interrupt at $00:F000.
function machine(program: number[], { interrupt = [0x40], ...other }: Partial<Options> & { interrupt?: number[] } = {}) {
  const rom = new Uint8Array(0x10000).fill(0xea);
  rom.set(program, 0xe000);
  rom.set(interrupt, 0xf000);
  rom.set([0x00, 0xf0], 0xffee);
  rom.set([0x00, 0xe0], 0xfffc);
  return new C24({ rom, ...other });
}
const STP = 0xdb; // STP
const run = (m: C24) => { while (!m.cpu.stopped) m.step(); };

test('the CPU starts from the reset vector, in emulation mode', () => {
  const m = machine([STP]);
  assert.equal(m.cpu.pc, 0xe000);
  assert.equal(m.cpu.e, true);
});

test('the memory map', () => {
  const cartridge = new Uint8Array(0x20000);
  cartridge[0x10003] = 77;
  const m = machine([STP], { cartridge });
  m.write(0x0f1234, 11);
  assert.equal(m.read(0x0f1234), 11);
  assert.equal(m.read(0x101234), 0x10, 'in free banks the bank number remains');
  assert.equal(m.read(0x410003), 77);
  assert.equal(m.read(0x7f0003), 77, 'the cartridge repeats');
  assert.equal(m.read(0x80e000), STP);
  assert.equal(m.read(0xffe000), STP, 'the ROM repeats');
  assert.equal(m.read(0x00e000), STP, 'the last 8 KB are also in bank 0');
  m.insert(null);
  assert.equal(m.read(0x400000), 0x40, 'without a cartridge the signature is not read');
});

test('under the ROM of bank 0 writes go to RAM', () => {
  const m = machine([STP]);
  m.write(0x00e000, 5);
  assert.equal(m.read(0x00e000), STP);
  assert.equal(m.ram[0xe000], 5);
});

test('a line lasts 182 cycles, a frame 47,684', () => {
  const m = machine([0x80, 0xfe]); // BRA to itself
  m.runFrame();
  const start = m.cycles;
  for (let i = 0; i < 10; i++) m.runFrame();
  assert.ok(Math.abs(m.cycles - start - 476840) < 4);
});

test('an access to SID and CIA costs 3 to 6 cycles, one to the video chip costs 1', () => {
  for (const standard of ['NTSC', 'PAL'] as const) {
    const m = machine([STP], { standard });
    const costs = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const before = m.cycles;
      m.read(0xd400);
      costs.add(m.cycles - before);
      for (let k = 0; k < i % 7; k++) m.tick();
    }
    assert.ok(Math.min(...costs) >= 3 && Math.max(...costs) <= 6, [...costs].join());
    const before = m.cycles;
    m.read(0xd001);
    assert.equal(m.cycles - before, 1);
  }
});

test('WAI waits for the line interrupt of the video chip', () => {
  const m = machine([
    0x18, 0xfb,             // CLC, XCE: native mode
    0xa9, 100, 0x8d, 0x02, 0xd0, // interrupt at line 100
    0xa9, 0x09, 0x8d, 0x00, 0xd0, // video and line interrupt
    0x58, 0xcb, STP,      // CLI, WAI, STP
  ], { interrupt: [0xad, 0x01, 0xd0, 0xe6, 0x10, 0x40] }); // reads the status, INC $10, RTI
  run(m);
  assert.equal(m.ppu.line, 100);
  assert.equal(m.ram[0x10], 1);
  assert.equal(m.ppu.irq, false);
  assert.ok(m.waitCycles > 90 * 182);
});

test('CIA 1 requests an IRQ, CIA 2 an NMI on the edge', () => {
  for (const [cia, vector] of [[0xdc, 0xffee], [0xdd, 0xffea]]) {
    const m = machine([
      0x18, 0xfb,                       // CLC, XCE: native mode
      0xa9, 0x81, 0x8d, 0x0d, cia,      // timer A
      0xa9, 0x20, 0x8d, 0x04, cia, 0x9c, 0x05, cia,
      0xa9, 0x19, 0x8d, 0x0e, cia,      // one-shot
      0x58, 0x80, 0xfe,                 // CLI, BRA to itself
    ], { interrupt: [STP] });
    m.read(0);
    (m as unknown as { rom: Uint8Array }).rom.set([0x00, 0xf0], vector);
    for (let i = 0; i < 300 && !m.cpu.stopped; i++) m.step();
    assert.equal(m.cpu.stopped, true);
    assert.equal(m.cpu.pc, 0xf001);
  }
});

test('the CIA counts at the right frequency in NTSC and PAL', () => {
  for (const [standard, divisor] of [['NTSC', 28], ['PAL', 29]] as const) {
    const m = machine([0x80, 0xfe], { standard });
    m.write(0xdc0e, 0x01);
    const before = m.cia1.read(4) | (m.cia1.read(5) << 8);
    const start = m.cycles;
    for (let i = 0; i < 100_000; i++) m.tick();
    const counted = before - (m.cia1.read(4) | (m.cia1.read(5) << 8));
    assert.ok(Math.abs(counted - (m.cycles - start) * 10 / divisor) < 5);
  }
});

test('I/O addresses without a chip do not respond and do not touch the RAM', () => {
  const m = machine([STP]);
  m.ram.fill(0x55, 0xd000, 0xe000);
  for (const address of [0xd00c, 0xd3ff, 0xd440, 0xdbff, 0xdc10, 0xdcff, 0xdd10, 0xdfff]) {
    const before = m.cycles;
    m.write(address, 0xaa);
    // The bank number remains on the bus, and here it is 0.
    assert.equal(m.read(address), 0, address.toString(16));
    assert.equal(m.cycles - before, 2, 'one cycle per access');
  }
  assert.ok(m.ram.subarray(0xd000, 0xe000).every((v) => v === 0x55));
  assert.ok(m.ppu.reg.every((v) => v === 0), 'the registers of the video chip do not repeat');
  m.write(0x01d000, 7);
  assert.equal(m.read(0x01d000), 7, 'in the other banks there is RAM');
});

test('each chip receives writes at its own addresses, at its own cost', () => {
  const m = machine([STP]);
  const cost = (address: number, value: number) => { const before = m.cycles; m.write(address, value); return m.cycles - before; };
  assert.equal(cost(0xd004, 0x12), 1);
  assert.equal(m.ppu.reg[4], 0x12);
  for (const address of [0xd400, 0xd420, 0xdc02, 0xdd03]) {
    const cycles = cost(address, 0x34);
    assert.ok(cycles >= 3 && cycles <= 6, `${address.toString(16)}: ${cycles}`);
  }
  assert.deepEqual(m.sid.map((s) => s.voices[0].frequency), [0x34, 0x34]);
  assert.deepEqual([m.cia1.read(2), m.cia1.read(3), m.cia2.read(2), m.cia2.read(3)], [0x34, 0, 0, 0x34]);
  // The first and last addresses of each chip.
  m.write(0xd000, 0x10);
  m.write(0xd00a, 0x41);
  m.write(0xd00b, 0x2a);
  assert.deepEqual([m.read(0xd000), m.ppu.palette[32]], [0x10, 0x2a00]);
  m.write(0xd00a, 0x41);
  assert.equal(m.read(0xd00b), 0x2a);
  assert.ok(cost(0xd43f, 0) >= 3);
  m.write(0xdc02, 0xff);
  m.write(0xdc00, 0x5a);
  assert.equal(m.read(0xdc00), 0x5a, 'port A of CIA 1, not a SID');
  m.write(0xdd0f, 0x08);
  assert.equal(m.read(0xdd0f), 0x08);
});

test('a frame tells how long the CPU worked', () => {
  const always = machine([0x80, 0xfe]); // BRA to itself
  assert.equal(always.runFrame(), 1);
  const never = machine([0xcb]); // WAI without interrupts
  never.runFrame();
  assert.equal(never.runFrame(), 0);
});

test('tape lines: motor and key active at zero, reading on FLAG of CIA 1', () => {
  const m = machine([STP]);
  m.recorder.insert([1000, 1000]);
  assert.equal(m.read(0xdd00) & 0x02, 0x02, 'no key pressed');
  m.recorder.press('PLAY');
  assert.equal(m.read(0xdd00) & 0x02, 0);
  assert.equal(m.recorder.turning, false, 'at power-on the lines are high and the motor is stopped');
  m.write(0xdd00, 0xff);
  m.write(0xdd02, 0x05); // write and motor as outputs
  assert.equal(m.recorder.turning, false);
  m.write(0xdd00, 0xfb);
  assert.equal(m.recorder.turning, true);
  m.read(0xdc0d);
  for (let i = 0; i < 3500; i++) m.tick();
  assert.equal(m.read(0xdc0d) & 0x10, 0x10);
});

test('cartridges and ROMs of the wrong size are rejected', () => {
  const m = machine([STP]);
  for (const size of [0x8000, 0x18000, 0x800000]) {
    assert.throws(() => m.insert(new Uint8Array(size)), /cartridge/, size.toString(16));
  }
  for (const size of [0x10000, 0x400000]) m.insert(new Uint8Array(size).fill(9));
  assert.equal(m.read(0x7fffff), 9);
  assert.throws(() => new C24({ rom: new Uint8Array(0x8000) }), /64 KB/);
});

test('joystick: each contact pulls its line of CIA 2 low', () => {
  const m = machine([STP]);
  const [first, second] = m.ports;
  // Port 1 on PB0-PB4, port 2 on PA3-PA7, in the order up, down, left, right, fire.
  const lines = () => [m.read(0xdd01), m.read(0xdd00) & 0xf8];
  assert.deepEqual(lines(), [0xff, 0xf8], 'at rest the lines are high');
  [JOY.UP, JOY.DOWN, JOY.LEFT, JOY.RIGHT, JOY.FIRE].forEach((contact, bit) => {
    first.pressed = contact;
    assert.deepEqual(lines(), [0xff - (1 << bit), 0xf8], `port 1, bit ${bit}`);
    first.pressed = 0;
    second.pressed = contact;
    assert.deepEqual(lines(), [0xff, 0xf8 - (8 << bit)], `port 2, bit ${bit}`);
    second.pressed = 0;
  });
  first.pressed = JOY.UP | JOY.RIGHT | JOY.FIRE;
  assert.equal(m.read(0xdd01), 0xff - 0x19, 'diagonally with fire');
  // As in the C64, the contact to ground wins even over an output line.
  m.write(0xdd03, 0xff);
  m.write(0xdd01, 0xff);
  assert.equal(m.read(0xdd01), 0xff - 0x19, 'with port B as an output');
});

test('joysticks, keyboard and tape do not disturb each other', () => {
  const m = machine([STP]);
  m.write(0xdc02, 0xff); // like the Kernal: keyboard columns as outputs
  m.write(0xdc00, 0x00); // all low
  m.write(0xdd02, 0x05); // tape: write and motor as outputs
  m.write(0xdd00, 0x00);
  m.recorder.press('PLAY');
  for (const port of m.ports) port.pressed = 0x1f;
  assert.equal(m.read(0xdc01), 0xff, 'no ghost keys');
  assert.equal(m.recorder.turning, true);
  assert.equal(m.read(0xdd00), 0x00, 'the tape lines keep their value');
  m.recorder.stop();
  assert.equal(m.read(0xdd00), 0x02);
  m.write(0xdd00, 0x04);
  assert.equal(m.recorder.turning, false);
});

test('paddle: port 1 is read from SID 1, port 2 from SID 2', () => {
  const m = machine([STP]);
  const pot = () => [0xd419, 0xd41a, 0xd439, 0xd43a].map((address) => m.read(address));
  assert.deepEqual(pot(), [255, 255, 255, 255], 'without paddles');
  m.ports[0].paddle[0] = 10;
  m.ports[0].paddle[1] = 20;
  m.ports[1].paddle[0] = 30;
  m.ports[1].paddle[1] = 40;
  assert.deepEqual(pot(), [10, 20, 30, 40]);
});
