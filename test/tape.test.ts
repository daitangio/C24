import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Terminal } from '../tools/basic.ts';
import { moduleSource } from '../tools/build-examples.ts';
import { EXAMPLES } from '../src/demo/examples.ts';
import {
  TAP_CLOCK, filesOf, pulsesOf, type TapeFile, type Pulses,
} from '../src/machine/tape.ts';
import { position } from '../src/machine/keyboard.ts';
import { BASIC_MEMORY } from '../src/rom/basic.ts';

const ascii = (text: string): Uint8Array => Uint8Array.from(text, (l) => l.charCodeAt(0));
const textOf = (bytes: Uint8Array): string => String.fromCharCode(...bytes);
const clean = (text: string): string => text.split('\n').map((r) => r.trimEnd()).filter((r) => r !== '' && r !== 'READY.').join('\n');
const output = (t: Terminal, text: string): string => clean(t.typeText(text));

function withTape(pulses: Pulses, t = new Terminal()): Terminal {
  t.m.recorder.insert(pulses);
  t.m.recorder.press('PLAY');
  return t;
}
// Records what the commands write and returns the tape.
function record(commands: string, t = new Terminal()): Pulses {
  const { recorder } = t.m;
  recorder.insert([]);
  recorder.press('REC');
  t.typeText(commands);
  recorder.stop();
  return recorder.extract();
}

const PROGRAM = '10 PRINT "HELLO"\n20 FOR I=1 TO 3:PRINT I;:NEXT\n30 REM ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const PRG = ((): TapeFile => {
  const t = new Terminal();
  t.typeText(PROGRAM);
  const { ram } = t.m;
  let end: number = BASIC_MEMORY.PROGRAM;
  while (ram[end + 1]) end = 0x20000 | ram[end] | (ram[end + 1] << 8);
  return { kind: 1, name: ascii('TRIAL'), start: 0x0801, data: ram.slice(BASIC_MEMORY.PROGRAM, end + 2) };
})();
const TAPE = pulsesOf(PRG);

// Position, on the tape above, of pulse n of byte b of copy c of the data.
const BYTE = 20;
const copyStart = (c: 0 | 1): number => {
  const copyLength = (9 + PRG.data.length + 1) * BYTE + 2 + 60;
  return TAPE.length - 500 - 2 * copyLength + c * copyLength;
};
const pulseOf = (c: 0 | 1, b: number, n: number): number => copyStart(c) + (9 + b) * BYTE + n;

test('SAVE writes in the C64 format and LOAD reads it back, in NTSC and PAL', () => {
  for (const standard of ['NTSC', 'PAL'] as const) {
    const t = new Terminal({ standard });
    t.typeText(PROGRAM);
    const pulses = record('SAVE "TRIAL"', t);
    const [file, ...others] = filesOf(pulses);
    assert.deepEqual([file.kind, textOf(file.name), file.start, file.data], [1, 'TRIAL', 0x0801, PRG.data]);
    assert.equal(others.length, 0);
    // Pulses of 352, 512 and 672 µs, on average. The clock interrupt may shift one of them.
    const micros = pulses.map((d) => (d / TAP_CLOCK) * 1e6);
    for (const [duration, from, a] of [[352, 280, 430], [512, 432, 590], [672, 592, 760]]) {
      const own = micros.filter((d) => d > from && d < a);
      const mean = own.reduce((s, d) => s + d, 0) / own.length;
      assert.ok(own.length > 500 && Math.abs(mean / duration - 1) < 0.05, `${standard} ${duration}: ${mean}`);
    }
    const shorts = micros.findIndex((d) => d > 432 && d < 2000);
    assert.ok(Math.abs(shorts - 28_000) < 5, '10 seconds of short pulses');

    assert.equal(output(withTape(pulses, t), 'NEW\nLOAD'), 'SEARCHING\nFOUND TRIAL\nLOADING');
    assert.equal(output(t, 'LIST'), PROGRAM);
    assert.equal(output(t, 'RUN'), 'HELLO\n 1  2  3');
    assert.equal(t.m.recorder.turning, false, 'the motor stops');
  }
});

