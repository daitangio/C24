import test from 'node:test';
import assert from 'node:assert/strict';
import type { Standard } from '../src/chip/parametri.ts';
import { PPU, REG, CONTROLLO, STATO, CELLA, inRgba } from '../src/chip/ppu.ts';
import { scriviImmagine, scriviCella, scriviSprite, scriviColori, type Sprite } from '../src/chip/grafica.ts';

const BANCO = 0x10000;
const MAPPA = 0x0000, CARATTERI = 0x1000, TABELLA = 0x3000, GRANDE = 0x3400, PICCOLO = 0x3800;
const BIANCO = 0xffffffff;

// Macchina di prova: ogni colore della palette ha un valore diverso, uguale al
// proprio numero, così dal pixel si risale alla voce usata.
function prepara(opzioni?: { standard?: Standard }) {
  const ram = new Uint8Array(1 << 20);
  const ppu = new PPU(ram, opzioni);
  ppu.scrivi(REG.CONTROLLO, CONTROLLO.VIDEO | CONTROLLO.SPRITE);
  ppu.scrivi(REG.BANCO, 1);
  ppu.scrivi(REG.CARATTERI + 1, CARATTERI >> 8);
  ppu.scrivi(REG.SPRITE + 1, TABELLA >> 8);
  scriviColori(ppu, 0, Array.from({ length: 128 }, (_, i) => i));
  scriviImmagine(ram, BANCO + GRANDE, 32, () => 1);
  scriviImmagine(ram, BANCO + PICCOLO, 8, () => 2);
  for (let i = 0; i < 128; i++) nascondi(ram, i);
  return { ram, ppu };
}
type Aspetto = Partial<Sprite>;
const nascondi = (ram: Uint8Array, i: number) => scriviSprite(ram, BANCO + TABELLA, i, { x: 0, y: 210, immagine: PICCOLO });
const grande = (ram: Uint8Array, i: number, x: number, y: number, altro?: Aspetto) => scriviSprite(ram, BANCO + TABELLA, i, { x, y, grande: true, immagine: GRANDE, ...altro });
const piccolo = (ram: Uint8Array, i: number, x: number, y: number, altro?: Aspetto) => scriviSprite(ram, BANCO + TABELLA, i, { x, y, immagine: PICCOLO, ...altro });

// Il primo quadro serve solo a leggere tabella e mappa nel VBlank: la tabella
// interna è ancora vuota, quindi i flag che alza non contano.
function quadro(ppu: PPU) {
  ppu.eseguiQuadro();
  ppu.leggi(REG.STATO);
  ppu.eseguiQuadro();
}
const voce = (ppu: PPU, x: number, y: number) => {
  const p = ppu.pixel[y * 640 + x];
  return ppu.rgba.indexOf(p);
};
const totale = (ppu: PPU, y: number) => Object.values(ppu.uso).reduce((somma, u) => somma + u[y], 0);

test('30 sprite grandi e 2 piccoli usano tutti i 182 accessi, senza perdite', () => {
  const { ram, ppu } = prepara();
  for (let i = 0; i < 30; i++) grande(ram, i, i * 20, 100);
  piccolo(ram, 30, 620, 100);
  piccolo(ram, 31, 630, 100);
  quadro(ppu);
  assert.equal(totale(ppu, 99), 182);
  assert.equal(ppu.spriteLinea[100], 32);
  assert.equal(ppu.saltatiLinea[100], 0);
  assert.equal(ppu.leggi(REG.STATO) & STATO.TROPPI_SPRITE, 0);
});

test('il trentunesimo sprite grande viene saltato e alza il flag', () => {
  const { ram, ppu } = prepara();
  for (let i = 0; i < 30; i++) grande(ram, i, 0, 100);
  grande(ram, 30, 300, 100);
  piccolo(ram, 31, 400, 100);
  quadro(ppu);
  assert.equal(voce(ppu, 310, 110), 0);
  assert.equal(voce(ppu, 404, 104), 64 + 2);
  assert.equal(ppu.saltatiLinea[110], 1);
  assert.ok(ppu.leggi(REG.STATO) & STATO.TROPPI_SPRITE);
  assert.equal(ppu.leggi(REG.STATO) & STATO.TROPPI_SPRITE, 0, 'la lettura azzera il flag');
});

