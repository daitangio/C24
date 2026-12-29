import test from 'node:test';
import assert from 'node:assert/strict';
import { JOY, type Porta } from '../src/macchina/porte.ts';
import { Comandi, leggiGamepad, lettura, puntoIn, type StatoGamepad, type Tipo } from '../src/pagina/comandi.ts';

const { SU, GIU, SINISTRA, DESTRA, FUOCO } = JOY;

// Porte sporche: "aggiorna" deve scrivere tutto, anche ciò che è a riposo.
function prepara(tipo: Tipo, scelta: 0 | 1 = 1) {
  const porte: [Porta, Porta] = [{ premuti: 31, paddle: [1, 2] }, { premuti: 31, paddle: [3, 4] }];
  const c = new Comandi();
  c.tipo = tipo;
  c.scelta = scelta;
  const quadro = (...gamepad: StatoGamepad[]) => { c.aggiorna(porte, gamepad); return porte[scelta]; };
  return { c, porte, quadro };
}
const gamepad = (x = 0, y = 0, ...premuti: number[]): StatoGamepad => ({
  axes: [x, y], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: premuti.includes(i) })),
});
const VUOTA: Porta = { premuti: 0, paddle: [255, 255] };

test('senza nulla di collegato le porte sono vuote', () => {
  const { c, porte, quadro } = prepara('NIENTE');
  c.dito = { x: 1, y: 0 };
  c.pulsanti[0] = true;
  c.premi('ArrowUp');
  quadro(gamepad(1, 1, 0), gamepad(1, 1, 0));
  assert.deepEqual(porte, [VUOTA, VUOTA]);
});

test('joystick: il dito sulla leva sceglie tra 8 direzioni', () => {
  const { c, porte, quadro } = prepara('JOYSTICK');
  // Angoli in gradi, in senso orario a partire da destra: y cresce verso il basso.
  const casi: [number, number][] = [
    [0, DESTRA], [20, DESTRA], [25, DESTRA | GIU], [45, DESTRA | GIU], [90, GIU], [135, GIU | SINISTRA],
    [180, SINISTRA], [-160, SINISTRA], [-135, SINISTRA | SU], [-90, SU], [-45, SU | DESTRA], [-20, DESTRA],
  ];
  for (const [gradi, attesi] of casi) {
    const angolo = (gradi * Math.PI) / 180;
    c.dito = { x: Math.cos(angolo), y: Math.sin(angolo) };
    assert.deepEqual(quadro(), { premuti: attesi, paddle: [255, 255] }, `${gradi} gradi`);
  }
  c.dito = { x: 0.2, y: 0.2 };
  assert.equal(quadro().premuti, 0, 'vicino al centro la leva è a riposo');
  c.dito = { x: 0, y: -0.5 };
  assert.equal(quadro().premuti, SU);
  c.dito = null;
  assert.equal(quadro().premuti, 0, 'lasciata, torna al centro');
  assert.deepEqual(porte[0], VUOTA, 'l\'altra porta resta vuota');
});

test('joystick: i due pulsanti fanno fuoco, sulla porta scelta', () => {
  const { c, porte, quadro } = prepara('JOYSTICK', 0);
  c.pulsanti[0] = true;
  assert.equal(quadro().premuti, FUOCO);
  c.pulsanti[0] = false;
  c.pulsanti[1] = true;
  c.dito = { x: -1, y: 0 };
  assert.equal(quadro().premuti, FUOCO | SINISTRA);
  assert.deepEqual(porte[1], VUOTA);
  // Cambiando porta il joystick si stacca dalla prima.
  c.scelta = 1;
  quadro();
  assert.deepEqual(porte.map((p) => p.premuti), [0, FUOCO | SINISTRA]);
});

