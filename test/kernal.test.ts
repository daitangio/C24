import test from 'node:test';
import assert from 'node:assert/strict';
import { C24, type Options } from '../src/machine/c24.ts';
import { combination, kernalCode, fromListing, position, KEY_CODES } from '../src/machine/keyboard.ts';
import { ROM } from '../src/rom/rom.ts';
import { FONT, HIGH_GLYPHS, expandFont } from '../src/rom/font.ts';
import { BASIC_MEMORY } from '../src/rom/basic.ts';
import { entryAddress, vectorAddress, WINDOW, JUMP_TABLE, ENTRIES, type Entry } from '../src/rom/kernal.ts';

const MAP = WINDOW.BANK * 0x10000 + WINDOW.MAP;
const { PROGRAM, VARIABLES } = BASIC_MEMORY;
const HALT = 0x020001; // the routines called by the tests return here: STP
const IDLE = 0x020010;  // CLI, WAI, BRA: a program that lets the Kernal work

interface Registers { a?: number; x?: number; y?: number; c?: boolean; m?: boolean; xf?: boolean; i?: boolean }

// RAM full of random but repeatable values, as when a real DRAM is powered on.
function fillWithNoise(ram: Uint8Array): void {
  let v = 12345;
  for (let i = 0; i < ram.length; i++) {
    v = (Math.imul(v, 1103515245) + 12345) >>> 0;
    ram[i] = v >>> 16;
  }
}

class Rig {
  readonly m: C24;

  constructor(options: Partial<Options> = {}) {
    this.m = new C24({ rom: ROM, ...options });
    fillWithNoise(this.m.ram);
  }

  frames(n: number): this {
    const { cpu } = this.m;
    if (cpu.stopped) {
      Object.assign(cpu, { s: 0x1e00, pbr: IDLE >> 16, pc: IDLE & 0xffff, stopped: false });
      cpu.setP(0);
    }
    for (let i = 0; i < n; i++) this.m.runFrame();
    return this;
  }

  // Powers on and waits for the Kernal to read the keyboard.
  powerOn(): this { return this.frames(10); }

  // Powers on and leaves the Kernal without a program, to call its entries.
  kernalOnly(): this {
    this.powerOn();
    this.m.ram[HALT] = 0xdb;
    this.m.ram.set([0x58, 0xcb, 0x80, 0xfd], IDLE);
    this.call('IOINIT');
    this.call('CINT');
    return this;
  }

  run(upTo: () => boolean): void {
    const { m } = this;
    let frame = m.ppu.frames;
    let limit = 3000;
    while (!upTo()) {
      m.step();
      if (m.ppu.frames === frame) continue;
      frame = m.ppu.frames;
      m.keyboard.frame();
      if (--limit === 0) throw new Error('The program does not end');
    }
  }

  callAddress(address: number, r: Registers = {}): C24['cpu'] {
    const { cpu, ram } = this.m;
    this.run(() => cpu.waiting || cpu.stopped); // finishes a half-done interrupt
    Object.assign(cpu, { a: 0, x: 0, y: 0, s: 0x1e00, d: 0x1234, dbr: 0x05, pbr: 0, pc: address, stopped: false, waiting: false });
    cpu.setP(0);
    Object.assign(cpu, r);
    const returned = HALT - 1; // RTL adds 1
    ram.set([returned & 0xff, returned >> 8 & 0xff, returned >> 16], 0x1dfe);
    cpu.s = 0x1dfd;
    this.run(() => cpu.stopped);
    assert.equal(cpu.s, 0x1e00, 'stack in order');
    return cpu;
  }

  call(entry: Entry, r: Registers = {}) { return this.callAddress(entryAddress(entry), r); }

  print(...parts: (string | number)[]): this {
    for (const part of parts) {
      const codes = typeof part === 'number' ? [part] : [...part].map(kernalCode);
      for (const a of codes) this.call('CHROUT', { a });
    }
    return this;
  }

