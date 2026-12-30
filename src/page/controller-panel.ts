// The panel of joysticks and paddles: what is connected and to which port, the stick and
// the buttons to touch. The rules are in controllers.ts.

import type { C24 } from '../machine/c24.ts';
import { Controllers, readGamepads, reading, pointIn, type Kind } from './controllers.ts';

const KINDS: [kind: Kind, name: string][] = [['NONE', 'None'], ['JOYSTICK', 'Joystick'], ['PADDLE', 'Paddle']];
const PORTS: [port: 0 | 1, name: string][] = [[0, 'Port 1'], [1, 'Port 2']];

export interface ControllerPanel {
  // Connects a joystick or a paddle; without a port the selected one stays.
  choose(kind: Kind, port?: 0 | 1): void;
  // To be called before every frame of the computer.
  update(computer: C24): void;
  // To be called when the screen is drawn. Without a computer the panel disappears.
  show(computer: C24 | null): void;
}

// The keys the stick does not use go to the C24 keyboard.
interface KeyHandlers { press(e: KeyboardEvent): void; release(e: KeyboardEvent): void; releaseAll(): void }

export function createControllerPanel(id: (name: string) => HTMLElement, keyboard: KeyHandlers): ControllerPanel {
  const controllers = new Controllers();
  const stick = id('stick');
  const fires = [id('fire'), id('fire-y')];
  let written = '';

  const choices = <T>(group: HTMLElement, entries: [T, string][], choose: (value: T) => void) => entries.map(([value, name]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name;
    b.onclick = () => {
      choose(value);
      stick.focus({ preventScroll: true });
    };
    group.append(b);
    return { b, value };
  });
  const kinds = choices(id('controller-kind'), KINDS, (kind) => choose(kind));
  const ports = choices(id('controller-port'), PORTS, (port) => choose(controllers.kind, port));

  function choose(kind: Kind, port = controllers.selected): void {
    controllers.kind = kind;
    controllers.selected = port;
    for (const { b, value } of kinds) b.setAttribute('aria-pressed', String(value === kind));
    for (const { b, value } of ports) b.setAttribute('aria-pressed', String(value === port));
    const paddle = kind === 'PADDLE';
    id('controller').hidden = kind === 'NONE';
    id('controller').dataset.kind = kind;
    stick.ariaLabel = paddle ? 'Paddle knobs: arrows to turn them, space for the button' : 'Joystick: arrows to move it, space to fire';
    fires[0].textContent = paddle ? 'X' : 'Fire';
    fires[0].ariaLabel = paddle ? 'Button of paddle X' : 'Fire';
    fires[1].hidden = !paddle;
  }

  const follow = (e: PointerEvent): void => { controllers.finger = pointIn(stick.getBoundingClientRect(), e.clientX, e.clientY); };
  stick.onpointerdown = (e) => {
    if (controllers.finger) return; // the first finger is in charge
    stick.setPointerCapture(e.pointerId);
    follow(e);
  };
  stick.onpointermove = (e) => { if (stick.hasPointerCapture(e.pointerId)) follow(e); };
  stick.onlostpointercapture = () => { controllers.finger = null; };

  stick.onkeydown = (e) => {
    const combined = e.ctrlKey || e.metaKey || e.altKey;
    if (!combined && controllers.press(e.code)) e.preventDefault();
    else keyboard.press(e);
  };
  stick.onkeyup = (e) => { if (!controllers.release(e.code)) keyboard.release(e); };
  stick.onblur = () => {
    controllers.releaseAll();
    keyboard.releaseAll();
  };

  fires.forEach((b, n) => {
    b.onpointerdown = (e) => {
      // The arrows keep moving the stick, and the phone does not close the keyboard.
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      controllers.buttons[n] = true;
    };
    b.onmousedown = (e) => e.preventDefault();
    b.onkeydown = (e) => { if (e.code === 'Space' || e.code === 'Enter') controllers.buttons[n] = true; };
    b.onlostpointercapture = b.onkeyup = b.onblur = () => { controllers.buttons[n] = false; };
  });
  id('controller').oncontextmenu = (e) => e.preventDefault();

  choose('NONE');

  return {
    choose,
    update(computer) {
      controllers.update(computer.ports, controllers.kind === 'NONE' ? [] : readGamepads(navigator));
    },
    show(computer) {
      id('ports').hidden = !computer;
      id('controller').hidden = !computer || controllers.kind === 'NONE';
      if (!computer) return;
      stick.style.setProperty('--x', String(controllers.stick.x));
      stick.style.setProperty('--y', String(controllers.stick.y));
      const { pressed } = computer.ports[controllers.selected];
      const [first, second] = controllers.kind === 'PADDLE' ? [4, 8] : [16, 16];
      fires[0].toggleAttribute('data-pressed', (pressed & first) !== 0);
      fires[1].toggleAttribute('data-pressed', (pressed & second) !== 0);
      const next = reading(controllers.kind, controllers.selected, computer.ports[controllers.selected]);
      if (next !== written) id('reading').textContent = written = next;
    },
  };
}
