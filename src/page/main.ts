// The page: draws the screen and the access bar, and runs the frames at the right rate
// (60.05 Hz NTSC, 49.97 Hz PAL).

import { WIDTH, HEIGHT, ACCESSES_PER_LINE, CYCLES_PER_LINE, type Standard } from '../chip/parameters.ts';
import { Machine } from '../demo/machine.ts';
import type { PPU, Usage } from '../chip/ppu.ts';
import { SCENES, runScene, type SceneAnimation, type Scene } from '../demo/scenes.ts';
import { C24 } from '../machine/c24.ts';
import { combination, fromListing, position } from '../machine/keyboard.ts';
import { ROM } from '../rom/rom.ts';
import { EXAMPLES } from '../demo/examples.ts';
import { createControllerPanel } from './controller-panel.ts';
import { createPanel } from './tape-panel.ts';
import { createSound } from './sound.ts';

function id<T extends HTMLElement = HTMLElement>(name: string): T {
  const element = document.getElementById(name);
  if (!element) throw new Error(`Missing element "${name}"`);
  return element as T;
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const c = canvas.getContext('2d');
  if (!c) throw new Error('The browser does not offer the 2D canvas');
  return c;
}

const PIXEL_CLOCK: Record<Standard, number> = { NTSC: 14_318_182, PAL: 14_187_580 };

// Scenes run by the whole computer: it powers on and, if there is a command, types it.
interface Startup { id: string; name: string; text: string; command: string }

const COMPUTER: Startup = {
  id: 'computer',
  name: 'Computer',
  text: 'The C24 just powered on, with BASIC 2.5. Tap the screen and type, for example PRINT HEX$(53280), or paste a program.',
  command: '',
};
const BASIC: Startup = {
  id: 'basic',
  name: 'BASIC program',
  text: 'The page types a program, faster than normal, and starts it. RUN/STOP stops it; then LIST shows it and you can change it.',
  command: `${EXAMPLES.WAVE.listing}\nRUN\n`,
};
const MUSIC: Startup = {
  id: 'music',
  name: 'Music',
  text: 'A four-part canon in BASIC: two voices on SID 1, on the left, and two on SID 2, on the right. RUN/STOP stops it; RUN/STOP with RESTORE also silences the notes.',
  command: `${EXAMPLES.CANON.listing}\nRUN\n`,
};
const DEMO: Startup = {
  id: 'demo',
  name: 'Machine language',
  text: 'A program in ROM, started with SYS $804400. On every line an interrupt changes the color of the sky; on every frame the program moves 128 sprites. RUN/STOP returns to BASIC.',
  command: 'SYS $804400\n',
};
const GAME: Startup = {
  id: 'game',
  name: 'Game',
  text: 'Wall, written in BASIC: hit the ball back with the bat. Fire starts the game. Try connecting a paddle in place of the joystick.',
  command: `${EXAMPLES.WALL.listing}\nRUN\n`,
};
const STARTUPS = [COMPUTER, BASIC, GAME, MUSIC, DEMO];

// The TypeScript scenes use only the video chip, the others the whole machine. In both cases
// the page looks at "ppu".
const machine = new Machine();
let computer: C24 | null = null;
let animation: SceneAnimation | null = null;
let ppu: PPU = machine.ppu;
let frame = imageOf(ppu);
let time = 0;
let cpuLoad = 0;
let standard: Standard = 'NTSC';
let spritesOn = true;
let paused = false;
let current: Startup | Scene = COMPUTER;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const screen = context2d(id<HTMLCanvasElement>('screen'));

function imageOf({ pixels }: PPU): ImageData {
  return new ImageData(new Uint8ClampedArray(pixels.buffer), WIDTH, HEIGHT);
}

// Access bar: one pixel per access and one per line. Next to the screen it is vertical,
// below the screen (phone) it is rotated.
const COLORS: [Usage, number][] = [['refresh', 0xff94a2a8], ['map', 0xffc8863f], ['characters', 0xff1fa5e2], ['sprite', 0xff2f38d2]];
const FULL = 0xff4f58ff;
const EMPTY = 0xff2a2624;
const narrow = matchMedia('(max-width: 700px)');
const canvas = id<HTMLCanvasElement>('meter');
const meter = context2d(canvas);
let bar = meter.createImageData(ACCESSES_PER_LINE, HEIGHT);
function prepareMeter(): void {
  [canvas.width, canvas.height] = narrow.matches ? [HEIGHT, ACCESSES_PER_LINE] : [ACCESSES_PER_LINE, HEIGHT];
  bar = meter.createImageData(canvas.width, canvas.height);
}
narrow.addEventListener('change', () => { prepareMeter(); show(); });

