// ZIP files: writing without compression, and reading. Needed because some sites and phones
// do not accept .tap and .prg files.

export interface Entry { name: string; data: Uint8Array<ArrayBuffer> }

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (data: Uint8Array): number => ~data.reduce((c, b) => TABLE[(c ^ b) & 0xff] ^ (c >>> 8), ~0) >>> 0;

// A sequence of fields of 2 or 4 bytes.
function fields(...values: [byte: 2 | 4, value: number][]): Uint8Array<ArrayBuffer> {
  const v = new DataView(new ArrayBuffer(values.reduce((n, [b]) => n + b, 0)));
  let i = 0;
  for (const [size, value] of values) {
    if (size === 2) v.setUint16(i, value, true);
    else v.setUint32(i, value, true);
    i += size;
  }
  return new Uint8Array(v.buffer);
}

export function createZip(entries: readonly Entry[]): Blob {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const index: Uint8Array<ArrayBuffer>[] = [];
  let position = 0;
  let indexLength = 0;
  for (const { name, data } of entries) {
    const n = new TextEncoder().encode(name);
    // Version 2.0, names in UTF-8, no compression, January 1, 1988.
    const sharedFields: [2 | 4, number][] = [
      [2, 20], [2, 0x0800], [2, 0], [2, 0], [2, (8 << 9) | (1 << 5) | 1],
      [4, crc32(data)], [4, data.length], [4, data.length], [2, n.length], [2, 0],
    ];
    const head = fields([4, LOCAL], ...sharedFields);
    const entry = fields([4, CENTRAL], [2, 20], ...sharedFields, [2, 0], [2, 0], [2, 0], [4, 0], [4, position]);
    parts.push(head, n, data);
    index.push(entry, n);
    position += head.length + n.length + data.length;
    indexLength += entry.length + n.length;
  }
  const end = fields([4, END], [2, 0], [2, 0], [2, entries.length], [2, entries.length], [4, indexLength], [4, position], [2, 0]);
  return new Blob([...parts, ...index, end], { type: 'application/zip' });
}

export async function readZip(file: Uint8Array<ArrayBuffer>): Promise<Entry[]> {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let f = file.length - 22;
  while (f >= 0 && v.getUint32(f, true) !== END) f--;
  if (f < 0) throw new Error('The ZIP file is not valid');
  const entries: Entry[] = [];
  let i = v.getUint32(f + 16, true);
  for (let count = v.getUint16(f + 10, true); count > 0; count--) {
    const method = v.getUint16(i + 10, true);
    const compressed = v.getUint32(i + 20, true);
    const [name, extra, comment] = [28, 30, 32].map((d) => v.getUint16(i + d, true));
    const local = v.getUint32(i + 42, true);
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = file.slice(start, start + compressed);
    if (method !== 0 && method !== 8) throw new Error('ZIP file compression not supported');
    entries.push({
      name: new TextDecoder().decode(file.subarray(i + 46, i + 46 + name)),
      data: method === 0 ? data : await inflate(data),
    });
    i += 46 + name + extra + comment;
  }
  return entries;
}

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