  // Reads a line with CHRIN while someone types the text.
  readLine(text = '\n'): number[] {
    this.m.keyboard.typeText(text);
    const codes: number[] = [];
    do codes.push(this.call('CHRIN').a); while (codes.at(-1) !== 13);
    return codes.slice(0, -1);
  }

  typeText(text: string): this {
    this.m.keyboard.typeText(text);
    while (this.m.keyboard.busy) this.frames(1);
    return this.frames(4);
  }

  cell(row: number, column: number): number {
    const i = MAP + row * 160 + column * 2;
    return this.m.ram[i] | (this.m.ram[i + 1] << 8);
  }

  // Text of a row; reversed characters appear between angle brackets.
  row(n: number): string {
    let text = '';
    for (let c = 0; c < 80; c++) {
      const g = this.cell(n, c) & 0xff;
      const letter = String.fromCharCode(g & 0x7f);
      text += g & 0x80 ? `<${letter}>` : letter;
    }
    return text.trimEnd();
  }

  get cursor(): [row: number, column: number] {
    const { x, y } = this.call('PLOT', { c: true });
    return [x, y];
  }
}

const CLEAR = 147;
const [UP, DOWN, LEFT, RIGHT, HOME, DEL, INST] = [145, 17, 157, 29, 19, 20, 148];

test('power-on with dirty RAM: title, READY. and cursor', () => {
  for (const standard of ['NTSC', 'PAL'] as const) {
    const p = new Rig({ standard }).powerOn();
    assert.match(p.row(1), /C24 BASIC 2\.5 +1024K RAM/);
    assert.equal(p.row(5), 'READY.');
    for (const r of [0, 2, 4, 7, 15, 24]) assert.equal(p.row(r), '', `row ${r}`);
    assert.equal(p.row(3), '63471 BYTES FOR PROGRAM,62463 FOR VARIABLES');
    const seen = new Set(Array.from({ length: 50 }, () => { p.frames(1); return p.row(6); }));
    assert.deepEqual([...seen].sort(), ['', '< >'], 'the cursor blinks');
  }
});

test('the first frame with video on is already right: no sprites, complete text rows', () => {
  const p = new Rig();
  while (!p.m.ppu.reg[0]) p.m.step();
  assert.equal(p.m.ppu.reg[0], 3);
  p.frames(1); // finishes the VBlank in which it was turned on
  const m = p.m;
  while (m.ppu.line < 200) m.step();
  assert.equal(Math.max(...m.ppu.spritesOnLine), 0);
  const [background] = m.ppu.rgba;
  assert.ok(m.ppu.pixels.subarray(0, 8 * 640).every((c) => c === background), 'the first row is empty');
});

test('at power-on Kernal and BASIC write only to their own memory', () => {
  const p = new Rig();
  const before = p.m.ram.slice();
  p.powerOn();
  const outside = new Set<string>();
  p.m.ram.forEach((v, i) => {
    if (v === before[i]) return;
    const own = (i >= 0x0200 && i < 0x0400) || (i >= 0x1f00 && i < 0x2000)
      || (i >= MAP && i < MAP + 4000)
      || (i >= 0x11000 && i < 0x13300)
      || i < 0x80 || (i >= PROGRAM - 1 && i < PROGRAM + 3)
      || (i >= 0x30100 && i < 0x30350) || (i >= 0x30700 && i < VARIABLES);
    if (!own) outside.add((i >> 8).toString(16));
  });
  assert.deepEqual([...outside], []);
});

test('CINT prepares font, reversed half, palettes and hidden sprites', () => {
  const { m } = new Rig().powerOn();
  const expected = new Uint8Array(0x2000);
  expandFont(expected, 0);
  assert.deepEqual(m.ram.slice(0x11000, 0x13000), expected);
  assert.equal(expected[128 * 32], 255 - FONT[0]);
  for (let i = 0; i < 128; i++) assert.equal(m.ram[0x13000 + i * 6 + 2], 200);
  for (let i = 8; i < 128; i += 8) assert.equal(m.ppu.palette[i], m.ppu.palette[0], 'same background');
  assert.equal(new Set(m.ppu.palette).size, 9, 'the background and 8 inks');
});