test('al massimo 32 sprite per linea, anche se piccoli', () => {
  const { ram, ppu } = prepara();
  for (let i = 0; i < 33; i++) piccolo(ram, i, i * 10, 50);
  quadro(ppu);
  assert.equal(ppu.spriteLinea[50], 32);
  assert.equal(voce(ppu, 31 * 10, 50), 64 + 2);
  assert.equal(voce(ppu, 32 * 10, 50), 0);
});

test('nessuna linea supera i 182 accessi, qualunque sia la tabella', () => {
  for (const standard of ['NTSC', 'PAL'] as const) {
    const { ram, ppu } = prepara({ standard });
    for (let i = 0; i < 768; i++) ram[BANCO + TABELLA + i] = (i * 73 + 41) & 0xff;
    quadro(ppu);
    assert.equal(ppu.linee, standard === 'PAL' ? 312 : 262);
    for (let y = 0; y < ppu.linee; y++) assert.ok(totale(ppu, y) <= 182, `linea ${y}`);
  }
});

test('tra due sprite vince il numero più basso, e la collisione si vede', () => {
  const { ram, ppu } = prepara();
  grande(ram, 0, 100, 40, { palette: 3 });
  grande(ram, 1, 116, 40, { palette: 5 });
  quadro(ppu);
  assert.equal(voce(ppu, 120, 50), 64 + 3 * 8 + 1);
  assert.equal(voce(ppu, 140, 50), 64 + 5 * 8 + 1);
  assert.ok(ppu.leggi(REG.STATO) & STATO.COLLISIONE);
});

test('i pixel trasparenti non fanno collisione', () => {
  const { ram, ppu } = prepara();
  scriviImmagine(ram, BANCO + GRANDE, 32, (x) => (x < 16 ? 1 : 0));
  grande(ram, 0, 100, 40);
  grande(ram, 1, 116, 40);
  quadro(ppu);
  assert.equal(ppu.leggi(REG.STATO) & STATO.COLLISIONE, 0);
});

test('il testo con priorità copre gli sprite, il suo colore 0 no', () => {
  const { ram, ppu } = prepara();
  scriviImmagine(ram, BANCO + CARATTERI + 32, 8, (x) => (x < 4 ? 3 : 0));
  scriviCella(ram, BANCO + MAPPA, 0, 0, 1, 2 | CELLA.PRIORITA);
  scriviCella(ram, BANCO + MAPPA, 1, 0, 1, 2);
  grande(ram, 0, 0, 0);
  quadro(ppu);
  assert.equal(voce(ppu, 0, 0), 2 * 8 + 3);
  assert.equal(voce(ppu, 4, 0), 64 + 1);
  assert.equal(voce(ppu, 8, 0), 64 + 1);
});

test('i flip di celle e sprite', () => {
  const { ram, ppu } = prepara();
  const angolo = (x: number, y: number) => (x === 0 && y === 0 ? 7 : 0);
  scriviImmagine(ram, BANCO + CARATTERI + 32, 8, angolo);
  scriviImmagine(ram, BANCO + GRANDE, 32, angolo);
  scriviCella(ram, BANCO + MAPPA, 10, 1, 1);
  scriviCella(ram, BANCO + MAPPA, 20, 1, 1, CELLA.FLIP_X | CELLA.FLIP_Y);
  grande(ram, 0, 300, 100);
  grande(ram, 1, 400, 100, { flipX: true, flipY: true });
  quadro(ppu);
  assert.equal(voce(ppu, 80, 8), 7);
  assert.equal(voce(ppu, 167, 15), 7);
  assert.equal(voce(ppu, 300, 100), 64 + 7);
  assert.equal(voce(ppu, 431, 131), 64 + 7);
});

