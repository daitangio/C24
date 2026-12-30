// The keyboard: 8×8 matrix of the C64, codes of every key and typing of texts.
//
// A key connects a line of port A of CIA 1 to one of port B. Its position is A × 8 + B,
// the same one the Kernal uses for the code table: the ROM gets it from here, so that
// emulator and Kernal do not diverge.

const NONE = 255;

// For each key: name and codes alone, with SHIFT, with C= and with CTRL. The codes are
// those of the C64. The exceptions are the combinations that on the C64 repeat another
// key or do nothing: they give the accented letters (C=) and the ASCII signs missing from
// the keyboard (CTRL).
type Key = readonly [name: string, alone: number, shift: number, commodore: number, ctrl: number];
const modifier = (name: string): Key => [name, NONE, NONE, NONE, NONE];

const KEYS: readonly Key[] = [
  ['DEL', 20, 148, 148, NONE], ['RETURN', 13, 141, 141, NONE], ['RIGHT', 29, 157, 157, NONE], ['F7', 136, 140, 140, NONE],
  ['F1', 133, 137, 137, NONE], ['F3', 134, 138, 138, NONE], ['F5', 135, 139, 139, NONE], ['DOWN', 17, 145, 145, NONE],

  ['3', 51, 35, 150, 28], ['W', 87, 215, 179, 23], ['A', 65, 193, 176, 1], ['4', 52, 36, 151, 159],
  ['Z', 90, 218, 173, 26], ['S', 83, 211, 174, 19], ['E', 69, 197, 177, 5], modifier('SHIFT'),

  ['5', 53, 37, 152, 156], ['R', 82, 210, 178, 18], ['D', 68, 196, 172, 4], ['6', 54, 38, 153, 30],
  ['C', 67, 195, 188, 3], ['F', 70, 198, 187, 6], ['T', 84, 212, 163, 20], ['X', 88, 216, 189, 24],

  ['7', 55, 39, 154, 31], ['Y', 89, 217, 183, 25], ['G', 71, 199, 165, 7], ['8', 56, 40, 155, 158],
  ['B', 66, 194, 191, 2], ['H', 72, 200, 180, 8], ['U', 85, 213, 184, 21], ['V', 86, 214, 190, 22],

  ['9', 57, 41, 41, 18], ['I', 73, 201, 162, 9], ['J', 74, 202, 181, 10], ['0', 48, 48, 48, 146],
  ['M', 77, 205, 167, 13], ['K', 75, 203, 161, 11], ['O', 79, 207, 185, 15], ['N', 78, 206, 170, 14],

  ['+', 43, 219, 166, NONE], ['P', 80, 208, 175, 16], ['L', 76, 204, 182, 12], ['-', 45, 221, 220, 126],
  ['.', 46, 62, 232, 125], [':', 58, 91, 236, 27], ['@', 64, 186, 164, NONE], [',', 44, 60, 224, 123],

  ['£', 92, 169, 168, 28], ['*', 42, 192, 223, 96], [';', 59, 93, 242, 29], ['HOME', 19, 147, 147, NONE],
  modifier('RIGHT SHIFT'), ['=', 61, 61, 249, 31], ['↑', 94, 222, 222, 30], ['/', 47, 63, 233, 124],

  ['1', 49, 33, 129, 144], ['←', 95, 95, 95, 6], modifier('CTRL'), ['2', 50, 34, 149, 5],
  ['SPACE', 32, 160, 160, NONE], modifier('C='), ['Q', 81, 209, 171, 17], ['STOP', 3, 131, 3, NONE],
];

const positions = new Map(KEYS.map(([name], i) => [name, i]));

export function position(name: string): number {
  const p = positions.get(name);
  if (p === undefined) throw new Error(`Unknown key: ${name}`);
  return p;
}

const SHIFT = position('SHIFT');
const MODIFIERS = [null, SHIFT, position('C='), position('CTRL')];
const MODIFIERS_ONLY = new Set([SHIFT, position('RIGHT SHIFT'), position('C='), position('CTRL')]);

// The key of a keystroke, without the modifiers that precede it.
const mainKey = ({ keys }: { keys: readonly number[] }): number => keys[keys.length - 1];

// Code table for the ROM: 4 blocks of 64 bytes.
export const KEY_CODES = Uint8Array.from([1, 2, 3, 4].flatMap((k) => KEYS.map((t) => t[k] as number)));

// Code used by the Kernal for a character typed on the host computer. Letters are
// swapped, as in the C64: the key alone gives the uppercase one.
export function kernalCode(letter: string): number {
  if (letter === '\n') return 13;
  if (letter === 'π') return 222;
  if (letter === '£') return 92; // the C64 key; the font shows a backslash
  const c = letter.charCodeAt(0);
  if (c >= 97 && c <= 122) return c - 32;
  if (c >= 65 && c <= 90) return c + 128;
  return c;
}