test('the entries preserve the registers of the caller, with 8 and 16 bits', () => {
  const p = new Rig().kernalOnly();
  // With these registers the device is 2, which is not there: the file entries give an error.
  const errors: Partial<Record<Entry, number>> = { OPEN: 5, CHKIN: 3, CHKOUT: 3, LOAD: 5, SAVE: 5 };
  for (const [m, xf] of [[false, false], [true, false], [false, true], [true, true]]) {
    for (const entry of ENTRIES) {
      if (entry === 'CHRIN') continue;
      const input = { a: 0x0241, x: xf ? 0x02 : 0x0402, y: 0x34, c: false, m, xf, i: true };
      const cpu = p.call(entry, input);
      const context = `${entry} m=${m} xf=${xf}`;
      assert.deepEqual([cpu.m, cpu.xf, cpu.i, cpu.d, cpu.dbr], [m, xf, true, 0x1234, 0x05], context);
      assert.equal(cpu.c, entry in errors, context);
      if (!['GETIN', 'RDTIM', 'READST'].includes(entry)) assert.equal(cpu.a, errors[entry] ?? 0x0241, context);
      if (entry !== 'RDTIM') assert.equal(cpu.x, input.x, context);
      assert.equal(cpu.y, 0x34, context);
    }
  }
});

test('the free entries of the jump table return with C = 1', () => {
  const p = new Rig().kernalOnly();
  for (let i = ENTRIES.length; i < 64; i++) assert.equal(p.callAddress(JUMP_TABLE + i * 4).c, true);
});

test('CHROUT writes every character and CHRIN reads it back', () => {
  const p = new Rig().kernalOnly();
  const ascii = Array.from({ length: 94 }, (_, i) => 33 + i);
  const highCodes = Array.from({ length: 95 }, (_, i) => 161 + i);
  for (const code of [...ascii, ...highCodes]) {
    if (code === 34) continue;
    p.print(CLEAR, code);
    const glyph = p.cell(0, 0) & 0xff;
    assert.equal(glyph, code < 127 ? code : HIGH_GLYPHS[code - 160], `code ${code}`);
    p.print(HOME);
    const [reread] = p.readLine();
    p.print(CLEAR, reread);
    assert.equal(p.cell(0, 0) & 0xff, glyph, `the code read back ${reread} gives the same glyph as ${code}`);
    if (code >= 161 && code < 224) {
      // The exceptions are the graphics characters that share their glyph with another.
      const first = 160 + HIGH_GLYPHS.indexOf(glyph);
      assert.equal(reread, glyph === 127 ? 255 : first);
    }
  }
});

test('a typed line comes back with the C64 codes', () => {
  const p = new Rig().kernalOnly();
  assert.deepEqual(p.readLine('print 10+2; però A\n'), [...'PRINT 10+2; PER'].map((l) => l.charCodeAt(0)).concat(242, 32, 193));
  assert.deepEqual(p.readLine('   \n'), [], 'trailing spaces do not count');
});

test('CHRIN does not read the prompt already written on the line', () => {
  const p = new Rig().kernalOnly().print(CLEAR, 'name? ');
  assert.deepEqual(p.readLine('ugo\n'), [...'UGO'].map((l) => l.charCodeAt(0)));
  p.print(13, 'previous row', 13);
  p.m.keyboard.typeKeys(...combination(String.fromCharCode(UP))!);
  assert.deepEqual(p.readLine('\n').length, 12, 'on another row it reads all of it');
});

