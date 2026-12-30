// The test scenes. Each scene prepares the memory, then on every frame it moves the sprites
// in the RAM table, as a program would do during VBlank.

import { REG } from '../chip/ppu.ts';
import { color, writeColors } from '../chip/graphics.ts';
import type { Machine } from './machine.ts';
import { balloon, bird, gem, pearl } from './drawings.ts';

// "start" prepares memory and images and returns the functions to call on every frame and,
// if needed, before every line.
export interface SceneAnimation {
  step(t: number): void;
  line?(y: number): void;
}

export interface Scene {
  id: string;
  name: string;
  text: string;
  start(m: Machine): SceneAnimation;
}

const IN_FRONT = 32;
const FIRST_SPRITE_COLOR = 64;
const palette = (m: Machine, index: number, colors: string[]) => writeColors(m.ppu, index * 8, colors.map(color));
const spritePalette = (m: Machine, index: number, colors: string[]) => writeColors(m.ppu, FIRST_SPRITE_COLOR + index * 8, colors.map(color));
const wrap = (v: number, n: number) => ((v % n) + n) % n;

// Colors: transparent background, 3 tones, 2 alternating tones, basket or face, highlight.
const TINTS = [
  ['#000000', '#8e1b2e', '#d83a3a', '#f4735a', '#c98a2b', '#ffd670', '#7a4a26', '#fff3d6'],
  ['#000000', '#134a63', '#1f82a0', '#54bcc9', '#c9d8cf', '#f6f7ea', '#7a4a26', '#ffffff'],
  ['#000000', '#8a4a12', '#e08a1e', '#f8bd4a', '#8d2f4a', '#d85a72', '#6a3f22', '#fff6d0'],
  ['#000000', '#1d5a3e', '#3a9a5e', '#7dcc80', '#cfae3a', '#fbe88a', '#7a4a26', '#f7ffe6'],
  ['#000000', '#4a2a63', '#8450a0', '#b98ad0', '#b8c4d8', '#eef2fa', '#6a3f22', '#ffffff'],
  ['#000000', '#7a2a5a', '#c44f86', '#ee90b0', '#2c5a94', '#6aa0d8', '#7a4a26', '#fff0f4'],
  ['#000000', '#5a5148', '#a89a86', '#d8cbb4', '#8e1b2e', '#d83a3a', '#6a3f22', '#ffffff'],
];

function tints(m: Machine): void {
  TINTS.forEach((t, i) => spritePalette(m, i, t));
  spritePalette(m, 7, ['#000000', '#2a2440', '#54607a', '#8a90a8', '#c8ccd8', '#e8eaf0', '#ffffff', '#ffffff']);
}

// Gems: six tones of the same color, from the darkest, and the white edge.
const GEMS = [
  ['#000000', '#5e0f22', '#8e1b2e', '#c2303a', '#e2604f', '#f6937a', '#ffc9b0', '#ffffff'],
  ['#000000', '#0c3448', '#145a78', '#1f82a0', '#46a8bc', '#86d0d8', '#c8f0f0', '#ffffff'],
  ['#000000', '#6a3408', '#a05a10', '#d8861c', '#f0ac38', '#fbcc66', '#fdeaa8', '#ffffff'],
  ['#000000', '#10402c', '#1d6a44', '#35965c', '#62ba78', '#98d89c', '#d0f4c8', '#ffffff'],
  ['#000000', '#36194e', '#5a3280', '#8450a0', '#a878c4', '#cda6e0', '#ecd6f6', '#ffffff'],
  ['#000000', '#5a1840', '#8c2c62', '#c04a84', '#dc7ca4', '#f0a8c0', '#fbd8e2', '#ffffff'],
  ['#000000', '#2c3444', '#4c586c', '#748298', '#9cacbe', '#c4d0dc', '#e8eef4', '#ffffff'],
];
const gemTints = (m: Machine) => GEMS.forEach((t, i) => spritePalette(m, i, t));

// The sky: a gradient as long as the screen. Color 0 changes on every line.
const SKY = ['#24386e', '#3f5c98', '#7c86b4', '#c99aa8', '#f3b08c', '#fbd3a0'];
export const GRADIENT = Array.from({ length: 200 }, (_, y) => {
  const t = Math.min(0.9999, y / 150) * (SKY.length - 1);
  const i = Math.floor(t);
  const channel = (c: string, k: number) => parseInt(c.slice(1 + k * 2, 3 + k * 2), 16);
  const mixed = [0, 1, 2].map((k) => Math.round(channel(SKY[i], k) + (channel(SKY[i + 1], k) - channel(SKY[i], k)) * (t - i)));
  return color('#' + mixed.map((v) => v.toString(16).padStart(2, '0')).join(''));
});