function drawMeter(): void {
  const points = new Uint32Array(bar.data.buffer);
  const rotated = narrow.matches;
  for (let y = 0; y < HEIGHT; y++) {
    let a = 0;
    const total = COLORS.reduce((s, [usage]) => s + ppu.usage[usage][y], 0);
    const fill = (color: number, upTo: number) => {
      for (; a < upTo; a++) points[rotated ? (ACCESSES_PER_LINE - 1 - a) * HEIGHT + y : y * ACCESSES_PER_LINE + a] = color;
    };
    for (const [usage, color] of COLORS) fill(usage === 'sprite' && total === ACCESSES_PER_LINE ? FULL : color, a + ppu.usage[usage][y]);
    fill(EMPTY, ACCESSES_PER_LINE);
  }
  meter.putImageData(bar, 0, 0);
}

function show(): void {
  screen.putImageData(frame, 0, 0);
  controllers.show(computer);
  drawMeter();
}

function showNumbers(): void {
  let peak = 0;
  for (let y = 0; y < HEIGHT; y++) peak = Math.max(peak, COLORS.reduce((s, [usage]) => s + ppu.usage[usage][y], 0));
  id('peak').textContent = String(peak);
  id('on-line').textContent = String(Math.max(...ppu.spritesOnLine));
  id('skipped').textContent = String(Math.max(...ppu.skippedOnLine));
  id('cpu').textContent = computer ? `${Math.round(cpuLoad * 100)}%` : 'no';
  id('cpu-note').textContent = computer ? 'of the time' : 'scene without CPU';
}

function advance(): void {
  const control = ppu.reg[0];
  if (control & 1) ppu.write(0, spritesOn ? control | 2 : control & ~2);
  if (computer) {
    controllers.update(computer);
    cpuLoad = computer.runFrame();
  } else if (animation) runScene(machine, animation, time++);
}

function choose(scene: Startup | Scene): void {
  current = scene;
  time = 0;
  if ('start' in scene) {
    computer = null;
    ppu = machine.ppu;
    ppu.standard = standard;
    machine.clear();
    animation = scene.start(machine);
  } else {
    animation = null;
    computer = new C24({ rom: ROM, standard });
    ppu = computer.ppu;
  }
  frame = imageOf(ppu);
  id('description').textContent = scene.text;
  id('special-keys').hidden = keyInput.disabled = !computer;
  tape.attach(computer);
  if (scene === GAME) controllers.choose('JOYSTICK', 1);
  for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.id === scene.id));
  // The computer must run to respond to the keyboard, the scenes do not.
  setPaused(reducedMotion.matches && scene !== COMPUTER);
  // The first frames are for startup: before that the Kernal does not read the keyboard. If
  // the scene starts paused, we also wait for the command to be typed and run.
  for (let i = 0; i < 6; i++) advance();
  if (computer && !('start' in scene)) {
    computer.keyboard.typeText(fromListing(scene.command));
    while (paused && computer.keyboard.busy) advance();
    for (let i = 0; paused && i < 60; i++) advance();
  }
  show();
  showNumbers();
}

function setPaused(value: boolean): void {
  paused = value;
  id('pause').textContent = paused ? 'Resume' : 'Pause';
}

// ---- Keyboard ---------------------------------------------------------------
//
// A transparent text area over the screen receives what is typed. With a real keyboard the
// key events are enough; phone keyboards often do not send them, so we look at how the text
// changes.
const keyInput = id<HTMLTextAreaElement>('key-input');
const SHIFT = position('SHIFT');
const PHYSICAL_KEYS: Record<string, number[]> = {
  Enter: [position('RETURN')],
  Backspace: [position('DEL')],
  Delete: [position('DEL')],
  Insert: [SHIFT, position('DEL')],
  Home: [position('HOME')],
  Escape: [position('STOP')],
  ArrowRight: [position('RIGHT')],
  ArrowLeft: [SHIFT, position('RIGHT')],
  ArrowDown: [position('DOWN')],
  ArrowUp: [SHIFT, position('DOWN')],
};