test('gli sprite entrano dal bordo alto e da quello sinistro', () => {
  const { ram, ppu } = prepara();
  grande(ram, 0, 1024 - 16, 256 - 16);
  quadro(ppu);
  assert.equal(voce(ppu, 15, 15), 64 + 1);
  assert.equal(voce(ppu, 16, 15), 0);
  assert.equal(voce(ppu, 15, 16), 0);
});

test('con Y tra 200 e 223 uno sprite non si vede e non costa accessi', () => {
  for (const y of [200, 223]) {
    const { ram, ppu } = prepara();
    grande(ram, 0, 100, y);
    quadro(ppu);
    assert.ok(ppu.spriteLinea.every((n) => n === 0));
  }
});

test('un nuovo banco vale dal VBlank successivo', () => {
  const { ram, ppu } = prepara();
  ram.fill(1, 2 * BANCO + MAPPA, 2 * BANCO + 1);
  scriviImmagine(ram, 2 * BANCO + CARATTERI + 32, 8, () => 5);
  quadro(ppu);
  ppu.scrivi(REG.BANCO, 2);
  ppu.eseguiQuadro();
  assert.equal(voce(ppu, 0, 0), 0);
  ppu.eseguiQuadro();
  assert.equal(voce(ppu, 0, 0), 5);
});

test('la palette si scrive un byte per volta e si può cambiare a ogni linea', () => {
  const { ppu } = prepara();
  assert.equal(inRgba(0x7fff), BIANCO);
  assert.equal(inRgba(0x001f), 0xff0000ff, 'rosso nei 5 bit bassi');
  ppu.eseguiQuadro((y) => { if (y < 200) scriviColori(ppu, 0, [y]); });
  assert.equal(ppu.pixel[10 * 640], inRgba(10));
  assert.equal(ppu.pixel[199 * 640], inRgba(199));
});

test('interrupt di linea e di VBlank, con la linea a 9 bit', () => {
  const { ppu } = prepara();
  ppu.scrivi(REG.LINEA, 260 & 0xff);
  ppu.scrivi(REG.CONTROLLO, CONTROLLO.VIDEO | CONTROLLO.INT_LINEA | CONTROLLO.LINEA_BIT8);
  while (!ppu.irq) ppu.eseguiLinea();
  assert.equal(ppu.linea, 260);
  assert.ok(ppu.leggi(REG.STATO) & STATO.LINEA_BIT8);
  assert.equal(ppu.irq, false);
  ppu.scrivi(REG.CONTROLLO, CONTROLLO.VIDEO | CONTROLLO.INT_VBLANK);
  while (!ppu.irq) ppu.eseguiLinea();
  assert.equal(ppu.linea, 200);
  assert.ok(ppu.leggi(REG.STATO) & STATO.VBLANK);
});

test('con il video spento lo schermo è nero e resta solo il refresh', () => {
  const { ppu } = prepara();
  ppu.scrivi(REG.CONTROLLO, 0);
  quadro(ppu);
  assert.ok(ppu.pixel.every((p) => p === 0xff000000));
  assert.equal(totale(ppu, 100), 5);
});

test('la palette si rilegge un byte per volta e l\'indirizzo avanza solo scrivendo', () => {
  const { ppu } = prepara();
  ppu.scrivi(REG.PALETTE, 0xfe);
  ppu.scrivi(REG.PALETTE_DATI, 0x34);
  ppu.scrivi(REG.PALETTE_DATI, 0xd2); // il bit 15 non esiste
  assert.equal(ppu.leggi(REG.PALETTE), 0, 'dopo 255 torna a 0');
  ppu.scrivi(REG.PALETTE, 0xfe);
  assert.deepEqual([ppu.leggi(REG.PALETTE_DATI), ppu.leggi(REG.PALETTE_DATI)], [0x34, 0x34]);
  ppu.scrivi(REG.PALETTE, 0xff);
  assert.equal(ppu.leggi(REG.PALETTE_DATI), 0x52);
  assert.equal(ppu.palette[127], 0x5234);
});

