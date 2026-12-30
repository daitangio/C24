import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import {
  fromPrg, filesOf, pulsesOf, toPrg, readTap, writeTap, type TapeFile, type Pulses,
} from '../src/machine/tape.ts';
import { createZip, readZip } from '../src/page/zip.ts';

const ascii = (text: string) => Uint8Array.from(text, (l) => l.charCodeAt(0));
const textOf = (bytes: Uint8Array): string => String.fromCharCode(...bytes);
const PRG: TapeFile = { kind: 1, name: ascii('TRIAL'), start: 0x0801, data: Uint8Array.from({ length: 70 }, (_, i) => i * 29) };
const TAPE = pulsesOf(PRG);

// Encoding of a block written separately, following the description of the C64 format: a byte is
// long + medium, then 8 bits from the lowest and odd parity; 1 is medium + short, 0 short + medium.
const [S, M, L] = [352, 512, 672].map((micros) => (micros * 985_248) / 1e6);
const byteOf = (v: number): Pulses => {
  const bit = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => (v >> n) & 1);
  const parity = 1 - (bit.reduce((s, x) => s + x, 0) % 2);
  return [L, M, ...[...bit, parity].flatMap((x) => (x ? [M, S] : [S, M]))];
};
const blockOf = (data: Uint8Array): Pulses => [0x89, 0x09].flatMap((first) => [
  ...Array.from({ length: 50 }, () => S),
  ...Array.from({ length: 9 }, (_, i) => byteOf(first - i)).flat(),
  ...[...data].flatMap(byteOf), ...byteOf(data.reduce((s, x) => s ^ x, 0)), L, S,
]);

test('TAP files: writing, reading and versions', () => {
  const pulses = [384, 536, 680, 5_000_000, 8, 2048, 20_000_000];
  assert.deepEqual(readTap(writeTap(pulses)), [384, 536, 680, 5_000_000, 8, 2048, 0xffffff, 20_000_000 - 0xffffff]);
  const version0 = writeTap([384]).slice();
  version0[12] = 0;
  version0[20] = 0;
  assert.deepEqual(readTap(version0), [2040]);
  assert.throws(() => readTap(ascii('C16-TAPE-RAW12345678')), /TAP/);
  version0[12] = 2;
  assert.throws(() => readTap(version0), /version 2/);
});

test('a program becomes pulses and comes back the same, also as PRG', () => {
  const [match, ...others] = filesOf([...TAPE, 2_000_000, ...pulsesOf({ ...PRG, kind: 3, start: 0x2000, name: ascii('DUE') })]);
  assert.deepEqual([match.kind, textOf(match.name), match.start, match.data], [1, 'TRIAL', 0x0801, PRG.data]);
  assert.equal(others.length, 1);
  assert.deepEqual([others[0].kind, others[0].start, textOf(others[0].name)], [3, 0x2000, 'DUE']);
  assert.deepEqual(fromPrg(toPrg(PRG), PRG.name), PRG);
});

test('TAP files: header and pulses, byte by byte', () => {
  assert.deepEqual([...writeTap([384, 2040, 2048, 1])], [
    ...ascii('C64-TAPE-RAW'), 1, 0, 0, 0, // version 1
    7, 0, 0, 0, // length of the data
    48, 255, 0, 0, 8, 0, 1, // in eighths; from 2,048 cycles up, a zero and 3 bytes
  ]);
  const long = writeTap(Array.from({ length: 70_000 }, () => 384));
  assert.deepEqual([...long.subarray(16, 20)], [0x70, 0x11, 1, 0]);
});

test('a truncated TAP file gives the whole pulses it contains', () => {
  const file = writeTap([384, 536, 5_000_000]);
  assert.equal(file.length, 26);
  assert.deepEqual(readTap(file.subarray(0, 25)), [384, 536]);
  assert.deepEqual(readTap(file.subarray(0, 21)), [384]);
  assert.deepEqual(readTap(file.subarray(0, 20)), []);
  assert.throws(() => readTap(file.subarray(0, 19)), /Not a C64 TAP file/);
});

test('PRG files: address, kind and data', () => {
  const name = ascii('X');
  assert.deepEqual(fromPrg(Uint8Array.from([0x01, 0x08, 7]), name), { kind: 1, name, start: 0x0801, data: Uint8Array.from([7]) });
  const machine = fromPrg(Uint8Array.from([0x00, 0xc0, 0x60, 0xea]), name);
  assert.deepEqual([machine.kind, machine.start, [...machine.data]], [3, 0xc000, [0x60, 0xea]], 'it does not start as a BASIC program');
  assert.deepEqual([...toPrg(machine)], [0x00, 0xc0, 0x60, 0xea]);
  assert.throws(() => fromPrg(Uint8Array.from([0x01, 0x08]), name), /empty/);
});

test('the pulses of a program follow the C64 format', () => {
  const program: TapeFile = { kind: 3, name: ascii('A NAME OF EIGHTEEN'), start: 0x12fe, data: Uint8Array.from([0x00, 0xff, 0x5a]) };
  // Header: kind, start, end and 16 characters of the name; the rest of the 192 bytes is spaces.
  const header = new Uint8Array(192).fill(0x20);
  header.set([3, 0xfe, 0x12, 0x01, 0x13, ...ascii('A NAME OF EIGHTE')]);
  const classOf = (d: number) => (d < (S + M) / 2 ? 'S' : d < (M + L) / 2 ? 'M' : 'L');
  for (const d of new Set(pulsesOf(program))) {
    const nominal = { S, M, L }[classOf(d)];
    assert.ok(Math.abs(d / nominal - 1) < 0.12, `pulse of ${d} cycles`);
  }
  // What counts is the sequences: the length of the leaders is free.
  const shape = (pulses: Pulses) => pulses.map(classOf).join('').replace(/S{20,}/g, ' ').trim();
  assert.equal(shape(pulsesOf(program)), shape([...blockOf(header), ...blockOf(program.data), ...Array.from({ length: 50 }, () => S)]));
});