test('LOAD follows the speed of the tape', () => {
  let seed = 7;
  const testCase = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 2 ** 32 - 0.5; };
  const oscillate = (part: number, hertz: number) => {
    let time = 0;
    return TAPE.map((d) => { time += d; return d * (1 + part * Math.sin((time / TAP_CLOCK) * hertz * 2 * Math.PI)); });
  };
  const cases: [string, Pulses][] = [
    ['three quarters', TAPE.map((d) => d / 0.75)], ['five quarters', TAPE.map((d) => d / 1.25)],
    ['5% once per second', oscillate(0.05, 1)], ['8% six times per second', oscillate(0.08, 6)],
    ['45 µs noise', TAPE.map((d) => d + testCase() * 90)],
  ];
  for (const [name, pulses] of cases) {
    const t = withTape(pulses);
    assert.equal(output(t, 'LOAD'), 'SEARCHING\nFOUND TRIAL\nLOADING', name);
    assert.equal(output(t, 'LIST'), PROGRAM, name);
  }
});

test('LOAD corrects damaged bytes with the second copy', () => {
  const damage = (...from: number[]) => {
    const n = [...TAPE];
    for (const i of from) n.fill(500, i, i + 4);
    return n;
  };
  const gap = (from: number, count: number) => {
    const lost = TAPE.slice(from, from + count).reduce((s, d) => s + d, 0);
    return [...TAPE.slice(0, from), lost, ...TAPE.slice(from + count)];
  };
  const cases: [string, Pulses][] = [
    ['one byte', damage(pulseOf(0, 5, 6))],
    ['different bytes in the two copies', damage(pulseOf(0, 5, 6), pulseOf(1, 9, 6), pulseOf(0, 30, 2))],
    ['the check byte', damage(pulseOf(0, PRG.data.length, 6))],
    ['a marker', damage(pulseOf(0, 12, 0))],
    ['a gap of 5 bytes', gap(pulseOf(0, 20, 9), 100)],
    ['a gap in the second copy', gap(pulseOf(1, 20, 9), 100)],
    ['start of the first copy', TAPE.map((d, i) => (i >= copyStart(0) - 10 && i < copyStart(0) + 230 ? 384 : d))],
    ['end of the first copy', TAPE.map((d, i) => (i >= pulseOf(0, 40, 0) && i < copyStart(1) - 60 ? 500 : d))],
  ];
  for (const [name, pulses] of cases) {
    const t = withTape(pulses);
    assert.equal(output(t, 'LOAD'), 'SEARCHING\nFOUND TRIAL\nLOADING', name);
    assert.equal(output(t, 'LIST'), PROGRAM, name);
  }
  const t = withTape(damage(pulseOf(0, 5, 6), pulseOf(1, 5, 6)));
  assert.equal(output(t, 'LOAD'), 'SEARCHING\nFOUND TRIAL\nLOADING\n?LOAD ERROR', 'the same byte in both copies');
  assert.equal(Number(output(t, 'PRINT ST AND 16')), 16);
});

test('a damaged header is skipped', () => {
  const start = 5000;
  const broken = [...TAPE];
  for (const c of [0, 1]) broken.fill(500, start + c * (202 * BYTE + 62) + 400, start + c * (202 * BYTE + 62) + 404);
  const t = withTape([...broken, 2_000_000, ...pulsesOf({ ...PRG, name: ascii('VALID') })]);
  assert.equal(output(t, 'LOAD'), 'SEARCHING\nFOUND VALID\nLOADING');
});

test('several programs on a tape: search by name, VERIFY and end of tape', () => {
  const t = new Terminal();
  const tape = record('10 PRINT "ONE"\nSAVE "ONE"\n10 PRINT "TWO"\nSAVE "TWO",1,1\n10 PRINT "THREE"\nSAVE "THREE",1,2', t);
  assert.deepEqual(filesOf(tape).map((f) => [f.kind, textOf(f.name)]), [[1, 'ONE'], [3, 'TWO'], [1, 'THREE']]);
  assert.equal(output(withTape(tape, t), 'VERIFY "TH"'), 'SEARCHING FOR TH\nFOUND ONE\nFOUND TWO\nFOUND THREE\nVERIFYING\nOK');
  assert.equal(output(withTape(tape, t), 'LOAD "TWO"\nRUN\nLOAD "FOUR"'),
    'SEARCHING FOR TWO\nFOUND ONE\nFOUND TWO\nLOADING\nTWO\nSEARCHING FOR FOUR\nFOUND THREE\n?FILE NOT FOUND ERROR');
  assert.equal(output(withTape(tape, t), '10 PRINT "TWA"\nVERIFY "TWO"'), 'SEARCHING FOR TWO\nFOUND ONE\nFOUND TWO\nVERIFYING\n?VERIFY ERROR');
  assert.equal(output(t, 'LIST'), '10 PRINT "TWA"', 'VERIFY does not change the program');
});