test('uno sprite esce dal bordo destro una colonna per volta', () => {
  const { ram, ppu } = prepara();
  grande(ram, 0, 639, 20);
  grande(ram, 1, 640, 60);          // tutto fuori: non conta
  grande(ram, 2, 1024 - 32, 100);   // l'ultima posizione prima di rientrare da sinistra
  grande(ram, 3, 1024 - 31, 140);
  quadro(ppu);
  assert.deepEqual([voce(ppu, 638, 20), voce(ppu, 639, 20), voce(ppu, 0, 21)], [0, 64 + 1, 0]);
  assert.deepEqual([20, 60, 100, 140].map((y) => ppu.spriteLinea[y]), [1, 0, 0, 1]);
  assert.deepEqual([voce(ppu, 0, 140), voce(ppu, 1, 140)], [64 + 1, 0]);
});

test('in PAL il quadro ha 312 linee e si prepara nelle ultime quattro', () => {
  const { ppu } = prepara();
  assert.equal(ppu.leggi(REG.STATO) & STATO.PAL, 0);
  ppu.eseguiLinea();
  ppu.standard = 'PAL';
  assert.deepEqual([ppu.standard, ppu.linea], ['PAL', 0]);
  const tabella: number[] = [];
  const bit8: number[] = [];
  ppu.eseguiQuadro((y) => {
    const stato = ppu.leggi(REG.STATO);
    assert.equal(stato & STATO.PAL, STATO.PAL);
    assert.equal((stato & STATO.VBLANK) !== 0, y >= 200, `VBlank alla linea ${y}`);
    assert.equal(ppu.leggi(REG.LINEA), y & 0xff);
    if (stato & STATO.LINEA_BIT8) bit8.push(y);
  });
  for (let y = 0; y < 312; y++) if (ppu.uso.tabella[y]) tabella.push(y);
  assert.deepEqual(tabella, [308, 309]);
  assert.equal(ppu.uso.mappa[310], 40);
  assert.deepEqual([bit8[0], bit8.length], [256, 56]);
});

test('gli offset sono multipli di 4 e la finestra si richiude su se stessa', () => {
  const { ram, ppu } = prepara();
  scriviImmagine(ram, BANCO + CARATTERI + 32, 8, () => 6);
  // La mappa comincia 160 byte prima della fine: la seconda riga sta all'inizio della finestra.
  ppu.scrivi(REG.MAPPA, 0x60 | 3);
  ppu.scrivi(REG.MAPPA + 1, 0xff);
  ram[2 * BANCO - 160] = 1;
  scriviCella(ram, BANCO, 5, 0, 1);
  ram[2 * BANCO + 10] = 1; // il banco seguente non deve contare
  quadro(ppu);
  assert.equal(voce(ppu, 0, 0), 6);
  assert.deepEqual([voce(ppu, 40, 8), voce(ppu, 0, 8)], [6, 0]);
});

test('senza comporre l\'immagine il chip fa gli stessi accessi e alza gli stessi flag', () => {
  const esegui = (disegna: boolean) => {
    const { ram, ppu } = prepara();
    ppu.disegna = disegna;
    for (let i = 0; i < 33; i++) grande(ram, i, i * 10, 50);
    quadro(ppu);
    return { stato: ppu.leggi(REG.STATO), uso: ppu.uso, immagine: ppu.pixel.some((p) => p !== 0xff000000) };
  };
  const [con, senza] = [esegui(true), esegui(false)];
  assert.ok(con.stato & STATO.COLLISIONE && con.stato & STATO.TROPPI_SPRITE);
  assert.equal(senza.stato, con.stato);
  assert.deepEqual(senza.uso, con.uso);
  assert.deepEqual([con.immagine, senza.immagine], [true, false]);
});
