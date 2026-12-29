// Costruisce la pagina in dist/: compila TypeScript per il browser e copia HTML,
// stile e licenze. La cartella si può pubblicare così com'è.
//   npm run build

import { execFileSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const radice = fileURLToPath(new URL('..', import.meta.url));

rmSync(`${radice}dist`, { recursive: true, force: true });
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.pagina.json'], { cwd: radice, stdio: 'inherit' });
for (const [da, a] of [
  ['src/pagina/index.html', 'dist/index.html'],
  ['src/pagina/stile.css', 'dist/stile.css'],
  ['LICENSE', 'dist/LICENSE.txt'],
  ['src/cpu/LICENZA-nes-emu.txt', 'dist/js/cpu/LICENZA-nes-emu.txt'],
  ['src/chip/LICENZA-ChronoCoders-C64.txt', 'dist/js/chip/LICENZA-ChronoCoders-C64.txt'],
  ['src/chip/LICENZA-jsSID.txt', 'dist/js/chip/LICENZA-jsSID.txt'],
  ['src/macchina/LICENZA-c64util.txt', 'dist/js/macchina/LICENZA-c64util.txt'],
  ['rom/LICENZA-Microsoft-BASIC.txt', 'dist/js/rom/LICENZA-Microsoft-BASIC.txt'],
]) cpSync(radice + da, radice + a);
console.log('Pagina pronta in dist/');
