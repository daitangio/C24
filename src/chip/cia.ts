// CIA 6526: two ports, two timers, clock, serial port and interrupts.
//
// TypeScript translation of src/cia.c from the ChronoCoders/C64 project, under the
// MIT license (see LICENSE-ChronoCoders-C64.txt in this folder).
//   https://github.com/ChronoCoders/C64, commit 14b5d5c0ae8adcf3217bae5da6245edf31035eb1
// The timers, the interrupts, the clock and the serial port are still here. The wiring
// specific to the C64 is not: here the ports go through a function of the machine,
// which tells the level of the pins.
//
// The timers follow Wolfgang Lorenz's model: a pulse enters a pipeline of 4 stages
// and the count happens in the last one. A continuous timer with latch N therefore
// has a period of N + 1 cycles and never shows zero.

export const CIA = {
  PRA: 0x0, PRB: 0x1, DDRA: 0x2, DDRB: 0x3,
  TALO: 0x4, TAHI: 0x5, TBLO: 0x6, TBHI: 0x7,
  TENTHS: 0x8, SECONDS: 0x9, MINUTES: 0xa, HOURS: 0xb,
  SDR: 0xc, ICR: 0xd, CRA: 0xe, CRB: 0xf,
} as const;

const START = 0x01;
const ONE_SHOT = 0x08;
const LOAD = 0x10;
const CRA_CNT = 0x20;
const CRA_SERIAL = 0x40;
const CRB_INPUT = 0x60;
const CRB_CNT = 0x20;
const CRB_CASCADE = 0x40;
const CRB_CASCADE_CNT = 0x60;
const CRB_ALARM = 0x80;

const ICR_TA = 0x01;
const ICR_TB = 0x02;
const ICR_CLOCK = 0x04;
const ICR_SERIAL = 0x08;
const ICR_FLAG = 0x10;
const ICR_IR = 0x80;

// Levels of the pins of ports A and B, given those driven by the CIA.
export type Pins = (a: number, b: number) => readonly [a: number, b: number];

class Timer {
  counter = 0xffff;
  latch = 0xffff;
  cr = 0;
  clocked = false;       // counts on every clock cycle
  forceLoad = false;
  finished = false;           // passed through zero in this cycle
  private pipeline = 0;       // stages 0 to 3
  private wait = false;   // stopped at zero until the next pulse (cascade)

  step(pulse: boolean): void {
    let c = (this.pipeline << 1) & 0x0f;
    if (pulse || this.clocked) c |= 1;
    this.finished = false;
    if (this.forceLoad) {
      this.counter = this.latch;
      this.wait = this.forceLoad = false;
      c &= ~4;
    } else if (c & 8) {
      if (this.wait) {
        this.counter = this.latch;
        this.wait = false;
        this.finished = true;
      } else {
        this.counter = (this.counter - 1) & 0xffff;
        if (this.counter === 0) {
          if (c & 4) {
            this.counter = this.latch;
            this.finished = true;
            c &= ~4;
          } else {
            this.wait = true;
          }
        }
      }
    }
    this.pipeline = c;
  }

  setControl(value: number, clock: boolean): void {
    if (value & LOAD) this.forceLoad = true;
    this.cr = value & ~LOAD;
    this.clocked = clock && (value & START) !== 0;
  }

  writeLow(value: number): void {
    this.latch = (this.latch & 0xff00) | value;
  }

  writeHigh(value: number): void {
    this.latch = (this.latch & 0x00ff) | (value << 8);
    if (!(this.cr & START)) this.counter = this.latch;
  }

  stopIfOneShot(): void {
    if (!(this.cr & ONE_SHOT)) return;
    this.cr &= ~START;
    this.clocked = false;
  }
}

// Hours (bit 7 = PM), minutes, seconds and tenths in BCD, as in the registers.
interface TimeOfDay { hours: number; minutes: number; seconds: number; tenths: number }
const midnight = (): TimeOfDay => ({ hours: 0, minutes: 0, seconds: 0, tenths: 0 });

export class Cia {
  // Level of the interrupt line: true when the CIA pulls it low.
  irq = false;
  cnt = true;

  private readonly pins: Pins;
  private readonly cyclesPerTenth: number;
  private ports = new Uint8Array(4);
  private ta = new Timer();
  private tb = new Timer();
  private flag = 0;
  private mask = 0;
  private delay = 0;
  private previousCnt = true;
  private time = midnight();
  private alarm = midnight();
  private latched: TimeOfDay | null = null;
  private clockStopped = false;
  private accumulator = 0;
  private sdr = 0;
  private bitsToSend = 0;
  private edge = false;

  constructor(frequency: number, pins: Pins = (a, b) => [a, b]) {
    this.cyclesPerTenth = frequency / 10;
    this.pins = pins;
  }

  reset(): void {
    this.irq = false;
    this.ports = new Uint8Array(4);
    this.ta = new Timer();
    this.tb = new Timer();
    this.flag = this.mask = this.delay = this.accumulator = 0;
    this.sdr = this.bitsToSend = 0;
    this.time = midnight();
    this.alarm = midnight();
    this.latched = null;
    this.clockStopped = this.edge = false;
  }

  // Falling edge on the FLAG pin.
  flagEdge(): void { this.flag |= ICR_FLAG; }