// Prepares a listing to be typed. Programs written on another computer have keywords in
// upper or lower case, but BASIC wants the key without SHIFT. Inside quotes, instead, every
// letter must appear as it is written.
export function fromListing(text: string): string {
  return text.split('\n').map((row) => row.split('"').map((part, i) => {
    if (i % 2 === 0) return part.toLowerCase();
    return [...part].map((l) => (l === l.toLowerCase() ? l.toUpperCase() : l.toLowerCase())).join('');
  }).join('"')).join('\n');
}

// Non-ASCII letters and signs that the C24 has. The others would fall on the codes of the
// graphics characters.
const NON_ASCII = 'àèéìòùπ£';

// Keys to press together to get a character, or null if there is none.
export function combination(letter: string): number[] | null {
  if (letter >= '\u00a0' && !NON_ASCII.includes(letter)) return null;
  const i = KEY_CODES.indexOf(kernalCode(letter));
  if (i < 0) return null;
  const modifier = MODIFIERS[i >> 6];
  return modifier === null ? [i & 63] : [modifier, i & 63];
}

// The Kernal reads the keyboard 60 times per second. A press must last long enough to be
// seen even at 50 frames per second, and so must the pause before pressing the same key
// again.
const FRAMES = 2;
// BASIC checks RUN/STOP between one statement and the next, and some last longer.
const STOP_FRAMES = 10;
const STOP = position('STOP');

interface Keystroke { name: string | null; keys: readonly number[]; frames: number; released: boolean }

export class Keyboard {
  // One byte per line of port A; the bit is 1 if the key is pressed.
  readonly matrix = new Uint8Array(8);

  // Keystrokes start one at a time, in the order they arrive: this way two keys pressed at
  // the same instant do not swap their modifiers.
  private queue: Keystroke[] = [];
  private active: Keystroke[] = [];
  private readonly releasedAt = new Map<number, number>();
  private frames = 0;
  private wait = 0;

  // Keys held down, identified by the name the caller gives them.
  press(name: string, keys: readonly number[]): void {
    if ([...this.queue, ...this.active].some((b) => b.name === name && !b.released)) return;
    this.queue.push({ name, keys, frames: 0, released: false });
  }

  release(name: string): void {
    for (const b of [...this.queue, ...this.active]) if (b.name === name) b.released = true;
  }

  releaseAll(): void {
    for (const b of [...this.queue, ...this.active]) b.released = true;
  }

  // Presses and releases a key combination.
  typeKeys(...keys: number[]): void {
    this.queue.push({ name: null, keys, frames: 0, released: true });
  }

  // Types a text one key at a time; missing characters are skipped.
  typeText(text: string): void {
    for (const letter of text.replaceAll('\r\n', '\n')) {
      const keys = combination(letter);
      if (keys) this.typeKeys(...keys);
    }
  }

  // Keystrokes waiting for their turn.
  get pending(): number { return this.queue.length; }

  // True while there is something left to type.
  get busy(): boolean { return this.queue.length > 0 || this.active.some((b) => b.released); }

  // To be called on every frame.
  frame(): void {
    this.frames++;
    this.active = this.active.filter((b) => {
      if (++b.frames < (mainKey(b) === STOP ? STOP_FRAMES : FRAMES) || !b.released) return true;
      this.releasedAt.set(mainKey(b), this.frames);
      return false;
    });
    if (this.wait > 0) this.wait--;
    const [next] = this.queue;
    if (next && this.wait === 0 && this.isFree(mainKey(next))) {
      this.queue.shift();
      this.active.push(next);
      this.wait = FRAMES;
    }
    this.update();
  }

  // A key can be pressed if it has been up for long enough.
  private isFree(key: number): boolean {
    return !this.active.some((b) => mainKey(b) === key)
      && this.frames - (this.releasedAt.get(key) ?? -FRAMES) >= FRAMES;
  }

  // Only the modifiers of the last keystroke count: fast typists press the next key before
  // releasing the one with SHIFT.
  private update(): void {
    this.matrix.fill(0);
    this.active.forEach((b, i) => {
      const last = i === this.active.length - 1;
      for (const t of b.keys) {
        if (last || !MODIFIERS_ONLY.has(t)) this.matrix[t >> 3] |= 1 << (t & 7);
      }
    });
  }

  // Port levels: a low line pulls down the lines connected to it by the keys.
  readonly pins = (a: number, b: number): readonly [number, number] => {
    let newA = a;
    let newB = b;
    for (let r = 0; r < 8; r++) {
      if (!(a & (1 << r))) newB &= ~this.matrix[r];
      if (~b & this.matrix[r]) newA &= ~(1 << r);
    }
    return [newA, newB];
  };
}