test('joystick: frecce e spazio, più tasti insieme', () => {
  const { c, quadro } = prepara('JOYSTICK');
  assert.equal(c.premi('ArrowUp'), true);
  assert.equal(c.premi('KeyA'), false, 'gli altri tasti restano alla tastiera');
  assert.equal(quadro().premuti, SU);
  c.premi('ArrowRight');
  c.premi('Space');
  assert.equal(quadro().premuti, SU | DESTRA | FUOCO);
  assert.equal(c.lascia('ArrowUp'), true);
  assert.equal(c.lascia('KeyA'), false);
  assert.equal(quadro().premuti, DESTRA | FUOCO);
  c.premi('ArrowLeft');
  assert.equal(quadro().premuti, FUOCO, 'una leva non va da due parti opposte');
  c.lascia('ArrowRight');
  assert.equal(quadro().premuti, SINISTRA | FUOCO);
  c.lascia('Space');
  c.lascia('ArrowLeft');
  c.premi('ArrowDown');
  assert.equal(quadro().premuti, GIU);
  c.dito = { x: 1, y: 0 };
  c.pulsanti[1] = true;
  c.lasciaTutto();
  assert.equal(quadro().premuti, 0);
});

test('joystick: gamepad con leva, croce e pulsanti', () => {
  const { quadro } = prepara('JOYSTICK');
  assert.equal(quadro(gamepad(0.1, -0.15)).premuti, 0, 'le leve consumate non tornano mai a zero');
  assert.equal(quadro(gamepad(-0.9, 0)).premuti, SINISTRA);
  assert.equal(quadro(gamepad(0.7, 0.7)).premuti, DESTRA | GIU);
  // Posizioni della croce nel "layout standard" del W3C: 12 su, 13 giù, 14 sinistra, 15 destra.
  assert.deepEqual([12, 13, 14, 15].map((b) => quadro(gamepad(0, 0, b)).premuti), [SU, GIU, SINISTRA, DESTRA]);
  assert.equal(quadro(gamepad(0, 0, 12, 15)).premuti, SU | DESTRA);
  assert.deepEqual([0, 1, 2, 3].map((b) => quadro(gamepad(0, 0, b)).premuti), [FUOCO, FUOCO, FUOCO, FUOCO]);
  assert.equal(quadro(gamepad(0, 0, 9)).premuti, 0, 'gli altri pulsanti non fanno nulla');
  assert.equal(quadro({ axes: [], buttons: [] }).premuti, 0, 'un gamepad senza leve');
});

test('il secondo gamepad va nell\'altra porta', () => {
  const { c, porte, quadro } = prepara('JOYSTICK', 0);
  c.pulsanti[0] = true;
  quadro(gamepad(-1), gamepad(0, 1, 0));
  assert.deepEqual(porte.map((p) => p.premuti), [SINISTRA | FUOCO, GIU | FUOCO]);
  quadro(gamepad(-1));
  assert.deepEqual(porte[1], VUOTA, 'scollegato');
});

test('paddle: il dito dà la posizione, che resta quando si lascia', () => {
  const { c, porte, quadro } = prepara('PADDLE');
  assert.deepEqual(quadro(), { premuti: 0, paddle: [128, 128] }, 'si parte da metà corsa');
  // In senso orario, cioè verso destra e verso il basso, il valore scende.
  c.dito = { x: 1, y: -1 };
  assert.deepEqual(quadro().paddle, [0, 255]);
  c.dito = { x: -1, y: 1 };
  assert.deepEqual(quadro().paddle, [255, 0]);
  c.dito = { x: 0.5, y: 0 };
  assert.deepEqual(quadro().paddle, [64, 128]);
  c.dito = null;
  assert.deepEqual(quadro().paddle, [64, 128]);
  assert.deepEqual(porte[0], VUOTA);
});

test('paddle: i pulsanti sono sulle linee di sinistra e destra', () => {
  const { c, quadro } = prepara('PADDLE');
  c.pulsanti[0] = true;
  assert.equal(quadro().premuti, SINISTRA);
  c.pulsanti[1] = true;
  assert.equal(quadro().premuti, SINISTRA | DESTRA);
  c.pulsanti[0] = false;
  assert.equal(quadro().premuti, DESTRA);
  c.pulsanti[1] = false;
  c.premi('Space');
  assert.equal(quadro().premuti, SINISTRA);
  c.lascia('Space');
  assert.deepEqual([0, 1, 2, 3].map((b) => quadro(gamepad(0, 0, b)).premuti), [SINISTRA, DESTRA, SINISTRA, DESTRA]);
});

