import test from 'node:test';
import assert from 'node:assert/strict';
import { Machine } from '../src/demo/machine.ts';
import { SCENES, sceneById, runScene } from '../src/demo/scenes.ts';

const run = (id: string, frames: number) => {
  const m = new Machine();
  const scene = sceneById(id).start(m);
  for (let t = 0; t < frames; t++) runScene(m, scene, t);
  return m.ppu;
};

test('all scenes start and draw something', () => {
  for (const { id } of SCENES) {
    const colors = new Set(run(id, 3).pixels);
    assert.ok(colors.size > 4, id);
  }
});

test('the "Full line" scene uses 182 accesses and loses no sprite', () => {
  const ppu = run('full', 40);
  assert.equal(Math.max(...ppu.usage.sprite), 92);
  assert.equal(Math.max(...ppu.skippedOnLine), 0);
});

test('the "Too many sprites" scene exceeds the limit', () => {
  const ppu = run('too-many', 400);
  assert.ok(Math.max(...ppu.skippedOnLine) > 0);
});

test('the "Balloons" scene stays within the limits', () => {
  const m = new Machine();
  const scene = sceneById('balloons').start(m);
  runScene(m, scene, 0); // the first frame still shows the empty table
  for (let t = 0; t < 1500; t += 25) {
    runScene(m, scene, t);
    assert.equal(Math.max(...m.ppu.skippedOnLine), 0, `frame ${t}`);
  }
});