// Sum of sines: periods in 320 pixels, amplitude and phase of each one.
const waves = (x: number, ...terms: [number, number, number][]) => terms.reduce((s, [periods, amplitude, phase]) => s + amplitude * Math.sin((x / 320) * Math.PI * periods + phase), 0);
const hills = [
  { color: 1, top: (x: number) => 140 + waves(x, [3, 7, 0.4], [7, 3, 1.2]) },
  { color: 2, top: (x: number) => 154 + waves(x, [2, 8, 2.1], [5, 3, 0.3]) },
  { color: 3, top: (x: number) => 172 + waves(x, [1, 9, 0.2], [4, 3, 2.4]) },
];

function landscape(x: number, y: number): number {
  let c = 0;
  for (const hill of hills) {
    const top = hill.top(x);
    if (y < top) continue;
    c = hill.color;
    if (y < top + 1.5 && c > 1) c = c === 3 ? 4 : 5;
  }
  // Cone-shaped trees on the nearest hill, one every 40 pixels.
  const step = Math.floor(x / 40);
  const ax = step * 40 + 12 + (step * 17) % 16;
  const base = hills[2].top(ax) + 5;
  const treeHeight = 13 + (step * 7) % 5;
  const h = base - y;
  if (h >= 0 && h < treeHeight && Math.abs(x - ax) < (1 - h / treeHeight) * 7) return x < ax ? 6 : 7;
  return c;
}

const balloons: Scene = {
  id: 'balloons',
  name: 'Balloons',
  text: '60 balloons and 68 birds. The hills are characters with the priority bit: they cover the sprites, the sky does not. The gradient changes one color on every line.',
  start(m) {
    tints(m);
    palette(m, 0, ['#24386e', '#fff3d6']);
    palette(m, 1, ['#24386e', '#8d7fa6', '#5c7f86', '#2f6350', '#5f9468', '#83a29a', '#1f4a3e', '#173830']);
    palette(m, 2, ['#1a2430', '#f4f1e4', '#d83a3a']);

    // Rows 16 to 23 repeat mirrored: 40 columns of tiles are enough.
    const tiles = new Map<string, number>();
    const freeCodes = [...Array(96).keys()].map((i) => 160 + i).concat([...Array(32).keys()], [...Array(26).keys()].map((i) => 134 + i));
    for (let row = 16; row < 24; row++) {
      for (let column = 0; column < 40; column++) {
        const pixels = Array.from({ length: 64 }, (_, i) => landscape(column * 8 + (i & 7), row * 8 + (i >> 3)));
        const key = pixels.join('');
        let tile = tiles.get(key);
        if (tile === undefined) {
          const isFree = freeCodes.shift();
          if (isFree === undefined) throw new Error('The landscape uses too many characters');
          tile = m.character(isFree, (x, y) => pixels[y * 8 + x]);
          tiles.set(key, tile);
        }
        m.cell(column, row, tile, 1 | IN_FRONT);
        m.cell(79 - column, row, tile, 1 | IN_FRONT | 8);
      }
    }
    m.fill(0, 24, 80, 1, ' ', 2 | IN_FRONT);
    m.write(1, 24, 'C24   Reduced PPU   80×25 characters, 128 sprites, 128 colors'.replace('×', 'x'), 2 | IN_FRONT);

    const image = m.image(32, balloon);
    const smallImages = [m.image(8, bird(0)), m.image(8, bird(1))];
    return {
      step(t) {
        for (let i = 0; i < 60; i++) {
          const speed = 0.9 - i * 0.012;
          m.putSprite(i, {
            x: Math.floor(wrap(i * 173 + t * speed, 720)) - 40,
            y: Math.round(4 + (i * 61) % 118 + 5 * Math.sin(t / 50 + i)) & 255,
            large: true, palette: i % 7, image,
          });
        }
        for (let i = 60; i < 128; i++) {
          const flock = Math.floor((i - 60) / 17);
          const n = (i - 60) % 17;
          m.putSprite(i, {
            x: Math.floor(wrap(700 - t * (0.5 + flock * 0.12) + flock * 190 + Math.abs(n - 8) * 11, 760)) - 60,
            y: 14 + flock * 27 + n * 3,
            palette: 7, image: smallImages[((t >> 3) + n) & 1],
          });
        }
      },
      line(y) {
        if (y >= 200) return;
        writeColors(m.ppu, 0, [GRADIENT[y]]);
        writeColors(m.ppu, 8, [GRADIENT[y]]);
      },
    };
  },
};

function backdrop(m: Machine, title: string): void {
  palette(m, 0, ['#17202b', '#aeb9c4', '#5d6b7a']);
  palette(m, 2, ['#17202b', '#f4f1e4']);
  m.write(1, 24, title, 2);
}

