// The C24: CPU, RAM, ROM, video chip and memory map.
//
// Every CPU access to the bus lasts one cycle. Every 182 cycles a line ends and the
// video chip draws it: CPU and chip take turns on the RAM, so the chip never takes
// cycles away from the CPU.

import Cpu65816 from '../cpu/cpu65816.ts';
import { PPU } from '../chip/ppu.ts';
import { Cia, CIA } from '../chip/cia.ts';
import { Sid } from '../chip/sid.ts';
import { ACCESSES_PER_LINE, type Standard } from '../chip/parameters.ts';
import { portLines, type Port } from './ports.ts';
import { Recorder } from './recorder.ts';
import { Keyboard } from './keyboard.ts';

export const CPU_CYCLES_PER_LINE = ACCESSES_PER_LINE;

// Durations in crystal periods.
const CRYSTAL: Record<Standard, number> = { NTSC: 28_636_364, PAL: 28_375_160 };
const CPU_PERIODS = 10;
const SLOW_PERIODS: Record<Standard, number> = { NTSC: 28, PAL: 29 };

// CIA 2, port A: tape write, key contact (0 = pressed), motor (0 = on).
const TAPE = { WRITE: 1, KEY: 2, MOTOR: 4 } as const;

export interface Options {
  rom: Uint8Array;
  cartridge?: Uint8Array | null;
  standard?: Standard;
}

export class C24 {
  readonly ram = new Uint8Array(1 << 20);
  readonly ppu: PPU;
  readonly cpu: Cpu65816;
  readonly keyboard = new Keyboard();
  readonly recorder: Recorder;
  readonly ports: readonly [Port, Port];
  readonly cia1: Cia;
  readonly cia2: Cia;
  // The first plays on the left, the second on the right.
  readonly sid: readonly [Sid, Sid];

  // CPU cycles since power-on, and how many of them it spent stopped in WAI.
  cycles = 0;
  waitCycles = 0;
  // Position in the line, from 0 to 181.
  lineCycle = 0;

  private readonly rom: Uint8Array;
  private cartridge: Uint8Array | null = null;
  // Cycles the SIDs still have to run: it only matters to catch up before each access.
  private sidCycles = 0;
  // Clock of SID and CIA: length of a cycle and part already elapsed.
  private readonly slowPeriod: number;
  private phase = 0;
  private previousNmi = false;

  constructor({ rom, cartridge = null, standard = 'NTSC' }: Options) {
    if (rom.length !== 0x10000) throw new Error('The internal ROM is 64 KB');
    this.rom = rom;
    this.insert(cartridge);
    this.ppu = new PPU(this.ram, { standard });
    this.slowPeriod = SLOW_PERIODS[standard];
    const frequency = CRYSTAL[standard] / this.slowPeriod;
    this.cia1 = new Cia(frequency, this.keyboard.pins);
    this.sid = [new Sid(frequency), new Sid(frequency)];
    this.ports = [{ pressed: 0, paddle: this.sid[0].paddle }, { pressed: 0, paddle: this.sid[1].paddle }];
    const contacts = portLines(this.ports);
    this.cia2 = new Cia(frequency, (a, b) => contacts(this.recorder.keyDown ? a & ~TAPE.KEY : a, b));
    this.recorder = new Recorder(frequency, () => this.cia1.flagEdge());
    this.cpu = new Cpu65816({
      read: (address) => this.read(address),
      write: (address, value) => this.write(address, value),
      idle: () => this.tick(),
    });
    this.reset();
  }

  // A cartridge is a power of 2 from 64 KB to 4 MB and repeats in its space.
  insert(cartridge: Uint8Array | null): void {
    if (cartridge) {
      const n = cartridge.length;
      if (n < 0x10000 || n > 0x400000 || n & (n - 1)) throw new Error('Invalid cartridge size');
    }
    this.cartridge = cartridge;
  }

  reset(): void {
    this.ppu.reg[0] = 0;
    this.cia1.reset();
    this.cia2.reset();
    for (const sid of this.sid) sid.reset();
    this.updateTapeLines();
    this.cpu.reset();
  }