// CTRL and C= from the buttons apply to the next key.
let modifier: number | null = null;
function setModifier(next: number | null): void {
  modifier = next;
  for (const b of id('special-keys').querySelectorAll<HTMLElement>('[data-hold]')) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.hold) === next));
  }
}

function withModifier(pressed: number[]): number[] {
  if (modifier === null) return pressed;
  const together = [modifier, ...pressed.slice(-1)];
  setModifier(null);
  return together;
}

function typeText(text: string): void {
  for (const letter of text) {
    const pressed = combination(letter);
    if (pressed) computer?.keyboard.typeKeys(...withModifier(pressed));
  }
}

function keyPressed(e: KeyboardEvent): void {
  if (!computer || e.isComposing) return;
  // AltGr types normal characters; the other combinations belong to the browser.
  if ((e.ctrlKey || e.metaKey) && !e.getModifierState('AltGraph')) return;
  const character = [...e.key].length === 1;
  const pressed = character ? combination(e.key) : PHYSICAL_KEYS[e.key];
  if (!pressed && !character) return;
  e.preventDefault();
  if (pressed && !e.repeat) {
    computer.keyboard.press(e.code || e.key, e.key === 'Home' && e.shiftKey ? [SHIFT, ...pressed] : withModifier(pressed));
  }
}
const keyReleased = (e: KeyboardEvent): void => computer?.keyboard.release(e.code || e.key);
const releaseKeys = (): void => computer?.keyboard.releaseAll();
keyInput.addEventListener('keydown', keyPressed);
keyInput.addEventListener('keyup', keyReleased);
keyInput.addEventListener('blur', releaseKeys);
keyInput.addEventListener('paste', (e) => {
  e.preventDefault();
  typeText(fromListing((e.clipboardData?.getData('text') ?? '').replaceAll('\r\n', '\n')));
});

// The initial spaces make deletion detectable even on an empty area.
const BLANK_INPUT = '    ';
let written = BLANK_INPUT;
function clearInput(): void {
  keyInput.value = written = BLANK_INPUT;
  keyInput.setSelectionRange(BLANK_INPUT.length, BLANK_INPUT.length);
}
keyInput.addEventListener('focus', clearInput);
keyInput.addEventListener('input', (e) => {
  const next = keyInput.value;
  let equalCount = 0;
  while (equalCount < next.length && next[equalCount] === written[equalCount]) equalCount++;
  for (let i = written.length; i > equalCount; i--) computer?.keyboard.typeKeys(...PHYSICAL_KEYS.Backspace);
  typeText(next.slice(equalCount));
  written = next;
  if (!(e instanceof InputEvent && e.isComposing)) clearInput();
});
keyInput.addEventListener('compositionend', clearInput);

const SPECIAL_KEYS: [name: string, label: string, press: () => void, hold?: number][] = [
  ['STOP', 'RUN/STOP', () => pressKeys(position('STOP'))],
  ['RESTORE', 'RUN/STOP with RESTORE, restarts the Kernal', () => restart()],
  ['CTRL', 'CTRL for the next key', () => hold(position('CTRL')), position('CTRL')],
  ['C=', 'C= for the next key', () => hold(position('C=')), position('C=')],
  ['HOME', 'HOME, cursor to the top left', () => pressKeys(position('HOME'))],
  ['CLR', 'CLR, clears the screen', () => pressKeys(SHIFT, position('HOME'))],
  ['INST', 'INST, opens a space', () => pressKeys(SHIFT, position('DEL'))],
  ['DEL', 'DEL, deletes', () => pressKeys(position('DEL'))],
  ['←', 'Cursor left', () => pressKeys(...PHYSICAL_KEYS.ArrowLeft)],
  ['↑', 'Cursor up', () => pressKeys(...PHYSICAL_KEYS.ArrowUp)],
  ['↓', 'Cursor down', () => pressKeys(...PHYSICAL_KEYS.ArrowDown)],
  ['→', 'Cursor right', () => pressKeys(...PHYSICAL_KEYS.ArrowRight)],
];
const pressKeys = (...pressed: number[]): void => computer?.keyboard.typeKeys(...pressed);
const hold = (key: number): void => setModifier(modifier === key ? null : key);