const full: Scene = {
  id: 'full',
  name: 'Full line',
  text: 'Four bands of 30 sprites of 32×32 and 2 of 8×8, the most allowed. Where all 32 are present the chip uses 182 accesses out of 182, without losing a sprite.',
  start(m) {
    gemTints(m);
    backdrop(m, '4 bands x 32 sprites = 128 sprites');
    const image = m.image(32, gem);
    const smallImage = m.image(8, pearl);
    return {
      step(t) {
        for (let band = 0; band < 4; band++) {
          const y = 6 + band * 47;
          const direction = band % 2 ? -1 : 1;
          for (let n = 0; n < 30; n++) {
            const phase = t / 40 * direction + n * 0.21 + band;
            m.putSprite(band * 32 + n, {
              x: Math.round(24 + n * 19.3 + 16 * Math.sin(phase)),
              y, large: true, palette: (n + band) % 7, image,
            });
          }
          for (let n = 0; n < 2; n++) {
            m.putSprite(band * 32 + 30 + n, {
              x: n ? 624 : 8, y: y + 12, palette: 1, image: smallImage,
            });
          }
        }
      },
    };
  },
};

const tooMany: Scene = {
  id: 'too-many',
  name: 'Too many sprites',
  text: '128 crowding 32×32 sprites. Beyond 30 per line the chip skips those with the highest number and raises the flag: missing or cut gems are the limit, not a bug.',
  start(m) {
    gemTints(m);
    backdrop(m, '128 sprites of 32x32');
    const image = m.image(32, gem);
    return {
      step(t) {
        const amplitude = 46 + 40 * Math.sin(t / 110);
        for (let i = 0; i < 128; i++) {
          m.putSprite(i, {
            x: Math.round(wrap(i * 41 + t * 1.2, 700)) - 40,
            y: Math.round(80 + amplitude * Math.sin(i * 0.61 + t / 38)) & 255,
            large: true, palette: i % 7, image,
          });
        }
      },
    };
  },
};

const characters: Scene = {
  id: 'characters',
  name: 'Characters',
  text: 'The font, 1 bit per pixel in ROM, expanded in RAM to 3 bits: graphics characters, accented letters and ASCII. Each cell picks one of the 8 palettes and the flips.',
  start(m) {
    tints(m);
    const pairs = [['#17202b', '#f4f1e4'], ['#d83a3a', '#fff3d6'], ['#e08a1e', '#2a1a08'], ['#f0cf4a', '#2a2408'], ['#3a9a5e', '#f7ffe6'], ['#1f82a0', '#f2fbff'], ['#8450a0', '#fbf2ff'], ['#d8cbb4', '#2a241c']];
    pairs.forEach((c, i) => palette(m, i, c));
    m.write(3, 1, 'The 128 characters of the font');
    for (let c = 0; c < 128; c++) m.cell(3 + (c % 16) * 2, 3 + (c >> 4) * 2, c, 0);
    m.write(42, 1, '8 palettes for text');
    for (let p = 0; p < 8; p++) m.write(42, 3 + p, `  Palette ${p}: background and text `, p);
    m.write(42, 12, 'Flip of each cell');
    ['normal', 'horizontal', 'vertical', 'both'].forEach((name, f) => {
      [...'C24 PRF'].forEach((l, i) => m.cell(42 + i, 14 + f, l.charCodeAt(0), 5 | (f << 3)));
      m.write(51, 14 + f, name);
    });
    m.write(3, 19, 'Accented letters: perché, già, lì, però, più.   10 PRINT "HELLO"', 0);
    m.write(3, 21, 'Reduced PPU: 640x200 pixels, 16-bit cells, 256 characters at a time', 0);
    const image = m.image(32, balloon);
    return {
      step(t) {
        for (let i = 0; i < 4; i++) {
          m.putSprite(i, { x: Math.floor(wrap(i * 170 + t * 0.7, 700)) - 40, y: 164 + Math.round(3 * Math.sin(t / 30 + i)), large: true, palette: i, image });
        }
      },
    };
  },
};

export const SCENES: Scene[] = [balloons, full, tooMany, characters];

export function sceneById(id: string): Scene {
  const scene = SCENES.find((s) => s.id === id);
  if (!scene) throw new Error(`Unknown scene: ${id}`);
  return scene;
}

// Prepares a frame: updated sprite table, then all the lines.
export function runScene(m: Machine, animation: SceneAnimation, t: number): void {
  animation.step(t);
  m.ppu.read(REG.STATUS);
  m.ppu.runFrame(animation.line?.bind(animation));
}
