// La tastiera: matrice 8×8 del C64, codici di ogni tasto e battitura di testi.
//
// Un tasto collega una linea della porta A della CIA 1 a una della porta B. La
// sua posizione è A × 8 + B, la stessa che il Kernal usa per la tabella dei
// codici: la ROM la riceve da qui, così emulatore e Kernal non divergono.

const NO = 255;

// Per ogni tasto: nome e codici da solo, con SHIFT, con C= e con CTRL. I codici
// sono quelli del C64. Fanno eccezione le combinazioni che nel C64 ripetono un
// altro tasto o non fanno nulla: danno le accentate (C=) e i segni ASCII che
// mancano sulla tastiera (CTRL).
type Tasto = readonly [nome: string, solo: number, shift: number, commodore: number, ctrl: number];
const modificatore = (nome: string): Tasto => [nome, NO, NO, NO, NO];

const TASTI: readonly Tasto[] = [
  ['DEL', 20, 148, 148, NO], ['RETURN', 13, 141, 141, NO], ['DESTRA', 29, 157, 157, NO], ['F7', 136, 140, 140, NO],
  ['F1', 133, 137, 137, NO], ['F3', 134, 138, 138, NO], ['F5', 135, 139, 139, NO], ['GIU', 17, 145, 145, NO],

  ['3', 51, 35, 150, 28], ['W', 87, 215, 179, 23], ['A', 65, 193, 176, 1], ['4', 52, 36, 151, 159],
  ['Z', 90, 218, 173, 26], ['S', 83, 211, 174, 19], ['E', 69, 197, 177, 5], modificatore('SHIFT'),

  ['5', 53, 37, 152, 156], ['R', 82, 210, 178, 18], ['D', 68, 196, 172, 4], ['6', 54, 38, 153, 30],
  ['C', 67, 195, 188, 3], ['F', 70, 198, 187, 6], ['T', 84, 212, 163, 20], ['X', 88, 216, 189, 24],

  ['7', 55, 39, 154, 31], ['Y', 89, 217, 183, 25], ['G', 71, 199, 165, 7], ['8', 56, 40, 155, 158],
  ['B', 66, 194, 191, 2], ['H', 72, 200, 180, 8], ['U', 85, 213, 184, 21], ['V', 86, 214, 190, 22],

  ['9', 57, 41, 41, 18], ['I', 73, 201, 162, 9], ['J', 74, 202, 181, 10], ['0', 48, 48, 48, 146],
  ['M', 77, 205, 167, 13], ['K', 75, 203, 161, 11], ['O', 79, 207, 185, 15], ['N', 78, 206, 170, 14],

  ['+', 43, 219, 166, NO], ['P', 80, 208, 175, 16], ['L', 76, 204, 182, 12], ['-', 45, 221, 220, 126],
  ['.', 46, 62, 232, 125], [':', 58, 91, 236, 27], ['@', 64, 186, 164, NO], [',', 44, 60, 224, 123],

  ['£', 92, 169, 168, 28], ['*', 42, 192, 223, 96], [';', 59, 93, 242, 29], ['HOME', 19, 147, 147, NO],
  modificatore('SHIFT DESTRO'), ['=', 61, 61, 249, 31], ['↑', 94, 222, 222, 30], ['/', 47, 63, 233, 124],

  ['1', 49, 33, 129, 144], ['←', 95, 95, 95, 6], modificatore('CTRL'), ['2', 50, 34, 149, 5],
  ['SPAZIO', 32, 160, 160, NO], modificatore('C='), ['Q', 81, 209, 171, 17], ['STOP', 3, 131, 3, NO],
];

const posizioni = new Map(TASTI.map(([nome], i) => [nome, i]));

export function posizione(nome: string): number {
  const p = posizioni.get(nome);
  if (p === undefined) throw new Error(`Tasto sconosciuto: ${nome}`);
  return p;
}

const SHIFT = posizione('SHIFT');
const MODIFICATORI = [null, SHIFT, posizione('C='), posizione('CTRL')];
const SOLO_MODIFICATORI = new Set([SHIFT, posizione('SHIFT DESTRO'), posizione('C='), posizione('CTRL')]);

// Il tasto di una battuta, senza i modificatori che lo precedono.
const principale = ({ tasti }: { tasti: readonly number[] }): number => tasti[tasti.length - 1];

// Tabella dei codici per la ROM: 4 blocchi da 64 byte.
export const CODICI_TASTI = Uint8Array.from([1, 2, 3, 4].flatMap((k) => TASTI.map((t) => t[k] as number)));

// Codice usato dal Kernal per un carattere del computer di chi scrive. Le
// lettere sono scambiate, come nel C64: il tasto da solo dà la maiuscola.
export function codiceKernal(lettera: string): number {
  if (lettera === '\n') return 13;
  if (lettera === 'π') return 222;
  if (lettera === '£') return 92; // il tasto del C64; il font mostra una barra rovesciata
  const c = lettera.charCodeAt(0);
  if (c >= 97 && c <= 122) return c - 32;
  if (c >= 65 && c <= 90) return c + 128;
  return c;
}