  tick(): void {
    if (this.cpu.waiting) this.waitCycles++;
    this.cycles++;
    this.phase += CPU_PERIODS;
    if (this.phase >= this.slowPeriod) {
      this.phase -= this.slowPeriod;
      this.cia1.clock();
      this.cia2.clock();
      this.recorder.clock();
      this.sidCycles++;
    }
    if (++this.lineCycle === CPU_CYCLES_PER_LINE) {
      this.lineCycle = 0;
      this.ppu.runLine();
    }
  }

  // Accesses to SID and CIA last a whole period of their clock, starting from the next
  // edge: from 3 to 6 CPU cycles.
  private synchronize(): void {
    const { phase, slowPeriod } = this;
    const remaining = (phase ? slowPeriod - phase : 0) + slowPeriod;
    for (let n = Math.ceil(remaining / CPU_PERIODS); n > 1; n--) this.tick();
  }

  read(address: number): number {
    const value = this.readValue(address);
    this.tick();
    return value;
  }

  private readValue(address: number): number {
    const bank = address >> 16;
    // The ROM repeats in all of its banks: the decoder only looks at bit 23.
    if (bank & 0x80) return this.rom[address & 0xffff];
    if (bank === 0 && address >= 0xd000) {
      return address >= 0xe000 ? this.rom[address] : this.readIO(address);
    }
    if (bank < 0x10) return this.ram[address];
    if (bank & 0x40 && this.cartridge) return this.cartridge[address & 0x3fffff & (this.cartridge.length - 1)];
    // With no device on the bus, the bank number just driven by the CPU remains.
    return bank;
  }

  write(address: number, value: number): void {
    const bank = address >> 16;
    if (bank === 0 && address >= 0xd000 && address < 0xe000) this.writeIO(address, value);
    // Under the ROM of bank 0 there is RAM: writes reach it, as in the C64.
    else if (bank < 0x10) this.ram[address] = value;
    this.tick();
  }

  private readIO(address: number): number {
    if (address <= 0xd00b) return this.ppu.read(address & 0xf);
    if (!isSlowDevice(address)) return 0;
    this.synchronize();
    if (address < 0xdc00) return this.currentSid(address).read(address & 0x1f);
    return (address < 0xdd00 ? this.cia1 : this.cia2).read(address & 0xf);
  }

  private writeIO(address: number, value: number): void {
    if (address <= 0xd00b) this.ppu.write(address & 0xf, value);
    if (!isSlowDevice(address)) return;
    this.synchronize();
    if (address < 0xdc00) this.currentSid(address).write(address & 0x1f, value);
    else if (address < 0xdd00) this.cia1.write(address & 0xf, value);
    else {
      this.cia2.write(address & 0xf, value);
      if ((address & 0xd) === 0) this.updateTapeLines(); // PRA or DDRA
    }
  }

  private updateSids(): void {
    for (const sid of this.sid) sid.advance(this.sidCycles);
    this.sidCycles = 0;
  }

  private currentSid(address: number): Sid {
    this.updateSids();
    return this.sid[(address >> 5) & 1];
  }

  private updateTapeLines(): void {
    const a = this.cia2.read(CIA.PRA);
    this.recorder.lines((a & TAPE.MOTOR) === 0, (a & TAPE.WRITE) !== 0);
  }

  // One instruction, after a possible interrupt.
  step(): void {
    // The NMI fires on the edge, the IRQ lasts as long as the device requests it.
    if (this.cia2.irq && !this.previousNmi) this.cpu.nmi();
    this.previousNmi = this.cia2.irq;
    if (this.ppu.irq || this.cia1.irq) this.cpu.irq();
    this.cpu.step();
  }

  // The RESTORE key is not in the matrix: it is wired to the NMI.
  restore(): void { this.cpu.nmi(); }

  // Runs the CPU until the start of the next frame and returns the fraction of time in
  // which it worked, that is, outside WAI.
  runFrame(): number {
    const { frames } = this.ppu;
    const cycles = this.cycles;
    const wait = this.waitCycles;
    this.keyboard.frame();
    while (this.ppu.frames === frames) this.step();
    this.updateSids();
    return 1 - (this.waitCycles - wait) / (this.cycles - cycles);
  }
}

function isSlowDevice(address: number): boolean {
  return (address >= 0xd400 && address <= 0xd43f)
    || (address & 0xfff0) === 0xdc00
    || (address & 0xfff0) === 0xdd00;
}
