import test from 'node:test';
import assert from 'node:assert/strict';
import { KEY_CODES, combination, fromListing, position, Keyboard } from '../src/machine/keyboard.ts';

const key = (name: string, ...others: string[]) => [name, ...others].map(position);
// Keys pressed in the matrix, in order of position.
const pressed = (t: Keyboard) => [...t.matrix].flatMap((row, r) => [0, 1, 2, 3, 4, 5, 6, 7].filter((b) => row & (1 << b)).map((b) => r * 8 + b));
const frames = (t: Keyboard, n: number) => Array.from({ length: n }, () => { t.frame(); return pressed(t); });

test('the matrix is that of the C64', () => {
  // Positions from the table of the C64 Kernal, from the Programmer's Reference Guide.
  const expected: [string, number][] = [
    ['DEL', 0], ['RETURN', 1], ['DOWN', 7], ['A', 10], ['SHIFT', 15], ['P', 41], ['HOME', 51], ['RIGHT SHIFT', 52],
    ['1', 56], ['CTRL', 58], ['SPACE', 60], ['C=', 61], ['Q', 62], ['STOP', 63],
  ];
  for (const [name, where] of expected) assert.equal(position(name), where, name);
  assert.throws(() => position('ESC'), /Unknown key: ESC/);
});

test('key codes: alone, with SHIFT, with C= and with CTRL', () => {
  const codes = (name: string) => [0, 1, 2, 3].map((k) => KEY_CODES[k * 64 + position(name)]);
  assert.deepEqual(codes('A'), [65, 193, 176, 1]);
  assert.deepEqual(codes('Q'), [81, 209, 171, 17]);
  assert.deepEqual(codes('RETURN').slice(0, 2), [13, 141]);
  assert.deepEqual(codes('HOME').slice(0, 2), [19, 147]);
  assert.deepEqual(['F1', 'F3', 'F5', 'F7'].map((f) => codes(f).slice(0, 2)), [[133, 137], [134, 138], [135, 139], [136, 140]]);
  // The 16 colors: CTRL and then C= with the keys from 1 to 8.
  assert.deepEqual([...'12345678'].map((n) => codes(n)[3]), [144, 5, 28, 159, 156, 30, 31, 158]);
  assert.deepEqual([...'12345678'].map((n) => codes(n)[2]), [129, 149, 150, 151, 152, 153, 154, 155]);
  assert.deepEqual([codes('9')[3], codes('0')[3]], [18, 146], 'reverse on and off');
  for (const name of ['SHIFT', 'RIGHT SHIFT', 'C=', 'CTRL']) assert.deepEqual(codes(name), [255, 255, 255, 255]);
});

test('every character finds its keys', () => {
  const expected: [string, number[]][] = [
    ['a', key('A')], ['z', key('Z')], ['A', key('SHIFT', 'A')], ['Z', key('SHIFT', 'Z')], ['7', key('7')], [' ', key('SPACE')], ['\n', key('RETURN')],
    ['!', key('SHIFT', '1')], ['"', key('SHIFT', '2')], ['?', key('SHIFT', '/')], ['[', key('SHIFT', ':')],
    ['{', key('CTRL', ',')], ['~', key('CTRL', '-')], ['è', key('C=', '.')], ['ù', key('C=', '=')],
    ['π', key('SHIFT', '↑')], ['^', key('↑')], ['\\', key('£')], ['£', key('£')],
  ];
  for (const [letter, keys] of expected) assert.deepEqual(combination(letter), keys, letter);
});

test('characters the C24 does not have are skipped, instead of becoming graphics characters', () => {
  for (const letter of ['€', 'ç', '°', '«', 'È', '日']) assert.equal(combination(letter), null, letter);
  const t = new Keyboard();
  assert.equal(t.busy, false);
  t.typeText('a€b');
  assert.deepEqual([t.pending, t.busy], [2, true]);
});

test('a listing loses uppercase outside quotes and swaps case inside them', () => {
  assert.equal(fromListing('10 PRINT "Hello, WORLD";a$'), '10 print "hELLO, world";a$');
  assert.equal(fromListing('PRINT "one"+B$+"Two'), 'print "ONE"+b$+"tWO', 'quotes may stay open');
  assert.equal(fromListing('A="x\nPRINT B'), 'a="X\nprint b', 'every line starts afresh');
});

test('a keystroke lasts two frames, and between two equal ones the key goes up', () => {
  const t = new Keyboard();
  t.typeText('aa');
  const [a, up] = [key('A'), [] as number[]];
  const seen = frames(t, 8);
  const start = seen.findIndex((v) => v.length);
  assert.deepEqual(seen.slice(start, start + 2), [a, a]);
  const second = seen.findIndex((v, i) => i > start + 1 && v.length);
  assert.ok(second - start >= 4, 'two frames down and at least two up');
  assert.deepEqual(seen.slice(start + 2, second), Array.from({ length: second - start - 2 }, () => up));
  assert.equal(frames(t, 4).at(-1)?.length, 0);
  assert.equal(t.busy, false);
});

test('a typed RUN/STOP lasts ten frames, because BASIC checks it rarely', () => {
  const t = new Keyboard();
  t.typeKeys(position('STOP'));
  assert.equal(frames(t, 20).filter((v) => v.length).length, 10);
});

test('a held key stays down until released, even if the browser repeats it', () => {
  const t = new Keyboard();
  t.press('KeyA', key('A'));
  t.press('KeyA', key('A'));
  assert.ok(frames(t, 50).every((v) => v.length === 1));
  t.release('KeyA');
  assert.deepEqual(frames(t, 1), [[]]);
  assert.equal(frames(t, 10).flat().length, 0, 'the repetition left no other keystrokes');
  // Pressed and released between one frame and the next: the Kernal must still see it.
  t.press('KeyB', key('B'));
  t.release('KeyB');
  assert.equal(frames(t, 6).filter((v) => v.length).length, 2);
  // When the page loses focus all of them go up.
  t.press('KeyC', key('C'));
  t.press('KeyD', key('D'));
  assert.equal(frames(t, 5).at(-1)?.length, 2);
  t.releaseAll();
  assert.equal(frames(t, 3).at(-1)?.length, 0);
});

test('when typing fast SHIFT applies only to its own key', () => {
  const t = new Keyboard();
  t.press('KeyA', key('SHIFT', 'A'));
  t.press('KeyB', key('B'));
  const seen = frames(t, 6);
  assert.deepEqual(seen[0], key('A', 'SHIFT'), 'one keystroke at a time');
  assert.deepEqual(seen.at(-1), key('A', 'B'), 'with B the SHIFT of A no longer counts');
  t.press('KeyC', key('C=', 'C'));
  assert.deepEqual(frames(t, 3).at(-1), key('A', 'C', 'B', 'C=').sort((x, y) => x - y));
});

test('the matrix can be read from the rows and from the columns', () => {
  const t = new Keyboard();
  t.press('x', key('SHIFT', 'A')); // A: line 1, bit 2; SHIFT: line 1, bit 7
  t.frame();
  assert.deepEqual(t.pins(0xff, 0xff), [0xff, 0xff], 'no line low');
  assert.deepEqual(t.pins(0xfd, 0xff), [0xfd, 0x7b]);
  assert.deepEqual(t.pins(0xfe, 0xff), [0xfe, 0xff], 'line of other keys');
  assert.deepEqual(t.pins(0x00, 0xff), [0x00, 0x7b]);
  assert.deepEqual(t.pins(0xff, 0xfb), [0xfd, 0xfb], 'the other way, from port B to A');
  assert.deepEqual(t.pins(0xff, 0xfe), [0xff, 0xfe]);
});
