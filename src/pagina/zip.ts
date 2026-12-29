// File ZIP: scrittura senza compressione e lettura. Serve perché alcuni siti e telefoni
// non accettano file .tap e .prg.

export interface Voce { nome: string; dati: Uint8Array<ArrayBuffer> }

const LOCALE = 0x04034b50;
const CENTRALE = 0x02014b50;
const FINE = 0x06054b50;

const TABELLA = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (dati: Uint8Array): number => ~dati.reduce((c, b) => TABELLA[(c ^ b) & 0xff] ^ (c >>> 8), ~0) >>> 0;

// Una sequenza di campi da 2 o 4 byte.
function campi(...valori: [byte: 2 | 4, valore: number][]): Uint8Array<ArrayBuffer> {
  const v = new DataView(new ArrayBuffer(valori.reduce((n, [b]) => n + b, 0)));
  let i = 0;
  for (const [byte, valore] of valori) {
    if (byte === 2) v.setUint16(i, valore, true);
    else v.setUint32(i, valore, true);
    i += byte;
  }
  return new Uint8Array(v.buffer);
}

export function creaZip(voci: readonly Voce[]): Blob {
  const parti: Uint8Array<ArrayBuffer>[] = [];
  const indice: Uint8Array<ArrayBuffer>[] = [];
  let posizione = 0;
  let lunghezzaIndice = 0;
  for (const { nome, dati } of voci) {
    const n = new TextEncoder().encode(nome);
    // Versione 2.0, nomi in UTF-8, nessuna compressione, 1 gennaio 1988.
    const comuni: [2 | 4, number][] = [
      [2, 20], [2, 0x0800], [2, 0], [2, 0], [2, (8 << 9) | (1 << 5) | 1],
      [4, crc32(dati)], [4, dati.length], [4, dati.length], [2, n.length], [2, 0],
    ];
    const testa = campi([4, LOCALE], ...comuni);
    const voce = campi([4, CENTRALE], [2, 20], ...comuni, [2, 0], [2, 0], [2, 0], [4, 0], [4, posizione]);
    parti.push(testa, n, dati);
    indice.push(voce, n);
    posizione += testa.length + n.length + dati.length;
    lunghezzaIndice += voce.length + n.length;
  }
  const fine = campi([4, FINE], [2, 0], [2, 0], [2, voci.length], [2, voci.length], [4, lunghezzaIndice], [4, posizione], [2, 0]);
  return new Blob([...parti, ...indice, fine], { type: 'application/zip' });
}

export async function leggiZip(file: Uint8Array<ArrayBuffer>): Promise<Voce[]> {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let f = file.length - 22;
  while (f >= 0 && v.getUint32(f, true) !== FINE) f--;
  if (f < 0) throw new Error('Il file ZIP non è valido');
  const voci: Voce[] = [];
  let i = v.getUint32(f + 16, true);
  for (let quante = v.getUint16(f + 10, true); quante > 0; quante--) {
    const metodo = v.getUint16(i + 10, true);
    const compressi = v.getUint32(i + 20, true);
    const [nome, extra, nota] = [28, 30, 32].map((d) => v.getUint16(i + d, true));
    const locale = v.getUint32(i + 42, true);
    const inizio = locale + 30 + v.getUint16(locale + 26, true) + v.getUint16(locale + 28, true);
    const dati = file.slice(inizio, inizio + compressi);
    if (metodo !== 0 && metodo !== 8) throw new Error('Compressione del file ZIP non supportata');
    voci.push({
      nome: new TextDecoder().decode(file.subarray(i + 46, i + 46 + nome)),
      dati: metodo === 0 ? dati : await espandi(dati),
    });
    i += 46 + nome + extra + nota;
  }
  return voci;
}

async function espandi(dati: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const flusso = new Blob([dati]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(flusso).arrayBuffer());
}