test('colors, reverse and uppercase', () => {
  const p = new Rig().kernalOnly().print(CLEAR, 28, 'a', 18, 158, 'b', 146, 'c', 153, 'd');
  assert.deepEqual([0, 1, 2, 3].map((c) => p.cell(0, c)), [0x0241, 0x0700 + 0xc2, 0x0743, 0x0544]);
  p.print(18, 'x', 13, 'y');
  assert.equal(p.row(1), 'Y', 'RETURN turns off reverse');
});

test('cursor movements and PLOT', () => {
  const p = new Rig().kernalOnly().print(CLEAR);
  assert.deepEqual(p.cursor, [0, 0]);
  p.print(UP, LEFT);
  assert.deepEqual(p.cursor, [0, 0], 'there is no way out of the corner');
  p.print(DOWN, DOWN, RIGHT, LEFT, LEFT);
  assert.deepEqual(p.cursor, [1, 79]);
  p.print(RIGHT);
  assert.deepEqual(p.cursor, [2, 0]);
  p.call('PLOT', { x: 24, y: 79 });
  assert.deepEqual(p.cursor, [24, 79]);
  p.call('PLOT', { x: 25, y: 3 });
  p.call('PLOT', { x: 3, y: 80 });
  assert.deepEqual(p.cursor, [24, 79], 'outside the screen nothing happens');
  p.print(HOME);
  assert.deepEqual(p.cursor, [0, 0]);
});

test('the screen scrolls from the last row', () => {
  const p = new Rig().kernalOnly().print(CLEAR);
  for (let i = 0; i < 30; i++) p.print(`row ${i}`, 13);
  assert.equal(p.row(0), 'ROW 6');
  assert.equal(p.row(23), 'ROW 29');
  assert.equal(p.row(24), '');
  assert.deepEqual(p.cursor, [24, 0]);
});

test('a text takes up to two rows and is read back whole', () => {
  const p = new Rig().kernalOnly();
  for (const initial of [0, 24]) {
    p.print(CLEAR);
    p.call('PLOT', { x: initial, y: 0 });
    const text = 'abcdefghij'.repeat(12);
    assert.equal(String.fromCharCode(...p.readLine(`${text}\n`)), text.toUpperCase());
    const before = initial ? 23 : 0;
    assert.equal(p.row(before).length, 80);
    assert.equal(p.row(before + 1).length, 40);
    p.print(13);
    assert.deepEqual(p.cursor, [initial ? 24 : 2, 0], 'RETURN skips the whole text');
  }
  // Beyond 160 characters another text starts.
  p.print(CLEAR);
  assert.equal(p.readLine(`${'x'.repeat(165)}\n`).length, 5);
});

test('typing past column 80 the rows below shift', () => {
  const p = new Rig().kernalOnly().print(CLEAR, 13, 'below', HOME);
  p.readLine(`${'a'.repeat(83)}\n`);
  assert.deepEqual([p.row(1), p.row(2)], ['AAA', 'BELOW']);
  // A program, instead, can overwrite.
  p.print(CLEAR, 13, 'below', HOME, 'b'.repeat(82));
  assert.deepEqual([p.row(1), p.row(2)], ['BBLOW', '']);
});

test('DEL and INST', () => {
  const p = new Rig().kernalOnly().print(CLEAR, 'abcd', LEFT, LEFT, DEL);
  assert.equal(p.row(0), 'ACD');
  assert.deepEqual(p.cursor, [0, 1]);
  p.print(INST, INST);
  assert.equal(p.row(0), 'A  CD');
  p.print('x', DOWN, 'y');
  assert.equal(p.row(0), 'AX<Q>YD', 'in opened spaces controls are visible');
  p.print(CLEAR, 'x'.repeat(81), DEL, DEL);
  assert.deepEqual([p.row(0).length, p.row(1), p.cursor], [79, '', [0, 79]], 'DEL goes back up to the row above');
  // INST on a full row opens a second one, then stops at 160.
  p.print(CLEAR, 'y'.repeat(80));
  p.print(HOME, INST);
  assert.equal(p.row(1), 'Y');
  p.print(13, CLEAR, 'z'.repeat(159), 'w', HOME, INST); // RETURN closes the opened spaces
  assert.deepEqual([p.row(0)[0], p.row(1).at(-1)], ['Z', 'W']);
});