  // One cycle of the slow clock (about 1 MHz).
  clock(): void {
    const { ta, tb } = this;
    const rising = this.cnt && !this.previousCnt;

    ta.step((ta.cr & CRA_CNT) !== 0 && (ta.cr & START) !== 0 && rising);
    if (ta.finished) {
      this.flag |= ICR_TA;
      this.sendBit();
      ta.stopIfOneShot();
    }

    let pulse = false;
    if (tb.cr & START) {
      switch (tb.cr & CRB_INPUT) {
        case CRB_CNT: pulse = rising; break;
        case CRB_CASCADE: pulse = ta.finished; break;
        case CRB_CASCADE_CNT: pulse = ta.finished && this.cnt; break;
      }
    }
    tb.step(pulse);
    if (tb.finished) {
      this.flag |= ICR_TB;
      tb.stopIfOneShot();
    }
    this.previousCnt = this.cnt;

    if (++this.accumulator >= this.cyclesPerTenth) {
      this.accumulator -= this.cyclesPerTenth;
      this.tickTenth();
    }

    // Bit 7 and the line follow the request with a delay of one cycle.
    this.delay = ((this.delay << 1) | (this.flag & this.mask & 0x1f ? 1 : 0)) & 0xff;
    if (this.delay & 2) this.flag |= ICR_IR;
    this.irq = (this.flag & ICR_IR) !== 0;
  }

  // Advances the clock by a tenth of a second.
  tickTenth(): void {
    if (this.clockStopped) return;
    const { time, alarm } = this;
    if (time.tenths < 9) {
      time.tenths++;
    } else {
      time.tenths = 0;
      time.seconds = bcdIncrement(time.seconds);
      if (time.seconds === 0) {
        time.minutes = bcdIncrement(time.minutes);
        if (time.minutes === 0) time.hours = nextHour(time.hours);
      }
    }
    if (time.tenths === alarm.tenths && time.seconds === alarm.seconds
      && time.minutes === alarm.minutes && time.hours === alarm.hours) this.flag |= ICR_CLOCK;
  }

  // The serial output sends one bit every two underflows of timer A.
  private sendBit(): void {
    if (!(this.ta.cr & CRA_SERIAL) || !this.bitsToSend) return;
    this.edge = !this.edge;
    if (!this.edge && --this.bitsToSend === 0) this.flag |= ICR_SERIAL;
  }

  private readPort(which: 0 | 1): number {
    const [pra, prb, ddra, ddrb] = this.ports;
    return this.pins((pra | ~ddra) & 0xff, (prb | ~ddrb) & 0xff)[which];
  }

  read(register: number): number {
    switch (register) {
      case CIA.PRA: return this.readPort(0);
      case CIA.PRB: return this.readPort(1);
      case CIA.TALO: return this.ta.counter & 0xff;
      case CIA.TAHI: return this.ta.counter >> 8;
      case CIA.TBLO: return this.tb.counter & 0xff;
      case CIA.TBHI: return this.tb.counter >> 8;
      case CIA.TENTHS: {
        const { tenths } = this.latched ?? this.time;
        this.latched = null;
        return tenths;
      }
      case CIA.SECONDS: return (this.latched ?? this.time).seconds;
      case CIA.MINUTES: return (this.latched ?? this.time).minutes;
      // Reading the hours freezes the reading until the tenths are read.
      case CIA.HOURS: return (this.latched ??= { ...this.time }).hours;
      case CIA.SDR: return this.sdr;
      case CIA.ICR: {
        const value = this.flag;
        this.flag = this.delay = 0;
        this.irq = false;
        return value;
      }
      case CIA.CRA: return this.ta.cr;
      case CIA.CRB: return this.tb.cr;
      default: return this.ports[register];
    }
  }

  write(register: number, value: number): void {
    switch (register) {
      case CIA.TALO: this.ta.writeLow(value); return;
      case CIA.TAHI: this.ta.writeHigh(value); return;
      case CIA.TBLO: this.tb.writeLow(value); return;
      case CIA.TBHI: this.tb.writeHigh(value); return;
      case CIA.TENTHS: this.target().tenths = value; this.clockStopped &&= this.settingAlarm; return;
      case CIA.SECONDS: this.target().seconds = value; return;
      case CIA.MINUTES: this.target().minutes = value; return;
      case CIA.HOURS: this.target().hours = value; this.clockStopped ||= !this.settingAlarm; return;
      case CIA.SDR:
        this.sdr = value;
        if (this.ta.cr & CRA_SERIAL && !this.bitsToSend) {
          this.bitsToSend = 8;
          this.edge = false;
        }
        return;
      case CIA.ICR:
        if (value & 0x80) this.mask |= value & 0x1f;
        else this.mask &= ~(value & 0x1f);
        return;
      case CIA.CRA: this.ta.setControl(value, (value & CRA_CNT) === 0); return;
      case CIA.CRB: this.tb.setControl(value, (value & CRB_INPUT) === 0); return;
      default: this.ports[register] = value;
    }
  }

  // Bit 7 of CRB selects whether the time registers set the alarm.
  private get settingAlarm(): boolean { return (this.tb.cr & CRB_ALARM) !== 0; }
  private target(): TimeOfDay { return this.settingAlarm ? this.alarm : this.time; }
}

// Adds 1 to a BCD number from 00 to 59.
function bcdIncrement(v: number): number {
  const sum = (v & 0x0f) === 9 ? (v & 0xf0) + 0x10 : v + 1;
  return sum >= 0x60 ? 0 : sum;
}

// Hours go from 1 to 12; the step to 12 swaps AM and PM.
function nextHour(hours: number): number {
  const h = hours & 0x1f;
  const pm = hours & 0x80;
  if (h === 0x12) return 1 | pm;
  const after = (h & 0x0f) === 9 ? (h & 0xf0) + 0x10 : h + 1;
  return after === 0x12 ? after | (pm ^ 0x80) : after | pm;
}
