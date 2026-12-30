// BASIC without screen or keyboard: lines reach CHRIN from the text and what the program
// writes comes back as text. It is much faster than typing keys one by one.
// The tests use it; from the command line it runs a program:
//   npm run basic -- program.bas
// The file contains what you would type on the keyboard. If RUN is missing it is added, and
// the lines after RUN answer the INPUTs.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { C24, type Options } from '../src/machine/c24.ts';
import { kernalCode } from '../src/machine/keyboard.ts';
import { ROM } from '../src/rom/rom.ts';
import { entryAddress, INPUT_DEVICE, OUTPUT_DEVICE } from '../src/rom/kernal.ts';

const CHRIN = entryAddress('CHRIN');
const CHROUT = entryAddress('CHROUT');
const GETIN = entryAddress('GETIN');
const TAPE = 1;  // device
const RIGHT = 29; // follows every number written by PRINT

// In the text uppercase is uppercase, while kernalCode starts from the pressed key. Pi is
// typed as 222 and read back from the screen as 255.
function code(l: string): number {
  if (l === 'π') return 255;
  return kernalCode(l === l.toLowerCase() ? l.toUpperCase() : l.toLowerCase());
}

function letter(c: number): string {
  if (c === 13) return '\n';
  if (c === RIGHT) return ' ';
  if (c === 255) return 'π';
  if (c >= 193 && c <= 218) return String.fromCharCode(c - 96);
  return (c & 0x7f) >= 32 && c < 128 ? String.fromCharCode(c) : `{${c}}`;
}

export class Terminal {
  readonly m: C24;
  written = '';
  // Codes GETIN finds in the buffer, one per call.
  keys: number[] = [];
  private rows: number[] = [];

  // Powers on the machine and waits for BASIC to ask for a line.
  constructor(options: Partial<Options> = {}) {
    this.m = new C24({ rom: ROM, ...options });
    this.m.ppu.drawing = false;
    this.run();
  }

  // Goes on until BASIC asks for a line that is not there. The limit is in frames.
  run(limit = 60 * 600): void {
    const { cpu, ram, ppu, keyboard } = this.m;
    let { frames } = ppu;
    const end = frames + limit;
    while (frames < end) {
      if (ppu.frames !== frames) {
        frames = ppu.frames;
        keyboard.frame();
      }
      if (cpu.stopped) throw new Error('The CPU has stopped');
      const entry = cpu.pbr === 0 ? cpu.pc : 0;
      const reading = ram[INPUT_DEVICE] === 0;
      if (reading && (entry === CHRIN || (entry === GETIN && this.keys.length > 0))) {
        const c = entry === CHRIN ? this.rows.shift() : this.keys.shift();
        if (c === undefined) return;
        this.returnWith(c);
        continue;
      }
      const { a, s } = cpu;
      this.m.step();
      if (cpu.s !== s) continue; // an interrupt fired: the entry starts later
      if (entry === CHROUT && ram[OUTPUT_DEVICE] !== TAPE) this.written += letter(a & 0xff);
    }
    throw new Error(`The program does not end. It wrote: ${this.written.slice(-300)}`);
  }

  // Types some lines and returns what appears. Letters stay as they are.
  typeText(text: string, limit?: number): string {
    this.written = '';
    for (const l of `${text}\n`) this.rows.push(code(l));
    this.run(limit);
    return this.written;
  }

  // Return from a Kernal entry with the result in A: like LDA, CLC and RTL.
  private returnWith(a: number): void {
    const { cpu, ram } = this.m;
    cpu.pc = ((ram[cpu.s + 1] | (ram[cpu.s + 2] << 8)) + 1) & 0xffff;
    cpu.pbr = ram[cpu.s + 3];
    cpu.s += 3;
    cpu.a = (cpu.a & 0xff00) | a;
    cpu.c = false;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file] = process.argv.slice(2);
  if (!file) {
    console.error('Usage: npm run basic -- program.bas');
    process.exit(1);
  }
  let text = readFileSync(file, 'utf8').replaceAll('\r', '').trimEnd();
  if (!/^\s*RUN\b/m.test(text)) text += '\nRUN';
  const t = new Terminal();
  try {
    t.typeText(text);
  } finally {
    console.log(t.written.trim());
  }
}