test('inside quotes controls are visible and are read back', () => {
  const p = new Rig().kernalOnly().print(CLEAR);
  p.m.keyboard.typeText('?"');
  p.m.keyboard.typeKeys(...combination(String.fromCharCode(CLEAR))!);
  p.m.keyboard.typeKeys(...combination(String.fromCharCode(28))!);
  p.m.keyboard.typeKeys(...combination(String.fromCharCode(RIGHT))!);
  assert.deepEqual(p.readLine('a"\n'), [63, 34, CLEAR, 28, RIGHT, 65, 34]);
  assert.equal(p.row(0), '?"<s><\\><]>A"');
});

test('GETIN: every key with every modifier gives the code of the table', () => {
  const p = new Rig().kernalOnly();
  const modifiers = [[], [position('SHIFT')], [position('C=')], [position('CTRL')]];
  const special = new Set(['SHIFT', 'RIGHT SHIFT', 'C=', 'CTRL'].map(position));
  for (let layer = 0; layer < 4; layer++) {
    for (let t = 0; t < 64; t++) {
      if (special.has(t)) continue;
      p.m.keyboard.typeKeys(...modifiers[layer], t);
      p.frames(5);
      const expected = KEY_CODES[layer * 64 + t];
      const cpu = p.call('GETIN');
      assert.equal(cpu.a, expected === 255 ? 0 : expected, `key ${t}, layer ${layer}`);
      assert.equal(cpu.z, cpu.a === 0);
    }
  }
  p.m.keyboard.typeKeys(position('RIGHT SHIFT'), position('A'));
  p.frames(5);
  assert.equal(p.call('GETIN').a, 193);
});

test('keyboard: overlapping keys, repetition and full buffer', () => {
  const p = new Rig().kernalOnly();
  const taken = () => {
    const codes: number[] = [];
    for (let a = p.call('GETIN').a; a; a = p.call('GETIN').a) codes.push(a);
    return String.fromCharCode(...codes);
  };
  const { keyboard } = p.m;
  keyboard.press('a', [position('A')]);
  p.frames(3);
  keyboard.press('b', [position('B')]);
  p.frames(3);
  keyboard.release('a');
  p.frames(3);
  keyboard.release('b');
  p.frames(30);
  assert.equal(taken(), 'AB', 'the second key is detected even if the first is still down');

  keyboard.press('c', [position('C')]);
  p.frames(20);
  assert.equal(taken(), 'C');
  p.frames(24);
  keyboard.release('c');
  p.frames(10);
  assert.match(taken(), /^C{4,6}$/, 'after 24 sixtieths it repeats every 4');

  // Fast typists press the next key when the one with SHIFT is still down.
  keyboard.press('1', combination('"')!);
  keyboard.press('2', combination('a')!);
  keyboard.press('3', combination('B')!);
  p.frames(10);
  keyboard.releaseAll();
  p.frames(10);
  assert.deepEqual([...taken()].map((l) => l.charCodeAt(0)), [34, 65, 194]);

  keyboard.typeText('0123456789XYZ');
  p.frames(60);
  assert.equal(taken(), '0123456789', 'the buffer holds 10 keys');
});

test('C= with SHIFT and CHR$(14) swap uppercase and lowercase', () => {
  const p = new Rig().kernalOnly();
  const letter = () => { p.m.keyboard.typeText('a'); p.frames(5); return p.call('GETIN').a; };
  assert.equal(letter(), 65);
  p.m.keyboard.typeKeys(position('SHIFT'), position('C='));
  p.frames(5);
  assert.equal(letter(), 193);
  p.print(142);
  assert.equal(letter(), 65);
  p.print(14);
  assert.equal(letter(), 193);
});

