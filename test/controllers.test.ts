import test from 'node:test';
import assert from 'node:assert/strict';
import { JOY, type Port } from '../src/machine/ports.ts';
import { Controllers, readGamepads, reading, pointIn, type GamepadState, type Kind } from '../src/page/controllers.ts';

const { UP, DOWN, LEFT, RIGHT, FIRE } = JOY;

// Dirty ports: "update" must write everything, even what is at rest.
function prepare(kind: Kind, selected: 0 | 1 = 1) {
  const ports: [Port, Port] = [{ pressed: 31, paddle: [1, 2] }, { pressed: 31, paddle: [3, 4] }];
  const c = new Controllers();
  c.kind = kind;
  c.selected = selected;
  const frame = (...gamepad: GamepadState[]) => { c.update(ports, gamepad); return ports[selected]; };
  return { c, ports, frame };
}
const gamepad = (x = 0, y = 0, ...pressed: number[]): GamepadState => ({
  axes: [x, y], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i) })),
});
const EMPTY: Port = { pressed: 0, paddle: [255, 255] };

test('with nothing connected the ports are empty', () => {
  const { c, ports, frame } = prepare('NONE');
  c.finger = { x: 1, y: 0 };
  c.buttons[0] = true;
  c.press('ArrowUp');
  frame(gamepad(1, 1, 0), gamepad(1, 1, 0));
  assert.deepEqual(ports, [EMPTY, EMPTY]);
});

test('joystick: the finger on the stick chooses among 8 directions', () => {
  const { c, ports, frame } = prepare('JOYSTICK');
  // Angles in degrees, clockwise starting from the right: y grows downwards.
  const cases: [number, number][] = [
    [0, RIGHT], [20, RIGHT], [25, RIGHT | DOWN], [45, RIGHT | DOWN], [90, DOWN], [135, DOWN | LEFT],
    [180, LEFT], [-160, LEFT], [-135, LEFT | UP], [-90, UP], [-45, UP | RIGHT], [-20, RIGHT],
  ];
  for (const [degrees, expected] of cases) {
    const angle = (degrees * Math.PI) / 180;
    c.finger = { x: Math.cos(angle), y: Math.sin(angle) };
    assert.deepEqual(frame(), { pressed: expected, paddle: [255, 255] }, `${degrees} degrees`);
  }
  c.finger = { x: 0.2, y: 0.2 };
  assert.equal(frame().pressed, 0, 'near the center the stick is at rest');
  c.finger = { x: 0, y: -0.5 };
  assert.equal(frame().pressed, UP);
  c.finger = null;
  assert.equal(frame().pressed, 0, 'released, it goes back to the center');
  assert.deepEqual(ports[0], EMPTY, 'the other port stays empty');
});

test('joystick: both buttons fire, on the selected port', () => {
  const { c, ports, frame } = prepare('JOYSTICK', 0);
  c.buttons[0] = true;
  assert.equal(frame().pressed, FIRE);
  c.buttons[0] = false;
  c.buttons[1] = true;
  c.finger = { x: -1, y: 0 };
  assert.equal(frame().pressed, FIRE | LEFT);
  assert.deepEqual(ports[1], EMPTY);
  // Changing port disconnects the joystick from the first one.
  c.selected = 1;
  frame();
  assert.deepEqual(ports.map((p) => p.pressed), [0, FIRE | LEFT]);
});

test('joystick: arrows and space, several keys together', () => {
  const { c, frame } = prepare('JOYSTICK');
  assert.equal(c.press('ArrowUp'), true);
  assert.equal(c.press('KeyA'), false, 'the other keys are left to the keyboard');
  assert.equal(frame().pressed, UP);
  c.press('ArrowRight');
  c.press('Space');
  assert.equal(frame().pressed, UP | RIGHT | FIRE);
  assert.equal(c.release('ArrowUp'), true);
  assert.equal(c.release('KeyA'), false);
  assert.equal(frame().pressed, RIGHT | FIRE);
  c.press('ArrowLeft');
  assert.equal(frame().pressed, FIRE, 'a stick does not go two opposite ways');
  c.release('ArrowRight');
  assert.equal(frame().pressed, LEFT | FIRE);
  c.release('Space');
  c.release('ArrowLeft');
  c.press('ArrowDown');
  assert.equal(frame().pressed, DOWN);
  c.finger = { x: 1, y: 0 };
  c.buttons[1] = true;
  c.releaseAll();
  assert.equal(frame().pressed, 0);
});

test('joystick: gamepad with stick, d-pad and buttons', () => {
  const { frame } = prepare('JOYSTICK');
  assert.equal(frame(gamepad(0.1, -0.15)).pressed, 0, 'worn sticks never go back to zero');
  assert.equal(frame(gamepad(-0.9, 0)).pressed, LEFT);
  assert.equal(frame(gamepad(0.7, 0.7)).pressed, RIGHT | DOWN);
  // D-pad positions in the W3C "standard layout": 12 up, 13 down, 14 left, 15 right.
  assert.deepEqual([12, 13, 14, 15].map((b) => frame(gamepad(0, 0, b)).pressed), [UP, DOWN, LEFT, RIGHT]);
  assert.equal(frame(gamepad(0, 0, 12, 15)).pressed, UP | RIGHT);
  assert.deepEqual([0, 1, 2, 3].map((b) => frame(gamepad(0, 0, b)).pressed), [FIRE, FIRE, FIRE, FIRE]);
  assert.equal(frame(gamepad(0, 0, 9)).pressed, 0, 'the other buttons do nothing');
  assert.equal(frame({ axes: [], buttons: [] }).pressed, 0, 'a gamepad without sticks');
});

