// Server minimo per provare la pagina sul proprio computer: npm start

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const radice = normalize(fileURLToPath(new URL('..', import.meta.url)));
const tipi = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const porta = Number(process.env.PORT ?? 8024);

createServer(async (richiesta, risposta) => {
  const { pathname } = new URL(richiesta.url, 'http://localhost');
  const file = normalize(join(radice, decodeURIComponent(pathname === '/' ? '/index.html' : pathname)));
  try {
    if (!file.startsWith(radice.endsWith(sep) ? radice : radice + sep)) throw new Error('fuori');
    const dati = await readFile(file);
    risposta.writeHead(200, { 'content-type': `${tipi[extname(file)] ?? 'text/plain'}; charset=utf-8` });
    risposta.end(dati);
  } catch {
    risposta.writeHead(404).end('Non trovato');
  }
}).listen(porta, '127.0.0.1', () => console.log(`C24: http://localhost:${porta}`));