test('STOP reads the key even with interrupts disabled', () => {
  const p = new Rig().kernalOnly();
  assert.equal(p.call('STOP', { i: true }).z, false);
  p.m.keyboard.press('s', [position('STOP')]);
  p.m.keyboard.frame();
  assert.equal(p.call('STOP', { i: true }).z, true);
  p.frames(3);
  assert.equal(p.call('STOP').z, true);
  assert.equal(p.call('GETIN').a, 0, 'and empties the buffer');
});

test('the clock counts 60 times per second in NTSC and PAL', () => {
  for (const [standard, hz] of [['NTSC', 28_636_364 / 10], ['PAL', 28_375_160 / 10]] as const) {
    const p = new Rig({ standard }).kernalOnly();
    p.call('SETTIM', { a: 0xfffe, x: 0 });
    const start = p.m.cycles;
    p.frames(600);
    const { a, x } = p.call('RDTIM');
    const counted = (x << 16 | a) - 0xfffe;
    assert.ok(Math.abs(counted - (p.m.cycles - start) / hz * 60) < 1.5, `${standard}: ${counted}`);
  }
  const p = new Rig().kernalOnly();
  p.call('SETTIM', { a: 0x19ff, x: 0x4f });
  p.frames(3);
  const { a, x } = p.call('RDTIM');
  assert.ok(x === 0 && a < 5, 'at midnight it restarts');
});

test('CURSOR and STROUT', () => {
  const p = new Rig().kernalOnly().print(CLEAR);
  p.call('CURSOR', { a: 1 });
  p.frames(3);
  assert.equal(p.row(0), '< >');
  p.m.ram.set([72, 73, 13, 33, 0], 0x5fffe);
  p.call('STROUT', { a: 0xfffe, x: 5 });
  assert.deepEqual([p.row(0), p.row(1).slice(0, 1)], ['HI', '!'], 'the cursor leaves no trace');
  p.frames(3);
  p.call('CURSOR');
  assert.equal(p.row(1), '!');
});

test('screen and keyboard files with the Kernal entries', () => {
  const p = new Rig().kernalOnly().print(CLEAR);
  const openFile = (a: number, x: number, y = 0) => {
    p.call('SETLFS', { a, x, y });
    return p.call('OPEN');
  };
  assert.equal(openFile(5, 3).c, false);
  assert.equal(openFile(6, 0).c, false);
  assert.deepEqual([openFile(5, 3).c, p.call('OPEN').a], [true, 2], 'already open');
  assert.equal(p.call('CHKOUT', { a: 0x1234, x: 5 }).a, 0x1234);
  p.print('HELLO');
  assert.equal(p.call('CHKOUT', { x: 6 }).a, 7, 'the keyboard is not an output');
  assert.equal(p.call('CHKIN', { x: 6 }).c, false);
  assert.deepEqual(p.readLine('OK\n'), [...'OK'].map(kernalCode));
  p.call('CLOSE', { a: 5 });
  assert.equal(p.call('CHKOUT', { x: 5 }).a, 3, 'closed');
  assert.equal(p.call('CHKIN', { x: 6 }).c, false, 'the others stay');
  p.call('CLALL');
  assert.equal(p.call('CHKIN', { x: 6 }).a, 3);
  for (let i = 1; i <= 10; i++) assert.equal(openFile(i, 3).c, false);
  assert.equal(openFile(11, 3).a, 1, 'too many files');
  assert.equal(p.row(0), 'hellook');
});

