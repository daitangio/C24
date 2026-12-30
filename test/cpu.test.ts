import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { runCase, type TestCase } from '../tools/check-cpu.ts';

// Sample from SingleStepTests/65816 (MIT, Copyright Thomas Harte et al.).
const file = new URL('./data/65816.json.gz', import.meta.url);
const sample: Record<string, TestCase[]> = JSON.parse(gunzipSync(readFileSync(file)).toString());

test('256 instructions in both modes, with state, memory and bus cycles', () => {
  const opcodes = Object.entries(sample);
  assert.equal(opcodes.length, 512);
  for (const [name, cases] of opcodes) {
    for (const testCase of cases) assert.equal(runCase(testCase, parseInt(name, 16)), null, testCase.name);
  }
});