test('a data file is read from all its blocks, up to the zero', () => {
  const block = (kind: number, contents: Uint8Array) => {
    const b = new Uint8Array(192).fill(kind === 2 ? 0 : 0x20);
    b.set([kind, ...contents]);
    return blockOf(b);
  };
  const text = ascii('ABCDEFGH'.repeat(48).slice(0, 380));
  const tape = [
    ...block(4, ascii('\0\0\0\0DATA')), ...block(2, text.subarray(0, 191)), ...block(2, text.subarray(191)),
    ...pulsesOf(PRG),
  ];
  const [data, program, ...others] = filesOf(tape);
  assert.deepEqual([data.kind, textOf(data.name), data.start, data.from], [4, 'DATA', 0, 0]);
  assert.deepEqual(data.data, text);
  assert.deepEqual([textOf(program.name), program.data, others.length], ['TRIAL', PRG.data, 0]);
  // A full data block has no zero; that of a header without a name does.
  assert.equal(filesOf([...block(4, new Uint8Array(4)), ...block(2, text.subarray(0, 191))])[0].data.length, 191);
  assert.equal(filesOf(block(4, new Uint8Array(4)))[0].name.length, 0);
  // A header of an unknown kind is not a file.
  assert.deepEqual(filesOf(block(5, new Uint8Array(4))), []);
});

test('ZIP files: round trip, and reading compressed ones', async () => {
  const entries = [{ name: 'tape.tap', data: writeTap(TAPE) }, { name: 'perché.prg', data: Uint8Array.from([1, 2, 3]) }];
  const zip = new Uint8Array(await createZip(entries).arrayBuffer());
  assert.deepEqual(await readZip(zip), entries);
  // The same folder with a single compressed entry.
  const [before] = entries;
  const compressed = Uint8Array.from(deflateRawSync(before.data));
  const alone = new Uint8Array(await createZip([{ name: before.name, data: compressed }]).arrayBuffer());
  new DataView(alone.buffer).setUint16(alone.length - 22 - 46 - before.name.length + 10, 8, true);
  assert.deepEqual(await readZip(alone), [before]);
  await assert.rejects(readZip(Uint8Array.from([1, 2, 3])), /ZIP/);
});

test('ZIP files: headers, dates and CRC-32', async () => {
  // The CRC-32 of "123456789" is the public check value of the algorithm.
  const zip = new Uint8Array(await createZip([{ name: 'a.txt', data: ascii('123456789') }, { name: 'b', data: ascii('') }]).arrayBuffer());
  const v = new DataView(zip.buffer);
  assert.deepEqual([v.getUint32(0, true), v.getUint16(8, true)], [0x04034b50, 0], 'no compression');
  assert.deepEqual([v.getUint32(14, true), v.getUint32(18, true), v.getUint32(22, true)], [0xcbf43926, 9, 9]);
  const index = 30 + 5 + 9 + 30 + 1;
  assert.equal(v.getUint32(index, true), 0x02014b50);
  assert.equal(v.getUint32(index + 16, true), 0xcbf43926);
  const second = index + 46 + 5;
  assert.deepEqual([v.getUint32(second + 16, true), v.getUint32(second + 42, true)], [0, 44], 'CRC of an empty file and its position');
  const end = second + 46 + 1;
  assert.equal(zip.length, end + 22);
  assert.deepEqual([v.getUint16(end + 10, true), v.getUint32(end + 12, true), v.getUint32(end + 16, true)], [2, end - index, index]);
});

test('ZIP files from other programs: extra fields, comments and unknown compressions', async () => {
  // A 4-byte extra field in the head of each file, one of 6 and a comment in the index, a
  // comment at the end.
  const int16 = (n: number) => [n & 0xff, n >> 8];
  const long = (n: number) => [...int16(n & 0xffff), ...int16(n >>> 16)];
  const create = (method: number) => {
    const file: number[] = [];
    const index: number[] = [];
    for (const [name, data] of [['one', 'first'], ['two', 'second']]) {
      const sharedFields = [...int16(20), ...int16(0), ...int16(method), ...long(0), ...long(0), ...long(data.length), ...long(data.length), ...int16(3)];
      index.push(...long(0x02014b50), ...int16(20), ...sharedFields, ...int16(6), ...int16(4), ...int16(0), ...int16(0), ...long(0), ...long(file.length),
        ...ascii(name), 1, 2, 3, 4, 5, 6, ...ascii('note'));
      file.push(...long(0x04034b50), ...sharedFields, ...int16(4), ...ascii(name), 9, 9, 9, 9, ...ascii(data));
    }
    return Uint8Array.from([...file, ...index, ...long(0x06054b50), 0, 0, 0, 0, ...int16(2), ...int16(2),
      ...long(index.length), ...long(file.length), ...int16(7), ...ascii('at the end')]);
  };
  const entries = await readZip(create(0));
  assert.deepEqual(entries.map(({ name, data }) => [name, textOf(data)]), [['one', 'first'], ['two', 'second']]);
  await assert.rejects(readZip(create(12)), /compression/);
});