test('SAVE and LOAD with the Kernal entries, in any bank', () => {
  const p = new Rig().kernalOnly();
  const { ram, recorder } = p.m;
  const name = [...'BLOCKS'].map(kernalCode);
  ram.set(name, 0x050000);
  const prepare = (y: number) => {
    p.call('SETMSG', { a: 0 });
    p.call('SETLFS', { a: 1, x: 1, y });
    p.call('SETNAM', { a: name.length, x: 0, y: 5 });
  };
  const data = Uint8Array.from({ length: 300 }, (_, i) => i * 37);
  ram.set(data, 0x07fe00);
  recorder.insert([]);
  recorder.press('REC');
  prepare(0);
  assert.deepEqual([p.call('SAVE', { a: 0xfe00, x: 0xfe00, y: 7 }).a, p.m.cpu.c], [14, true], 'nothing to record');
  assert.equal(p.call('SAVE', { a: 0xfe00, x: 0xff2c, y: 7 }).c, false);
  recorder.stop();
  recorder.rewind();
  recorder.press('PLAY');
  const { c, x, y } = p.call('LOAD', { a: 0, x: 0x4000, y: 9 });
  assert.deepEqual([c, x, y], [false, 0x4000 + 300, 9]);
  assert.deepEqual(ram.slice(0x094000, 0x094000 + 300), data);
  // The comparison finds a different byte and does not change the memory.
  for (const [switching, state] of [[0, 0], [1, 16]]) {
    recorder.stop();
    recorder.rewind();
    recorder.press('PLAY');
    ram[0x094010] ^= switching;
    const before = ram[0x094010];
    p.call('LOAD', { a: 1, x: 0x4000, y: 9 });
    assert.equal(p.call('READST').a & 0x10, state);
    assert.equal(ram[0x094010], before);
  }
  // Nothing is loaded past the end of the bank.
  recorder.stop();
  recorder.rewind();
  recorder.press('PLAY');
  assert.deepEqual([p.call('LOAD', { x: 0xff00, y: 9 }).c, p.m.cpu.a], [true, 16]);
});

test('COLOR changes one ink or the whole background', () => {
  const p = new Rig().kernalOnly();
  p.call('COLOR', { a: 0x1234, x: 9 });
  assert.equal(p.m.ppu.palette[9], 0x1234);
  p.call('COLOR', { a: 0x7abc, x: 128 });
  assert.deepEqual([0, 8, 56, 64, 9].map((i) => p.m.ppu.palette[i] === 0x7abc), [true, true, true, false, false]);
});

test('the vectors in RAM replace a routine', () => {
  const p = new Rig().kernalOnly();
  p.m.ram.set([0xe6, 0x40, 0x6b], 0x030000); // INC $40, RTL
  p.m.ram[0x1234 + 0x40] = 0;
  p.m.ram.set([0x00, 0x00, 0x03], vectorAddress('CHROUT'));
  p.call('CHROUT', { a: 65, m: true });
  assert.equal(p.m.ram[0x1234 + 0x40], 1);
  p.call('RESTOR');
  p.print(CLEAR, 'k');
  assert.equal(p.row(0), 'K');
});

test('a pasted listing reaches BASIC as it is written, in uppercase or lowercase', () => {
  const p = new Rig().powerOn().typeText(fromListing('new\n10 print "Hello";$ff\n20 PRINT "a"\nlist\nrun\n'));
  p.frames(10);
  const rows = Array.from({ length: 25 }, (_, r) => p.row(r)).filter((r) => r && r !== '< >');
  assert.deepEqual(rows.slice(-7), ['10 PRINT "Hello";$FF', '20 PRINT "a"', 'READY.', 'RUN', 'Hello 255', 'a', 'READY.']);
});

test('RUN/STOP with RESTORE restarts, RESTORE alone does not', () => {
  const p = new Rig().powerOn().typeText('10 ?"ok"\nabc');
  p.m.restore();
  p.frames(3);
  assert.equal(p.row(7).slice(0, 3), 'ABC');
  p.m.keyboard.press('s', [position('STOP')]);
  p.frames(1);
  p.m.restore();
  p.frames(3);
  p.m.keyboard.release('s');
  p.frames(5);
  assert.equal(p.row(1), 'READY.');
  assert.equal(p.typeText('run\n').row(3), 'OK', 'the program is still in memory');
});