test('the second gamepad goes to the other port', () => {
  const { c, ports, frame } = prepare('JOYSTICK', 0);
  c.buttons[0] = true;
  frame(gamepad(-1), gamepad(0, 1, 0));
  assert.deepEqual(ports.map((p) => p.pressed), [LEFT | FIRE, DOWN | FIRE]);
  frame(gamepad(-1));
  assert.deepEqual(ports[1], EMPTY, 'disconnected');
});

test('paddle: the finger gives the position, which stays when released', () => {
  const { c, ports, frame } = prepare('PADDLE');
  assert.deepEqual(frame(), { pressed: 0, paddle: [128, 128] }, 'it starts from the middle');
  // Clockwise, that is, to the right and down, the value decreases.
  c.finger = { x: 1, y: -1 };
  assert.deepEqual(frame().paddle, [0, 255]);
  c.finger = { x: -1, y: 1 };
  assert.deepEqual(frame().paddle, [255, 0]);
  c.finger = { x: 0.5, y: 0 };
  assert.deepEqual(frame().paddle, [64, 128]);
  c.finger = null;
  assert.deepEqual(frame().paddle, [64, 128]);
  assert.deepEqual(ports[0], EMPTY);
});

test('paddle: the buttons are on the left and right lines', () => {
  const { c, frame } = prepare('PADDLE');
  c.buttons[0] = true;
  assert.equal(frame().pressed, LEFT);
  c.buttons[1] = true;
  assert.equal(frame().pressed, LEFT | RIGHT);
  c.buttons[0] = false;
  assert.equal(frame().pressed, RIGHT);
  c.buttons[1] = false;
  c.press('Space');
  assert.equal(frame().pressed, LEFT);
  c.release('Space');
  assert.deepEqual([0, 1, 2, 3].map((b) => frame(gamepad(0, 0, b)).pressed), [LEFT, RIGHT, LEFT, RIGHT]);
});

test('paddle: arrows and gamepad turn the knob a little on every frame', () => {
  const { c, frame } = prepare('PADDLE');
  const frames = (n: number, ...pad: GamepadState[]) => { for (let i = 0; i < n; i++) frame(...pad); return frame(...pad).paddle; };
  c.press('ArrowRight');
  const [after] = frames(7);
  assert.ok(after < 128 && after > 64, `it moves without jumping: ${after}`);
  assert.deepEqual(frames(80), [0, 128], 'it stops at the end of its travel');
  c.release('ArrowRight');
  c.press('ArrowLeft');
  assert.ok(frames(3)[0] > 0, 'and starts at once the other way');
  c.release('ArrowLeft');
  const still = frames(1);
  assert.deepEqual(frames(20, gamepad(0.1, 0.1)), still, 'the stick at rest does not move it');
  assert.deepEqual(frames(200, gamepad(0, -1)), [still[0], 255]);
  // A stick tilted halfway turns more slowly.
  frames(200, gamepad(-1, 0));
  const slow = frames(9, gamepad(0.5, 0))[0];
  frames(200, gamepad(-1, 0));
  const fast = frames(9, gamepad(1, 0))[0];
  assert.ok(255 - slow < 255 - fast, `${slow} and ${fast}`);
});

test('the drawn stick follows any control', () => {
  const joystick = prepare('JOYSTICK');
  joystick.c.finger = { x: 0.6, y: -0.6 };
  joystick.frame();
  assert.deepEqual(joystick.c.stick, { x: 0.6, y: -0.6 });
  joystick.c.finger = { x: 3, y: 4 };
  joystick.frame();
  assert.ok(Math.abs(Math.hypot(joystick.c.stick.x, joystick.c.stick.y) - 1) < 1e-9, 'it does not leave the circle');
  joystick.c.finger = null;
  joystick.c.press('ArrowLeft');
  joystick.frame();
  assert.deepEqual(joystick.c.stick, { x: -1, y: 0 });
  joystick.c.releaseAll();
  joystick.frame();
  assert.deepEqual(joystick.c.stick, { x: 0, y: 0 });

  const paddle = prepare('PADDLE');
  paddle.c.finger = { x: 0.25, y: 5 };
  paddle.frame();
  paddle.c.finger = null;
  paddle.frame();
  assert.deepEqual(paddle.c.stick, { x: 0.25, y: 1 });
});

test('the touched point goes from -1 to 1 inside the area, even if it is not square', () => {
  const area = { left: 100, top: 50, width: 200, height: 100 };
  assert.deepEqual(pointIn(area, 200, 100), { x: 0, y: 0 });
  assert.deepEqual(pointIn(area, 100, 50), { x: -1, y: -1 });
  assert.deepEqual(pointIn(area, 250, 150), { x: 0.5, y: 1 });
  assert.deepEqual(pointIn(area, 400, 100), { x: 2, y: 0 }, 'the finger can leave the area');
});

test('gamepad: empty slots, browsers without gamepads and pages where they are forbidden', () => {
  const one = gamepad(1);
  assert.deepEqual(readGamepads({ getGamepads: () => [null, one, null] }), [one]);
  assert.deepEqual(readGamepads({}), []);
  assert.deepEqual(readGamepads({ getGamepads: () => { throw new Error('SecurityError'); } }), []);
});

test('the reading shows what BASIC sees', () => {
  const port: Port = { pressed: UP | FIRE, paddle: [10, 200] };
  assert.equal(reading('JOYSTICK', 0, port), 'PEEK($DD01) = 238');
  assert.equal(reading('JOYSTICK', 1, port), 'PEEK($DD00) AND 248 = 112');
  assert.equal(reading('PADDLE', 0, port), 'PEEK($D419) = 10, PEEK($D41A) = 200');
  assert.equal(reading('PADDLE', 1, port), 'PEEK($D439) = 10, PEEK($D43A) = 200');
  assert.equal(reading('NONE', 1, port), '');
});