// Prepara un listato da battere. I programmi scritti su un altro computer hanno le parole
// maiuscole o minuscole, ma il BASIC vuole il tasto senza SHIFT. Tra virgolette ogni
// lettera deve invece comparire com'è scritta.
export function daListato(testo: string): string {
  return testo.split('\n').map((riga) => riga.split('"').map((parte, i) => {
    if (i % 2 === 0) return parte.toLowerCase();
    return [...parte].map((l) => (l === l.toLowerCase() ? l.toUpperCase() : l.toLowerCase())).join('');
  }).join('"')).join('\n');
}

// Lettere e segni non ASCII che il C24 ha. Gli altri cadrebbero sui codici dei semigrafici.
const NON_ASCII = 'àèéìòùπ£';

// Tasti da premere insieme per ottenere un carattere, o null se non c'è.
export function combinazione(lettera: string): number[] | null {
  if (lettera >= '\u00a0' && !NON_ASCII.includes(lettera)) return null;
  const i = CODICI_TASTI.indexOf(codiceKernal(lettera));
  if (i < 0) return null;
  const modificatore = MODIFICATORI[i >> 6];
  return modificatore === null ? [i & 63] : [modificatore, i & 63];
}

// Il Kernal legge la tastiera 60 volte al secondo. Una pressione deve durare
// abbastanza da essere vista anche a 50 quadri al secondo, e così la pausa prima
// di premere di nuovo lo stesso tasto.
const QUADRI = 2;
// Il BASIC guarda RUN/STOP tra un'istruzione e l'altra, e alcune durano di più.
const QUADRI_STOP = 10;
const STOP = posizione('STOP');

interface Battuta { nome: string | null; tasti: readonly number[]; quadri: number; lasciata: boolean }

export class Tastiera {
  // Un byte per linea della porta A; il bit vale 1 se il tasto è premuto.
  readonly matrice = new Uint8Array(8);

  // Le battute cominciano una per volta, nell'ordine in cui arrivano: così due
  // tasti premuti nello stesso istante non si scambiano i modificatori.
  private coda: Battuta[] = [];
  private attive: Battuta[] = [];
  private readonly lasciati = new Map<number, number>();
  private quadri = 0;
  private attesa = 0;

  // Tasti tenuti premuti, riconosciuti dal nome che dà loro chi chiama.
  premi(nome: string, tasti: readonly number[]): void {
    if ([...this.coda, ...this.attive].some((b) => b.nome === nome && !b.lasciata)) return;
    this.coda.push({ nome, tasti, quadri: 0, lasciata: false });
  }

  lascia(nome: string): void {
    for (const b of [...this.coda, ...this.attive]) if (b.nome === nome) b.lasciata = true;
  }

  lasciaTutti(): void {
    for (const b of [...this.coda, ...this.attive]) b.lasciata = true;
  }

  // Preme e lascia una combinazione di tasti.
  battiTasti(...tasti: number[]): void {
    this.coda.push({ nome: null, tasti, quadri: 0, lasciata: true });
  }

  // Batte un testo un tasto per volta; i caratteri che mancano si saltano.
  batti(testo: string): void {
    for (const lettera of testo.replaceAll('\r\n', '\n')) {
      const tasti = combinazione(lettera);
      if (tasti) this.battiTasti(...tasti);
    }
  }

  // Battute che aspettano il loro turno.
  get arretrate(): number { return this.coda.length; }

  // Vero finché resta qualcosa da battere.
  get occupata(): boolean { return this.coda.length > 0 || this.attive.some((b) => b.lasciata); }

  // Da chiamare a ogni quadro.
  quadro(): void {
    this.quadri++;
    this.attive = this.attive.filter((b) => {
      if (++b.quadri < (principale(b) === STOP ? QUADRI_STOP : QUADRI) || !b.lasciata) return true;
      this.lasciati.set(principale(b), this.quadri);
      return false;
    });
    if (this.attesa > 0) this.attesa--;
    const [prossima] = this.coda;
    if (prossima && this.attesa === 0 && this.libero(principale(prossima))) {
      this.coda.shift();
      this.attive.push(prossima);
      this.attesa = QUADRI;
    }
    this.aggiorna();
  }

  // Un tasto si può premere se è su da abbastanza tempo.
  private libero(tasto: number): boolean {
    return !this.attive.some((b) => principale(b) === tasto)
      && this.quadri - (this.lasciati.get(tasto) ?? -QUADRI) >= QUADRI;
  }

  // Valgono solo i modificatori dell'ultima battuta: chi scrive in fretta preme
  // il tasto seguente prima di lasciare quello con SHIFT.
  private aggiorna(): void {
    this.matrice.fill(0);
    this.attive.forEach((b, i) => {
      const ultima = i === this.attive.length - 1;
      for (const t of b.tasti) {
        if (ultima || !SOLO_MODIFICATORI.has(t)) this.matrice[t >> 3] |= 1 << (t & 7);
      }
    });
  }

  // Livelli delle porte: una linea bassa abbassa quelle collegate dai tasti.
  readonly piedini = (a: number, b: number): readonly [number, number] => {
    let nuovoA = a;
    let nuovoB = b;
    for (let r = 0; r < 8; r++) {
      if (!(a & (1 << r))) nuovoB &= ~this.matrice[r];
      if (~b & this.matrice[r]) nuovoA &= ~(1 << r);
    }
    return [nuovoA, nuovoB];
  };
}