// RESTORE alone does nothing: the button also presses RUN/STOP, as you would do with two
// hands on the real keyboard.
function restart(): void {
  if (!computer) return;
  const stop = position('STOP');
  const { matrix } = computer.keyboard;
  pressKeys(stop);
  for (let i = 0; i < 8 && !(matrix[stop >> 3] & (1 << (stop & 7))); i++) advance();
  computer.restore();
}

id('special-keys').append(...SPECIAL_KEYS.map(([name, label, press, key]) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = name;
  b.ariaLabel = label;
  if (key !== undefined) {
    b.dataset.hold = String(key);
    b.setAttribute('aria-pressed', 'false');
  }
  // Whoever is typing does not lose focus, and the phone does not close the keyboard.
  b.onpointerdown = (e) => e.preventDefault();
  b.onmousedown = (e) => e.preventDefault();
  b.onclick = press;
  return b;
}));

const controllers = createControllerPanel(id, { press: keyPressed, release: keyReleased, releaseAll: releaseKeys });
const tape = createPanel(id('recorder'), (listing) => typeText(fromListing(listing.replaceAll('\r\n', '\n'))));

// ---- Page controls ----------------------------------------------------------
const buttons = [...STARTUPS, ...SCENES].map((s) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.id = s.id;
  b.textContent = s.name;
  b.onclick = () => {
    choose(s);
    if (s === COMPUTER) keyInput.focus({ preventScroll: true });
    if (s === GAME) {
      id('stick').focus({ preventScroll: true });
      id('screen').scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth' });
    }
  };
  return b;
});
id('scenes').append(...buttons);
id('pause').onclick = () => setPaused(!paused);
id('step').onclick = () => { setPaused(true); advance(); show(); showNumbers(); };
id('sprite').onclick = () => {
  spritesOn = !spritesOn;
  id('sprite').setAttribute('aria-pressed', String(spritesOn));
  if (paused) { advance(); show(); showNumbers(); }
};
// NTSC and PAL are two different models: switching means powering on again.
id('pal').onclick = () => {
  standard = standard === 'PAL' ? 'NTSC' : 'PAL';
  id('pal').setAttribute('aria-pressed', String(standard === 'PAL'));
  choose(current);
};

const sound = createSound();
id('sound').onclick = () => {
  sound.enabled = !sound.enabled;
  id('sound').setAttribute('aria-pressed', String(sound.enabled));
};
id('mono').onclick = () => {
  sound.mono = !sound.mono;
  id('mono').setAttribute('aria-pressed', String(sound.mono));
};

const fastTape = id<HTMLInputElement>('fast-tape');
function shouldRunFast({ keyboard, recorder }: C24): boolean {
  return keyboard.pending > 8 || (fastTape.checked && recorder.turning);
}

let last = 0;
let remainder = 0;
let drawn = 0;
function loop(now: number): void {
  requestAnimationFrame(loop);
  const duration = (CYCLES_PER_LINE * ppu.lines * 1000) / PIXEL_CLOCK[ppu.standard];
  // A tolerance of 1 ms avoids alternating 0 and 2 frames on 60 Hz screens.
  remainder = Math.min(remainder + now - last, duration * 3);
  last = now;
  if (paused) { remainder = 0; return; }
  if (remainder < duration - 1) return;
  // When the computer runs fast the audio is silent: it would be too high-pitched.
  const sids = computer && !shouldRunFast(computer) ? computer.sid : null;
  if (computer) sound.prepare(computer.sid, sids !== null);
  while (remainder >= duration - 1) { advance(); remainder -= duration; }
  if (sids) sound.send(sids);
  // Whoever waits for the tape, or for a long text to be typed, should not wait in real time:
  // the computer runs fast. The chip draws only the last frame.
  const start = performance.now();
  while (computer && shouldRunFast(computer) && performance.now() - start < 11) {
    ppu.drawing = false;
    advance();
  }
  if (!ppu.drawing) {
    ppu.drawing = true;
    advance();
  }
  show();
  if (++drawn % 12 === 0) showNumbers();
  tape.update();
}

prepareMeter();
clearInput();
choose(COMPUTER);
requestAnimationFrame(loop);
