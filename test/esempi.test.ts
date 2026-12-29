import test from 'node:test';
import assert from 'node:assert/strict';
import { ESEMPI } from '../src/demo/esempi.ts';
import { JOY, type Porta } from '../src/macchina/porte.ts';
import { Terminale } from '../strumenti/basic.ts';

const { SINISTRA, DESTRA, FUOCO } = JOY;

// Il gioco avviato, con la palla (sprite 0) e la racchetta (sprite 1 e 2) nella tabella.
function muro() {
  const t = new Terminale();
  t.batti(ESEMPI.MURO.listato);
  const { m } = t;
  m.tastiera.batti('run\n');
  const quadri = (n: number) => { for (let i = 0; i < n; i++) m.eseguiQuadro(); };
  const sprite = (n: number) => {
    const i = 0x13000 + n * 6;
    return { x: m.ram[i] | ((m.ram[i + 1] & 3) << 8), y: m.ram[i + 2] };
  };
  quadri(120);
  return { porta: m.porte[1] as Porta, quadri, sprite, racchetta: () => sprite(1).x };
}

test('muro: il joystick sposta la racchetta fino ai bordi', () => {
  const { porta, quadri, sprite, racchetta } = muro();
  const centro = racchetta();
  assert.ok(centro > 200 && centro < 400, `parte dal centro: ${centro}`);
  porta.premuti = SINISTRA;
  quadri(10);
  assert.ok(racchetta() < centro);
  quadri(120);
  assert.equal(racchetta(), 0);
  porta.premuti = DESTRA;
  quadri(240);
  assert.equal(racchetta(), 640 - 64);
  assert.equal(sprite(2).x, 640 - 32, 'le due metà restano unite');
  porta.premuti = 0;
  quadri(10);
  assert.equal(racchetta(), 640 - 64, 'e poi si ferma');
});

test('muro: il paddle sposta la racchetta; a destra il valore è più basso', () => {
  const { porta, quadri, racchetta } = muro();
  const posizioni = [250, 128, 0].map((valore) => {
    porta.paddle[0] = valore;
    quadri(20);
    return racchetta();
  });
  assert.ok(posizioni[0] < 20 && posizioni[2] > 556, `${posizioni}`);
  assert.ok(Math.abs(posizioni[1] - 288) < 12, `${posizioni}`);
});

test('muro: il fuoco lancia la palla, che rimbalza sulla racchetta', () => {
  const { porta, quadri, sprite, racchetta } = muro();
  const ferma = sprite(0);
  quadri(30);
  assert.deepEqual(sprite(0), ferma, 'aspetta il fuoco');
  // Il giocatore segue la palla.
  let premuto: number = FUOCO;
  let prima = sprite(0).y;
  let scendeva = false;
  let rimbalzi = 0;
  for (let i = 0; i < 1200 && rimbalzi < 3; i++) {
    porta.premuti = premuto | (sprite(0).x < racchetta() + 16 ? SINISTRA : sprite(0).x > racchetta() + 40 ? DESTRA : 0);
    quadri(1);
    if (i > 10) premuto = 0;
    const { y } = sprite(0);
    if (y > prima) scendeva = true;
    if (y < prima && scendeva) { rimbalzi++; scendeva = false; assert.ok(prima > 150, `rimbalza in basso: ${prima}`); }
    prima = y;
  }
  assert.equal(rimbalzi, 3);
});
