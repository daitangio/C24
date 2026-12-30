// Joysticks and paddles of the page: finger or mouse, arrows and space, gamepad.
//
// There is nothing of the DOM here: the panel reports what is touched and "update", on
// every frame, closes the contacts and turns the potentiometers of the C24 ports.

import { JOY, type Port } from '../machine/ports.ts';

// Coordinates from -1 to 1, with y growing downwards.
export interface Point { x: number; y: number }
export type Kind = 'NONE' | 'JOYSTICK' | 'PADDLE';
// What is needed of a browser Gamepad.
export interface GamepadState {
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean }[];
}

interface Command extends Point { first: boolean; second: boolean }

const { UP, DOWN, LEFT, RIGHT, FIRE } = JOY;
// Clockwise starting from the right, one every 45 degrees.
const DIRECTIONS = [RIGHT, RIGHT | DOWN, DOWN, DOWN | LEFT, LEFT, LEFT | UP, UP, UP | RIGHT];
const DEAD_ZONE = 0.35;
// With arrows and gamepad the knob covers its whole travel in little more than a second.
const TURN = 2 / 64;
// D-pad buttons in the "standard layout" of gamepads: https://www.w3.org/TR/gamepad/#remapping
const DPAD = { UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

const clamp = (v: number): number => Math.min(1, Math.max(-1, v));
const atRest = ({ x, y }: Point): boolean => Math.hypot(x, y) < DEAD_ZONE;
const directions = (p: Point): number => (atRest(p) ? 0 : DIRECTIONS[Math.round(Math.atan2(p.y, p.x) / (Math.PI / 4)) & 7]);
// Potentiometers give the lowest value when fully clockwise, here to the right and down.
const potValue = (v: number): number => Math.round(127.5 * (1 - v));

function fromGamepad({ axes: [x = 0, y = 0], buttons }: GamepadState): Command {
  const pressed = (n: number): boolean => buttons[n]?.pressed ?? false;
  return {
    x: x + Number(pressed(DPAD.RIGHT)) - Number(pressed(DPAD.LEFT)),
    y: y + Number(pressed(DPAD.DOWN)) - Number(pressed(DPAD.UP)),
    first: pressed(0) || pressed(2),
    second: pressed(1) || pressed(3),
  };
}

// A browser may lack gamepads, or forbid them to pages inside other pages.
export function readGamepads(navigator: { getGamepads?(): readonly (GamepadState | null)[] }): GamepadState[] {
  try {
    return [...navigator.getGamepads?.() ?? []].filter((g) => g !== null);
  } catch {
    return [];
  }
}

export function pointIn({ left, top, width, height }: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, x: number, y: number): Point {
  return { x: ((x - left) / width) * 2 - 1, y: ((y - top) / height) * 2 - 1 };
}

// What a BASIC program reads from the port.
export function reading(kind: Kind, index: number, { pressed, paddle }: Port): string {
  if (kind === 'JOYSTICK') {
    return index === 0 ? `PEEK($DD01) = ${255 & ~pressed}` : `PEEK($DD00) AND 248 = ${248 & ~(pressed << 3)}`;
  }
  if (kind === 'PADDLE') {
    const [x, y] = index === 0 ? ['$D419', '$D41A'] : ['$D439', '$D43A'];
    return `PEEK(${x}) = ${paddle[0]}, PEEK(${y}) = ${paddle[1]}`;
  }
  return '';
}

export class Controllers {
  kind: Kind = 'NONE';
  // The port of the page controls; a second gamepad goes to the other one.
  selected: 0 | 1 = 1;
  finger: Point | null = null;
  readonly buttons: [first: boolean, second: boolean] = [false, false];
  // Position to draw.
  stick: Point = { x: 0, y: 0 };

  private readonly keys = new Set<string>();
  private readonly knobs: readonly [Point, Point] = [{ x: 0, y: 0 }, { x: 0, y: 0 }];

  // A key of the player's computer, named as in KeyboardEvent.code. True if it is used here.
  press(code: string): boolean {
    const used = code === 'Space' || /^Arrow(Up|Down|Left|Right)$/.test(code);
    if (used) this.keys.add(code);
    return used;
  }

  release(code: string): boolean { return this.keys.delete(code); }

  releaseAll(): void {
    this.keys.clear();
    this.finger = null;
    this.buttons.fill(false);
  }

  update(ports: readonly [Port, Port], gamepads: readonly GamepadState[] = []): void {
    const other = 1 - this.selected;
    this.stick = this.move(ports[this.selected], this.knobs[this.selected], this.fromPage(gamepads[0]), this.finger);
    this.move(ports[other], this.knobs[other], gamepads[1] ? fromGamepad(gamepads[1]) : null, null);
  }

  private fromPage(gamepad: GamepadState | undefined): Command {
    const { x, y, first, second } = fromGamepad(gamepad ?? { axes: [], buttons: [] });
    const pressed = (key: string): number => Number(this.keys.has(key));
    return {
      x: clamp(x + pressed('ArrowRight') - pressed('ArrowLeft')),
      y: clamp(y + pressed('ArrowDown') - pressed('ArrowUp')),
      first: first || this.buttons[0] || this.keys.has('Space'),
      second: second || this.buttons[1],
    };
  }

  // Applies a command to a port and returns the position of the stick or of the knob.
  private move(port: Port, knob: Point, command: Command | null, finger: Point | null): Point {
    port.pressed = 0;
    port.paddle.fill(255);
    if (!command || this.kind === 'NONE') return { x: 0, y: 0 };
    const { first, second } = command;
    if (this.kind === 'JOYSTICK') {
      const { x, y } = finger ?? command;
      port.pressed = directions({ x, y }) | (first || second ? FIRE : 0);
      const outside = Math.max(1, Math.hypot(x, y));
      return { x: x / outside, y: y / outside };
    }
    // The finger gives the position, arrows and gamepad the speed.
    const turn = atRest(command) ? 0 : TURN;
    knob.x = clamp(finger ? finger.x : knob.x + command.x * turn);
    knob.y = clamp(finger ? finger.y : knob.y + command.y * turn);
    port.paddle[0] = potValue(knob.x);
    port.paddle[1] = potValue(knob.y);
    port.pressed = (first ? LEFT : 0) | (second ? RIGHT : 0);
    return { ...knob };
  }
}