test('BRK returns to READY.', () => {
  const p = new Rig().powerOn().typeText('abc');
  p.m.ram[0x040000] = 0;
  Object.assign(p.m.cpu, { pbr: 4, pc: 0, waiting: false });
  p.frames(8);
  assert.equal(p.row(1), 'READY.');
});

test('a cartridge starts with the screen off and, if it returns, BASIC starts', () => {
  const cartridge = new Uint8Array(0x10000);
  cartridge.set([0x43, 0x41, 0x52, 0x54]);
  // PHP, SEP #$20, LDA $D000, STA $020010, PLA, STA $020011, REP #$20, RTL
  cartridge.set([0x08, 0xe2, 0x20, 0xad, 0x00, 0xd0, 0x8f, 0x10, 0x00, 0x02, 0x68, 0x8f, 0x11, 0x00, 0x02, 0xc2, 0x20, 0x6b], 4);
  const p = new Rig({ cartridge }).powerOn();
  assert.equal(p.m.ram[0x020010], 0, 'screen off');
  assert.equal(p.m.ram[0x020011] & 0x34, 0x04, 'interrupts disabled, 16-bit registers');
  assert.equal(p.row(5), 'READY.');
  cartridge[3] = 0;
  assert.equal(new Rig({ cartridge }).powerOn().m.ram[0x020010] === 0, false, 'without the signature it does not start');
});

test('demo: colors within HBlank, 128 sprites, enough time, exit with RUN/STOP', () => {
  for (const standard of ['NTSC', 'PAL'] as const) {
    const p = new Rig({ standard }).powerOn().typeText('sys$804400\n').frames(10);
    const { m } = p;
    // The CPU must write the color before the line becomes visible: the
    // first 54 cycles are HBlank.
    let last = 0;
    const write = m.ppu.write.bind(m.ppu);
    m.ppu.write = (r, v) => {
      if (r === 0x0b && m.ppu.line < 200) last = Math.max(last, m.lineCycle);
      write(r, v);
    };
    let cpuLoad = 0;
    for (let i = 0; i < 60; i++) cpuLoad = Math.max(cpuLoad, m.runFrame());
    assert.ok(last > 0 && last <= 54, `color written at cycle ${last}`);
    assert.ok(cpuLoad < 0.9, `CPU busy at ${Math.round(cpuLoad * 100)}%`);
    assert.equal(Math.max(...m.ppu.skippedOnLine), 0);
    assert.ok(Math.max(...m.ppu.spritesOnLine) > 10);
    m.keyboard.press('s', [position('STOP')]);
    p.frames(4);
    m.keyboard.release('s');
    p.frames(10);
    assert.equal(p.row(1), 'READY.');
    assert.equal(p.typeText('?1\n').row(3), ' 1');
  }
});

test('a thousand random actions do not push the Kernal out of its bounds', () => {
  const p = new Rig().kernalOnly();
  let seed = 24;
  const testCase = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 16) % n; };
  const { ram } = p.m;
  const mapEnd = MAP + 4000;
  const before = ram.slice(mapEnd);
  const zeroPage = ram.slice(0, 0x0200);
  const controls = [13, UP, DOWN, LEFT, RIGHT, HOME, DEL, INST, INST, 18, 146, 34, 28, 255];
  for (let i = 0; i < 1000; i++) {
    if (testCase(50) === 0) p.call('PLOT', { x: testCase(26), y: testCase(81) });
    else if (testCase(40) === 0) p.readLine(`${'ab'.repeat(testCase(60))}\n`);
    else if (testCase(3) === 0) p.print(controls[testCase(controls.length)]);
    else p.print(...'x'.repeat(testCase(30)));
    const [row, column] = p.cursor;
    assert.ok(row < 25 && column < 80, `cursor at ${row}, ${column}`);
  }
  assert.deepEqual(ram.slice(mapEnd), before);
  assert.deepEqual(ram.slice(0, 0x0200), zeroPage);
});
