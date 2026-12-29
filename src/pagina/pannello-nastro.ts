// Il pannello del registratore: tasti, contatore, contenuto del nastro e file.
//
// Il nastro è del pannello, non del computer: resta quando si riaccende e, se il browser lo
// permette, anche da una visita all'altra.

import { ESEMPI } from '../demo/esempi.ts';
import type { C24 } from '../macchina/c24.ts';
import {
  CLOCK_TAP, daPrg, fileDi, impulsiDi, inPrg, leggiTap, scriviTap, type FileNastro, type Impulsi,
} from '../macchina/nastro.ts';
import type { TastoNastro } from '../macchina/registratore.ts';
import { creaZip, leggiZip, type Voce } from './zip.ts';

const CHIAVE = 'c24-nastro';
const PAUSA = 2 * CLOCK_TAP; // tra un programma e l'altro

const TASTI: [tasto: TastoNastro | null, nome: string, etichetta: string][] = [
  ['REC', '● Rec', 'Registra, insieme a Play'],
  ['PLAY', '▶ Play', 'Play'],
  ['INDIETRO', '◀◀', 'Riavvolgi'],
  ['AVANTI', '▶▶', 'Avanti veloce'],
  [null, '■ Stop', 'Ferma il nastro'],
];

// Il salvataggio di un file, quando la pagina è dentro Claude: lì i normali collegamenti
// per scaricare non funzionano.
interface Scaricamenti { save(richiesta: { filename: string; data: Blob }): Promise<unknown> }
interface Claude { use(nome: 'downloads'): Promise<Scaricamenti | null> }

export interface Pannello {
  // Passa a un altro computer, o a nessuno.
  collega(computer: C24 | null): void;
  // Da chiamare alcune volte al secondo.
  aggiorna(): void;
}

const tempo = (secondi: number): string => `${Math.floor(secondi / 60)}:${String(Math.floor(secondi % 60)).padStart(2, '0')}`;
const testoDi = (nome: Uint8Array): string => String.fromCharCode(...nome)
  .replace(/[\xc1-\xda]/g, (l) => String.fromCharCode(l.charCodeAt(0) - 96)).replace(/[^\x20-\x7e]/g, '·').trim() || 'senza nome';
// Nome di un file del computer, com'è scritto in una testata.
const nomeDi = (file: string): Uint8Array => Uint8Array.from(
  [...file.replace(/\.[^.]*$/, '').normalize('NFD').toUpperCase()].map((l) => l.charCodeAt(0)).filter((c) => c >= 32 && c < 96).slice(0, 16),
);

const unisci = (file: FileNastro[]): Impulsi => file.flatMap((f, i) => (i ? [PAUSA, ...impulsiDi(f)] : impulsiDi(f)));
const daBase64 = (testo: string): Uint8Array => Uint8Array.from(atob(testo), (l) => l.charCodeAt(0));
const nastroDiEsempi = (): Impulsi => unisci(Object.entries(ESEMPI).map(([nome, { prg }]) => daPrg(daBase64(prg), nomeDi(nome))));

function ricorda(impulsi: Impulsi): boolean {
  try {
    const byte = scriviTap(impulsi);
    let testo = '';
    for (let i = 0; i < byte.length; i += 8192) testo += String.fromCharCode(...byte.subarray(i, i + 8192));
    localStorage.setItem(CHIAVE, testo);
    return true;
  } catch {
    return false;
  }
}
function ricordato(): Impulsi | null {
  try {
    const testo = localStorage.getItem(CHIAVE);
    return testo ? leggiTap(Uint8Array.from(testo, (l) => l.charCodeAt(0))) : null;
  } catch {
    return null;
  }
}