test('LOAD in a program restarts from the beginning and keeps the variables', () => {
  const tape = record('10 PRINT "SECOND";A;B$:X$="FRESH":PRINT X$\nSAVE "TWO"');
  const t = withTape(tape);
  assert.equal(output(t, '10 A=5:B$="TEXT":LOAD "TWO"\n20 PRINT "NEVER"\nRUN'), 'SECOND 5 TEXT\nFRESH');
});

test('machine language: header address in bank 0, only in free memory', () => {
  const code = Uint8Array.from([0xa9, 7, 0, 0x8f, 1, 5, 0, 0x6b]); // LDA #7, STA $000501, RTL
  const a = (start: number, data = code) => pulsesOf({ kind: 3, name: ascii('ML'), start, data });
  const t = withTape(a(0x2000));
  assert.equal(output(t, '10 IF A=0 THEN A=1:LOAD "ML",1,1\n20 SYS $2000:PRINT PEEK($501)\nRUN'), ' 7');
  for (const start of [0x0200, 0x11f9, 0x1ff0, 0xcff9]) {
    assert.match(output(withTape(a(start), t), 'LOAD'), /\?OUT OF MEMORY ERROR$/, start.toString(16));
  }
  assert.match(output(withTape(a(0x11f8), t), 'LOAD'), /LOADING$/);
  assert.equal(output(t, 'PRINT PEEK($11FF)\nLIST 10').split('\n')[0], ' 107', 'the program in memory stays');
});

test('a large program arrives whole and the second copy is not needed', () => {
  const data = Uint8Array.from({ length: 6000 }, (_, i) => (i * 7 + (i >> 8)) & 0xff);
  const t = withTape(pulsesOf({ kind: 3, name: ascii('DATA'), start: 0x3000, data }));
  const start = t.m.cycles;
  assert.match(t.typeText('LOAD'), /LOADING/);
  assert.deepEqual(t.m.ram.slice(0x3000, 0x3000 + data.length), data);
  const seconds = (t.m.cycles - start) / 2_863_636;
  assert.ok(seconds > 55 && seconds < 65, `${seconds} seconds`);
});