test('paddle: frecce e gamepad girano la manopola un po\' a ogni quadro', () => {
  const { c, quadro } = prepara('PADDLE');
  const quadri = (n: number, ...pad: StatoGamepad[]) => { for (let i = 0; i < n; i++) quadro(...pad); return quadro(...pad).paddle; };
  c.premi('ArrowRight');
  const [dopo] = quadri(7);
  assert.ok(dopo < 128 && dopo > 64, `si muove senza saltare: ${dopo}`);
  assert.deepEqual(quadri(80), [0, 128], 'si ferma a fine corsa');
  c.lascia('ArrowRight');
  c.premi('ArrowLeft');
  assert.ok(quadri(3)[0] > 0, 'e riparte subito dall\'altra parte');
  c.lascia('ArrowLeft');
  const ferma = quadri(1);
  assert.deepEqual(quadri(20, gamepad(0.1, 0.1)), ferma, 'la leva a riposo non la muove');
  assert.deepEqual(quadri(200, gamepad(0, -1)), [ferma[0], 255]);
  // Una leva inclinata a metà gira più piano.
  quadri(200, gamepad(-1, 0));
  const piano = quadri(9, gamepad(0.5, 0))[0];
  quadri(200, gamepad(-1, 0));
  const forte = quadri(9, gamepad(1, 0))[0];
  assert.ok(255 - piano < 255 - forte, `${piano} e ${forte}`);
});

test('la leva da disegnare segue qualunque comando', () => {
  const joystick = prepara('JOYSTICK');
  joystick.c.dito = { x: 0.6, y: -0.6 };
  joystick.quadro();
  assert.deepEqual(joystick.c.leva, { x: 0.6, y: -0.6 });
  joystick.c.dito = { x: 3, y: 4 };
  joystick.quadro();
  assert.ok(Math.abs(Math.hypot(joystick.c.leva.x, joystick.c.leva.y) - 1) < 1e-9, 'non esce dal cerchio');
  joystick.c.dito = null;
  joystick.c.premi('ArrowLeft');
  joystick.quadro();
  assert.deepEqual(joystick.c.leva, { x: -1, y: 0 });
  joystick.c.lasciaTutto();
  joystick.quadro();
  assert.deepEqual(joystick.c.leva, { x: 0, y: 0 });

  const paddle = prepara('PADDLE');
  paddle.c.dito = { x: 0.25, y: 5 };
  paddle.quadro();
  paddle.c.dito = null;
  paddle.quadro();
  assert.deepEqual(paddle.c.leva, { x: 0.25, y: 1 });
});

test('il punto toccato va da -1 a 1 dentro la zona, anche se non è quadrata', () => {
  const zona = { left: 100, top: 50, width: 200, height: 100 };
  assert.deepEqual(puntoIn(zona, 200, 100), { x: 0, y: 0 });
  assert.deepEqual(puntoIn(zona, 100, 50), { x: -1, y: -1 });
  assert.deepEqual(puntoIn(zona, 250, 150), { x: 0.5, y: 1 });
  assert.deepEqual(puntoIn(zona, 400, 100), { x: 2, y: 0 }, 'il dito può uscire dalla zona');
});

test('gamepad: posti vuoti, browser senza gamepad e pagine a cui è vietato', () => {
  const uno = gamepad(1);
  assert.deepEqual(leggiGamepad({ getGamepads: () => [null, uno, null] }), [uno]);
  assert.deepEqual(leggiGamepad({}), []);
  assert.deepEqual(leggiGamepad({ getGamepads: () => { throw new Error('SecurityError'); } }), []);
});

test('la lettura mostra che cosa vede il BASIC', () => {
  const porta: Porta = { premuti: SU | FUOCO, paddle: [10, 200] };
  assert.equal(lettura('JOYSTICK', 0, porta), 'PEEK($DD01) = 238');
  assert.equal(lettura('JOYSTICK', 1, porta), 'PEEK($DD00) AND 248 = 112');
  assert.equal(lettura('PADDLE', 0, porta), 'PEEK($D419) = 10, PEEK($D41A) = 200');
  assert.equal(lettura('PADDLE', 1, porta), 'PEEK($D439) = 10, PEEK($D43A) = 200');
  assert.equal(lettura('NIENTE', 1, porta), '');
});
