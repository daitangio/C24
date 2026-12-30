// Tape formats: TAP files, programs to pulses and back.
//
// The encoding of the programs and their search on the tape derive from c64util 1.6.0 by
// Shayan Ostadhassan, under the MIT license (see LICENSE-c64util.txt in this folder).
//   https://github.com/shayanoh/c64util, files tapePulseGeneratorKernal and tapePulseDecoder
// Here there is only the Kernal format, without turbo loaders, and reading also returns
// the data files.
//
// A tape is a list of durations, one per pulse, in the unit of TAP files: clock cycles of
// the PAL C64.

export const TAP_CLOCK = 985_248;
export type Pulses = number[];

const SIGNATURE = 'C64-TAPE-RAW';
const TAP_HEADER_LENGTH = 20;
const VERY_LONG = 255 * 8; // in version 0 TAPs, a 0 only says "more than this"

export function readTap(file: Uint8Array): Pulses {
  if (file.length < TAP_HEADER_LENGTH || String.fromCharCode(...file.subarray(0, 12)) !== SIGNATURE) {
    throw new Error('Not a C64 TAP file');
  }
  const version = file[12];
  if (version > 1) throw new Error(`TAP files of version ${version} are not supported`);
  const pulses: Pulses = [];
  for (let i = TAP_HEADER_LENGTH; i < file.length; i++) {
    if (file[i] !== 0) {
      pulses.push(file[i] * 8);
    } else if (version === 0) {
      pulses.push(VERY_LONG);
    } else {
      if (i + 3 >= file.length) break;
      pulses.push(file[i + 1] | (file[i + 2] << 8) | (file[i + 3] << 16));
      i += 3;
    }
  }
  return pulses;
}

export function writeTap(pulses: Pulses): Uint8Array<ArrayBuffer> {
  const data: number[] = [];
  for (const duration of pulses) {
    const eight = Math.max(1, Math.round(duration / 8));
    if (eight < 256) {
      data.push(eight);
    } else {
      for (let remainder = Math.round(duration); remainder > 0; remainder -= 0xffffff) {
        const d = Math.min(remainder, 0xffffff);
        data.push(0, d & 0xff, (d >> 8) & 0xff, d >> 16);
      }
    }
  }
  const file = new Uint8Array(TAP_HEADER_LENGTH + data.length);
  file.set([...SIGNATURE].map((l) => l.charCodeAt(0)));
  file[12] = 1;
  new DataView(file.buffer).setUint32(16, data.length, true);
  file.set(data, TAP_HEADER_LENGTH);
  return file;
}

// Header kinds: 1 relocatable program, 3 fixed address, 4 data file.
export interface TapeFile { kind: 1 | 3 | 4; name: Uint8Array; start: number; data: Uint8Array }
// A file found on a tape, and the pulse it starts from.
export interface FoundFile extends TapeFile { from: number }

const SHORT = 48 * 8;
const MEDIUM = 67 * 8;
const LONG = 85 * 8;
const HEADER_LENGTH = 192;
const NAME_LENGTH = 16;
const SPACE = 0x20;

// A program ready to be read with LOAD. The leaders are shorter than those of a real SAVE,
// but they are enough.
export function pulsesOf({ kind, name, start, data }: TapeFile): Pulses {
  const pulses: Pulses = [];
  const shorts = (n: number) => { for (let i = 0; i < n; i++) pulses.push(SHORT); };
  const byte = (v: number) => {
    pulses.push(LONG, MEDIUM);
    let parity = 1;
    for (let i = 0; i < 8; i++) {
      const bit = (v >> i) & 1;
      parity ^= bit;
      pulses.push(...(bit ? [MEDIUM, SHORT] : [SHORT, MEDIUM]));
    }
    pulses.push(...(parity ? [MEDIUM, SHORT] : [SHORT, MEDIUM]));
  };
  const block = (contents: Uint8Array) => {
    for (const first of [0x89, 0x09]) {
      for (let i = 0; i < 9; i++) byte(first - i);
      contents.forEach(byte);
      byte(contents.reduce((sum, b) => sum ^ b, 0));
      pulses.push(LONG, SHORT);
      shorts(60);
    }
  };
  const header = new Uint8Array(HEADER_LENGTH).fill(SPACE);
  const end = start + data.length;
  header.set([kind, start & 0xff, start >> 8, end & 0xff, end >> 8, ...name.subarray(0, NAME_LENGTH)]);
  shorts(5000);
  block(header);
  shorts(1500);
  block(data);
  shorts(500);
  return pulses;
}

const BASIC_START = 0x0801;

// A PRG file starts with its address. If it is the BASIC one, it is a BASIC program.
export function fromPrg(prg: Uint8Array, name: Uint8Array): TapeFile {
  if (prg.length < 3) throw new Error('The PRG file is empty');
  const start = prg[0] | (prg[1] << 8);
  return { kind: start === BASIC_START ? 1 : 3, name, start, data: prg.subarray(2) };
}

export function toPrg({ start, data }: TapeFile): Uint8Array<ArrayBuffer> {
  const prg = new Uint8Array(data.length + 2);
  prg.set([start & 0xff, start >> 8]);
  prg.set(data, 2);
  return prg;
}

// ---- From tape to files -------------------------------------------------------------------
const MAX_SHORT = 460;
const MAX_MEDIUM = 608;
const MAX_LONG = 10_000;
type PulseClass = 'S' | 'M' | 'L' | '-';
const classOf = (d: number): PulseClass => (d <= MAX_SHORT ? 'S' : d <= MAX_MEDIUM ? 'M' : d <= MAX_LONG ? 'L' : '-');

// The files written on the tape, read from the first copy of each block. It does not
// correct errors: it is meant for the emulator's own tapes, which have none.
export function filesOf(pulses: Pulses): FoundFile[] {
  const classes = pulses.map(classOf).join('');
  const blocks: Uint8Array[] = [];
  const starts: number[] = [];
  for (const match of classes.matchAll(/S{10,}(?=LM)/g)) {
    const bytes: number[] = [];
    let i = match.index + match[0].length;
    for (; classes.startsWith('LM', i); i += 20) {
      const bit = classes.slice(i + 2, i + 18).match(/SM|MS/g);
      if (bit?.length !== 8) break;
      bytes.push(bit.reduce((v, b, n) => v | (b === 'MS' ? 1 << n : 0), 0));
    }
    if (bytes[0] !== 0x89 || bytes[8] !== 0x81) continue;
    blocks.push(Uint8Array.from(bytes.slice(9, -1)));
    starts.push(match.index);
  }
  const files: FoundFile[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const [kind] = b;
    if (b.length !== HEADER_LENGTH || (kind !== 1 && kind !== 3 && kind !== 4)) continue;
    let length = NAME_LENGTH;
    while (length > 0 && b[4 + length] === SPACE) length--;
    const entry = { kind, name: b.slice(5, 5 + length), start: kind === 4 ? 0 : b[1] | (b[2] << 8), from: starts[i] } as const;
    if (kind !== 4) {
      const data = blocks[++i];
      if (data) files.push({ ...entry, data });
      continue;
    }
    const data: number[] = [];
    while (blocks[i + 1]?.length === HEADER_LENGTH && blocks[i + 1][0] === 2) data.push(...blocks[++i].subarray(1));
    const end = data.indexOf(0);
    files.push({ ...entry, data: Uint8Array.from(end < 0 ? data : data.slice(0, end)) });
  }
  return files;
}
