import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES } from '../src/demo/examples.ts';
import { JOY, type Port } from '../src/machine/ports.ts';
import { Terminal } from '../tools/basic.ts';

const { LEFT, RIGHT, FIRE } = JOY;

// The game started, with the ball (sprite 0) and the bat (sprites 1 and 2) in the table.
function wall() {
  const t = new Terminal();
  t.typeText(EXAMPLES.WALL.listing);
  const { m } = t;
  m.keyboard.typeText('run\n');
  const frames = (n: number) => { for (let i = 0; i < n; i++) m.runFrame(); };
  const sprite = (n: number) => {
    const i = 0x13000 + n * 6;
    return { x: m.ram[i] | ((m.ram[i + 1] & 3) << 8), y: m.ram[i + 2] };
  };
  frames(120);
  return { port: m.ports[1] as Port, frames, sprite, bat: () => sprite(1).x };
}

test('wall: the joystick moves the bat as far as the edges', () => {
  const { port, frames, sprite, bat } = wall();
  const center = bat();
  assert.ok(center > 200 && center < 400, `it starts from the center: ${center}`);
  port.pressed = LEFT;
  frames(10);
  assert.ok(bat() < center);
  frames(120);
  assert.equal(bat(), 0);
  port.pressed = RIGHT;
  frames(240);
  assert.equal(bat(), 640 - 64);
  assert.equal(sprite(2).x, 640 - 32, 'the two halves stay together');
  port.pressed = 0;
  frames(10);
  assert.equal(bat(), 640 - 64, 'and then it stops');
});

test('wall: the paddle moves the bat; to the right the value is lower', () => {
  const { port, frames, bat } = wall();
  const positions = [250, 128, 0].map((value) => {
    port.paddle[0] = value;
    frames(20);
    return bat();
  });
  assert.ok(positions[0] < 20 && positions[2] > 556, `${positions}`);
  assert.ok(Math.abs(positions[1] - 288) < 12, `${positions}`);
});

test('wall: fire launches the ball, which bounces on the bat', () => {
  const { port, frames, sprite, bat } = wall();
  const still = sprite(0);
  frames(30);
  assert.deepEqual(sprite(0), still, 'it waits for fire');
  // The player follows the ball.
  let pressed: number = FIRE;
  let before = sprite(0).y;
  let falling = false;
  let bounces = 0;
  for (let i = 0; i < 1200 && bounces < 3; i++) {
    port.pressed = pressed | (sprite(0).x < bat() + 16 ? LEFT : sprite(0).x > bat() + 40 ? RIGHT : 0);
    frames(1);
    if (i > 10) pressed = 0;
    const { y } = sprite(0);
    if (y > before) falling = true;
    if (y < before && falling) { bounces++; falling = false; assert.ok(before > 150, `it bounces at the bottom: ${before}`); }
    before = y;
  }
  assert.equal(bounces, 3);
});