test('data files: PRINT#, INPUT#, GET#, ST and CMD', () => {
  const write = `10 OPEN 1,1,1,"DATA"
20 FOR I=1 TO 40:PRINT#1,"LINE";I:NEXT
30 PRINT#1,"A,B":PRINT#1:PRINT#1,"LAST";
40 CLOSE 1:PRINT "WRITTEN"`;
  const t = new Terminal();
  t.typeText(write);
  const tape = record('RUN', t);
  const [file] = filesOf(tape);
  const rows = Array.from({ length: 40 }, (_, i) => `LINE ${i + 1} \r`).join('');
  assert.deepEqual([file.kind, textOf(file.name), textOf(file.data)], [4, 'DATA', `${rows}A,B\r\rLAST`]);

  t.typeText(`NEW
10 OPEN 1,1,0,"DATA"
20 INPUT#1,A$:N=N+1:IF N=1 OR N>39 THEN PRINT N;"[";A$;"]";ST
30 IF ST=0 THEN 20
40 CLOSE 1`);
  assert.deepEqual(output(withTape(tape, t), 'RUN').split('\n'),
    [' 1 [LINE 1 ] 0', ' 40 [LINE 40 ] 0', ' 41 [A] 0', ' 42 [LAST] 64']);
  t.typeText('20 GET#1,A$:N=N+1:B$=RIGHT$(B$+A$,4)\n40 PRINT N;B$:CLOSE 1');
  assert.equal(output(withTape(tape, t), 'RUN'), ` ${file.data.length} LAST`);

  const listing = record('OPEN 1,1,1,"LISTING"\nCMD 1:LIST\nPRINT#1:CLOSE 1', t);
  assert.match(textOf(filesOf(listing)[0].data), /\r10 OPEN 1,1,0,"DATA"\r20 GET#1/);
});

test('keyboard and screen as files, and file errors', () => {
  const t = new Terminal();
  assert.equal(output(t, '10 OPEN 1,0:OPEN 2,3:INPUT#1,A$:PRINT#2,"<";A$;">":CLOSE 1:CLOSE 2\nRUN\nWITHOUT PROMPT'), '<WITHOUT PROMPT>');
  const cases: [string, string][] = [
    ['PRINT#1,A', 'FILE NOT OPEN'], ['OPEN 1,3:OPEN 1,3', 'FILE OPEN'], ['OPEN 1,8', 'DEVICE NOT PRESENT'],
    ['OPEN 0,3', 'NOT INPUT FILE'], ['OPEN 1,0:PRINT#1,A', 'NOT OUTPUT FILE'], ['LOAD "X",8', 'DEVICE NOT PRESENT'],
    ['SAVE "X",3', 'ILLEGAL DEVICE NUMBER'], ['FOR I=1 TO 11:OPEN I,3:NEXT', 'TOO MANY FILES'], ['CMD 5', 'FILE NOT OPEN'],
  ];
  for (const [row, error] of cases) assert.equal(output(t, `CLR:${row}`), `?${error} ERROR`, row);
  assert.equal(output(t, 'CLOSE 7:PRINT "OK"'), 'OK');
});

test('PRESS PLAY, motor and RUN/STOP', () => {
  const t = new Terminal();
  const { recorder, keyboard, ram } = { recorder: t.m.recorder, keyboard: t.m.keyboard, ram: t.m.ram };
  const frames = (n: number) => { for (let i = 0; i < n; i++) t.m.runFrame(); };
  recorder.insert(TAPE);
  assert.throws(() => t.typeText('LOAD', 60), /does not end/);
  assert.match(t.written, /PRESS PLAY ON TAPE$/);
  recorder.press('PLAY');
  t.run();
  assert.match(t.written, /PRESS PLAY ON TAPE\nOK\nSEARCHING\nFOUND TRIAL +\nLOADING\nREADY\.\n$/);

  // The motor stays stopped until the key goes up; then it runs even without LOAD.
  ram.set([0x58, 0xcb, 0x80, 0xfd], 0x40000); // CLI, WAI, BRA: lets the Kernal work
  Object.assign(t.m.cpu, { pbr: 4, pc: 0 });
  frames(5);
  assert.equal(recorder.turning, false);
  recorder.press('REWIND');
  frames(12);
  assert.equal(recorder.turning, true);
  frames(120);
  assert.deepEqual([recorder.key, recorder.seconds], [null, 0], 'at the end the key pops up');

  const other = withTape(TAPE);
  assert.throws(() => other.typeText('A=1:LOAD', 200), /does not end/);
  other.m.keyboard.press('stop', [position('STOP')]);
  other.run(60);
  assert.match(other.written, /SEARCHING\nBREAK\nREADY\.\n$/);
  assert.equal(other.m.recorder.turning, false);
  other.m.keyboard.release('stop');
  for (let i = 0; i < 15; i++) other.m.keyboard.frame();
  assert.equal(output(other, 'PRINT A'), ' 1');
  assert.equal(keyboard.busy, false);
});

test('the clock keeps running while reading', () => {
  const t = withTape(pulsesOf({ kind: 3, name: ascii('X'), start: 0x3000, data: new Uint8Array(200) }));
  const start = t.m.cycles;
  t.typeText('TI$="000000":LOAD');
  const seconds = (t.m.cycles - start) / 2_863_636;
  const values = Number(output(t, 'PRINT TI')) / 60;
  assert.ok(Math.abs(values - seconds) < 0.2, `${values} instead of ${seconds}`);
});

test('the example tape of the page matches the listings in examples/', () => {
  assert.equal(readFileSync(new URL('../src/demo/examples.ts', import.meta.url), 'utf8'), moduleSource());
  assert.ok(Object.keys(EXAMPLES).length >= 4);
});
