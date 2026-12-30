// Checks the CPU against the test cases of SingleStepTests/65816: final state, memory and
// every bus cycle. npm test uses it with a sample; for all 5 million cases:
//       git clone https://github.com/SingleStepTests/65816
//       npm run check-cpu -- 65816/v1

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import Cpu65816 from '../src/cpu/cpu65816.ts';

// WDM, WAI and STP: the state is right, but the collection describes the internal cycles
// in another way. The C24 does not depend on this difference.
const DIFFERENT_CYCLES = new Set([0x42, 0xcb, 0xdb]);

type Memory = [address: number, value: number][];

interface State {
  a: number; x: number; y: number; s: number; d: number;
  pc: number; pbr: number; dbr: number; p: number; e: number;
  ram: Memory;
}

export interface TestCase {
  name: string;
  initial: State;
  final: State;
  cycles: [address: number, value: number | null, signals: string][];
}

const REGISTERS = ['a', 'x', 'y', 's', 'd', 'pc', 'pbr', 'dbr'] as const;

const ram = new Uint8Array(1 << 24);
let log: ([address: number, value: number, kind: 'r' | 'w'] | null)[] = [];
const cpu = new Cpu65816({
  read(a) { log.push([a, ram[a], 'r']); return ram[a]; },
  write(a, v) { log.push([a, v, 'w']); ram[a] = v; },
  idle() { log.push(null); },
});

// Returns null if the case passes, otherwise "state" or "cycles".
export function runCase(testCase: TestCase, opcode: number): 'state' | 'cycles' | null {
  const { initial: i, final: f, cycles } = testCase;
  for (const [a, v] of i.ram) ram[a] = v;
  Object.assign(cpu, { e: !!i.e, a: i.a, x: i.x, y: i.y, s: i.s, d: i.d, pc: i.pc, pbr: i.pbr, dbr: i.dbr, waiting: false, stopped: false, cycles: 0 });
  cpu.setP(i.p);
  log = [];
  const block = opcode === 0x44 || opcode === 0x54;
  do cpu.step(); while (block && cpu.cycles < cycles.length);

  const stateOk = REGISTERS.every((r) => cpu[r] === f[r])
    && cpu.getP() === f.p && Number(cpu.e) === f.e
    && f.ram.every(([a, v]) => ram[a] === v);
  const cyclesOk = DIFFERENT_CYCLES.has(opcode) || (log.length === cycles.length && cycles.every(([a, v, signals], n) => {
    const valid = signals[0] === 'd' || signals[1] === 'p';
    const ours = log[n];
    if (!valid || !ours) return !valid && !ours;
    return ours[0] === a && (v === null || ours[1] === v) && ours[2] === signals[3];
  }));

  for (const [a] of i.ram) ram[a] = 0;
  for (const step of log) if (step) ram[step[0]] = 0;
  return stateOk ? (cyclesOk ? null : 'cycles') : 'state';
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const folder = process.argv[2];
  if (!folder) throw new Error('Give the folder of the test cases');
  let total = 0;
  const errors = { state: 0, cycles: 0 };
  for (const file of readdirSync(folder).sort()) {
    const found = { state: 0, cycles: 0 };
    const cases: TestCase[] = JSON.parse(readFileSync(join(folder, file), 'utf8'));
    for (const testCase of cases) {
      const result = runCase(testCase, parseInt(file, 16));
      if (result) found[result]++;
    }
    total += cases.length;
    errors.state += found.state;
    errors.cycles += found.cycles;
    if (found.state || found.cycles) console.log(`${file}: state ${found.state}, cycles ${found.cycles}`);
  }
  console.log(`${total} cases: ${errors.state} with a different state, ${errors.cycles} with only different cycles`);
}