// "batti" scrive un listato sulla tastiera del C24.
export function creaPannello(radice: HTMLElement, batti: (listato: string) => void): Pannello {
  const id = <T extends HTMLElement = HTMLElement>(nome: string): T => {
    const elemento = radice.querySelector<T>(`#${nome}`);
    if (!elemento) throw new Error(`Manca l'elemento "${nome}"`);
    return elemento;
  };
  let computer: C24 | null = null;
  let nastro = ricordato() ?? nastroDiEsempi();
  let precedente: Impulsi | null = null;
  let avviso = '';
  let girava = false;

  const pulsanti = TASTI.map(([tasto, nome, etichetta]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = nome;
    b.ariaLabel = etichetta;
    if (tasto) b.setAttribute('aria-pressed', 'false');
    // La tastiera del telefono resta aperta.
    b.onpointerdown = b.onmousedown = (e) => e.preventDefault();
    b.onclick = () => {
      if (!computer) return;
      avviso = '';
      if (tasto && computer.registratore.tasto !== tasto) computer.registratore.premi(tasto);
      else ferma();
      aggiorna();
    };
    return b;
  });
  id('tasti-nastro').append(...pulsanti);

  function ferma(): void {
    computer?.registratore.ferma();
    conserva();
  }

  // Prende dal registratore quello che ha inciso.
  function conserva(): void {
    if (!computer) return;
    const adesso = computer.registratore.estrai();
    if (adesso === nastro) return;
    nastro = adesso;
    if (!ricorda(nastro)) avviso = 'Questo browser non può ricordare il nastro. Scaricalo prima di chiudere la pagina.';
    mostraContenuto();
  }

  function metti(nuovo: Impulsi): void {
    conserva();
    precedente = nastro;
    nastro = nuovo;
    computer?.registratore.inserisci(nastro);
    ricorda(nastro);
    mostraContenuto();
    aggiorna();
  }

  function mostraContenuto(): void {
    id('rimetti').hidden = precedente === null;
    const file = fileDi(nastro);
    let impulso = 0;
    let inizio = 0;
    id('contenuto').replaceChildren(...file.map(({ nome, da, tipo }) => {
      for (; impulso < da; impulso++) inizio += nastro[impulso] / CLOCK_TAP;
      const b = document.createElement('button');
      const secondi = Math.max(0, inizio - 1);
      b.type = 'button';
      b.textContent = `${tempo(inizio)} ${testoDi(nome)}${tipo === 4 ? ' (dati)' : ''}`;
      b.ariaLabel = `Porta il nastro a ${testoDi(nome)}`;
      b.onclick = () => {
        ferma();
        computer?.registratore.vaiA(secondi);
        aggiorna();
      };
      return b;
    }));
    id('contenuto-titolo').textContent = file.length ? 'Sul nastro, tocca un nome per andarci:' : 'Il nastro è vuoto.';
  }

  function stato(): string {
    if (!computer) return '';
    const { registratore: r } = computer;
    if (r.scritturaPersa) return 'Il C24 sta scrivendo ma Rec non è premuto. Ferma con RUN/STOP, premi Rec e ripeti SAVE.';
    if (avviso) return avviso;
    if (!r.tasto) return 'Fermo. Scrivi LOAD o SAVE, poi premi Play o Rec quando il C24 lo chiede.';
    if (!r.gira) return 'Motore spento: il C24 lo accende con LOAD e SAVE.';
    return { PLAY: 'In lettura.', REC: 'In registrazione.', INDIETRO: 'Si riavvolge.', AVANTI: 'Avanza.' }[r.tasto];
  }

  function aggiorna(): void {
    if (!computer) return;
    const { registratore: r } = computer;
    if (girava && !r.gira && r.inciso) conserva();
    girava = r.gira;
    TASTI.forEach(([tasto], i) => {
      if (tasto) pulsanti[i].setAttribute('aria-pressed', String(r.tasto === tasto || (tasto === 'PLAY' && r.tasto === 'REC')));
    });
    id('contatore').textContent = tempo(r.secondi);
    const testo = stato();
    if (id('stato-nastro').textContent !== testo) id('stato-nastro').textContent = testo;
  }

  async function apri(file: File): Promise<void> {
    const carica = async (nome: string, dati: Uint8Array<ArrayBuffer>): Promise<void> => {
      const tipo = /\.([a-z0-9]+)$/i.exec(nome)?.[1].toLowerCase();
      if (tipo === 'tap') {
        metti(leggiTap(dati));
      } else if (tipo === 'prg') {
        metti(impulsiDi(daPrg(dati, nomeDi(nome))));
      } else if (tipo === 'bas' || tipo === 'txt') {
        batti(new TextDecoder().decode(dati));
      } else if (tipo === 'zip') {
        const voci = await leggiZip(dati);
        const tap = voci.find((v) => /\.tap$/i.test(v.nome));
        const prg = voci.filter((v) => /\.prg$/i.test(v.nome));
        if (tap) metti(leggiTap(tap.dati));
        else if (prg.length) metti(unisci(prg.map((v) => daPrg(v.dati, nomeDi(v.nome.replace(/^.*\//, ''))))));
        else throw new Error('Nel file ZIP non ci sono file TAP o PRG');
      } else {
        throw new Error('Servono file .tap, .prg, .zip o listati .bas e .txt');
      }
    };
    avviso = '';
    try {
      await carica(file.name, new Uint8Array(await file.arrayBuffer()));
    } catch (e) {
      avviso = e instanceof Error ? `${e.message}.` : 'Il file non si può leggere.';
    }
    aggiorna();
  }

  async function scarica(): Promise<void> {
    ferma();
    const usati = new Set<string>();
    const voci: Voce[] = [{ nome: 'nastro.tap', dati: scriviTap(nastro) }];
    for (const f of fileDi(nastro)) {
      if (f.tipo === 4) continue;
      const base = testoDi(f.nome).replace(/[^\w -]/g, '_');
      let nome = `${base}.prg`;
      for (let n = 2; usati.has(nome); n++) nome = `${base} ${n}.prg`;
      usati.add(nome);
      voci.push({ nome, dati: inPrg(f) });
    }
    const zip = creaZip(voci);
    const { claude } = window as Window & { claude?: Claude };
    avviso = '';
    try {
      const scaricamenti = claude ? await claude.use('downloads') : null;
      if (scaricamenti) {
        await scaricamenti.save({ filename: 'nastro-c24.zip', data: zip });
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(zip);
        a.download = 'nastro-c24.zip';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      }
    } catch {
      avviso = 'Il nastro non è stato scaricato.';
    }
    aggiorna();
  }

  const scelta = id<HTMLInputElement>('file-nastro');
  id('apri').onclick = () => scelta.click();
  scelta.onchange = () => {
    const [file] = scelta.files ?? [];
    scelta.value = '';
    if (file) void apri(file);
  };
  id('vuoto').onclick = () => metti([]);
  id('esempi').onclick = () => metti(nastroDiEsempi());
  id('rimetti').onclick = () => { if (precedente) metti(precedente); };
  id('scarica').onclick = () => { void scarica(); };
  mostraContenuto();

  return {
    collega(nuovo) {
      conserva();
      computer = nuovo;
      radice.hidden = !nuovo;
      girava = false;
      nuovo?.registratore.inserisci(nastro);
      aggiorna();
    },
    aggiorna,
  };
}
