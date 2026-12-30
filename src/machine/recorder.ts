// The C2N recorder attached to the tape port, as seen by the computer: motor, write, read and
// the contact that tells whether a key is pressed.
//
// The tape only moves with a key down and the motor on, as in the original. A rising edge
// of the write line starts a pulse; when reading, the same point reaches the CIA as a
// falling edge.

import { TAP_CLOCK, type Pulses } from './tape.ts';

export type TapeKey = 'PLAY' | 'REC' | 'REWIND' | 'FORWARD';

const FAST = 25;                        // rewinding compared to reading
export const TAPE_LENGTH = 30 * 60 * TAP_CLOCK; // one side of a C60

export class Recorder {
  // REC writes, so it means REC and PLAY together. The keys pop up by themselves at the end
  // and, for REWIND, at the beginning.
  key: TapeKey | null = null;
  // The computer is writing but REC is not pressed: the program is lost.
  lostWrite = false;

  private pulses: Pulses = [];
  private index = 0;                     // next pulse
  private remainder = 0;                      // how long until it ends
  private position = 0;                  // time from the start
  private motor = false;
  private write = false;
  // Pulses just recorded, replacing those from "index" on, and time since the last one.
  private recorded: Pulses = [];
  private sinceLast = 0;
  // When switching keys, the previous one pops up and the contact opens for a moment.
  private next: TapeKey | null = null;
  private wait = 0;
  private readonly step: number;
  private readonly edge: () => void;

  // The frequency is the rate at which clock() is called; edge() is the read line.
  constructor(frequency: number, edge: () => void) {
    this.step = TAP_CLOCK / frequency;
    this.edge = edge;
  }

  get keyDown(): boolean { return this.key !== null; }
  get turning(): boolean { return this.motor && this.key !== null; }
  // Time from the start of the tape, in seconds of playback.
  get seconds(): number { return this.position / TAP_CLOCK; }
  // There is a recording that "extract" has not merged into the tape yet.
  get hasRecording(): boolean { return this.recorded.length > 0; }
  get empty(): boolean { return this.pulses.length === 0 && this.recorded.length === 0; }

  // Inserts a tape, from the beginning. The keys pop up, as when opening the door.
  insert(pulses: Pulses): void {
    this.key = this.next = null;
    this.recorded = [];
    this.sinceLast = 0;
    this.pulses = pulses;
    this.lostWrite = false;
    this.rewind();
  }

  // The contents of the whole tape.
  extract(): Pulses {
    this.finishRecording();
    return this.pulses;
  }

  rewind(): void {
    this.finishRecording();
    this.index = this.position = 0;
    this.remainder = this.pulses[0] ?? Infinity;
  }

  // Moves the tape to a given point, with the keys up.
  goTo(seconds: number): void {
    this.stop();
    this.rewind();
    this.advance(seconds * TAP_CLOCK, false);
  }

  press(key: TapeKey): void {
    const switching = this.key !== null;
    this.stop();
    this.lostWrite = false;
    if (switching) {
      this.next = key;
      this.wait = TAP_CLOCK / 10;
    } else {
      this.key = key;
    }
  }

  stop(): void {
    this.finishRecording();
    this.key = this.next = null;
  }

  // Lines coming from the computer.
  lines(motor: boolean, write: boolean): void {
    this.motor = motor;
    if (write && !this.write && this.turning) {
      if (this.key === 'REC') {
        this.recorded.push(this.sinceLast);
        this.sinceLast = 0;
      } else {
        this.lostWrite = true;
      }
    }
    this.write = write;
  }

  clock(): void {
    if (this.next !== null && (this.wait -= this.step) <= 0) {
      this.key = this.next;
      this.next = null;
    }
    if (!this.motor || this.key === null) return;
    const { step } = this;
    switch (this.key) {
      case 'PLAY':
        this.advance(step, true);
        break;
      case 'REC':
        this.position += step;
        this.sinceLast += step;
        break;
      case 'FORWARD':
        this.advance(step * FAST, false);
        break;
      case 'REWIND':
        this.moveBack(step * FAST);
        if (this.position <= 0) this.stop();
        return;
    }
    if (this.position >= TAPE_LENGTH) this.stop();
  }

  private advance(time: number, reading: boolean): void {
    this.position += time;
    this.remainder -= time;
    while (this.remainder <= 0) {
      if (reading) this.edge();
      this.index++;
      this.remainder += this.pulses[this.index] ?? Infinity;
    }
  }

  private moveBack(time: number): void {
    this.position = Math.max(0, this.position - time);
    if (this.remainder === Infinity) {
      // Past the last pulse there is only blank tape.
      const end = this.pulses.reduce((s, d) => s + d, 0);
      if (this.position >= end || this.index === 0) return;
      this.index = this.pulses.length - 1;
      this.remainder = end - this.position;
    } else {
      this.remainder += time;
    }
    while (this.index > 0 && this.remainder > this.pulses[this.index]) {
      this.remainder -= this.pulses[this.index];
      this.index--;
    }
  }

  // Replaces the stretch of tape covered by the recording, from the point where it started.
  // Silence counts too: it erases the pulses it finds.
  private finishRecording(): void {
    if (this.key !== 'REC') return;
    const { pulses, recorded, index, remainder } = this;
    const sum = (durations: Pulses) => durations.reduce((s, d) => s + d, 0);
    const duration = sum(recorded) + this.sinceLast;
    if (duration === 0) return;
    // From the last remaining edge to the start of the recording.
    const lead = remainder === Infinity ? this.position - duration - sum(pulses) : pulses[index] - remainder;
    // The first old pulse that ends after the recording, and how long until it ends.
    let after = index;
    let remaining = remainder - duration;
    while (remaining <= 0) remaining += pulses[++after] ?? Infinity;
    const durations = remaining === Infinity ? [...recorded] : [...recorded, this.sinceLast + remaining];
    if (durations.length > 0) durations[0] += lead;
    this.pulses = [...pulses.slice(0, index), ...durations, ...pulses.slice(after + 1)];
    this.index = index + recorded.length;
    this.remainder = remaining;
    this.recorded = [];
    this.sinceLast = 0;
  }
}
