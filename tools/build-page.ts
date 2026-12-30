// Builds the page in dist/: compiles TypeScript for the browser and copies HTML, style and
// licenses. The folder can be published as it is.
//   npm run build

import { execFileSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

rmSync(`${root}dist`, { recursive: true, force: true });
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.page.json'], { cwd: root, stdio: 'inherit' });
for (const [from, a] of [
  ['src/page/index.html', 'dist/index.html'],
  ['src/page/style.css', 'dist/style.css'],
  ['LICENSE', 'dist/LICENSE.txt'],
  ['src/cpu/LICENSE-nes-emu.txt', 'dist/js/cpu/LICENSE-nes-emu.txt'],
  ['src/chip/LICENSE-ChronoCoders-C64.txt', 'dist/js/chip/LICENSE-ChronoCoders-C64.txt'],
  ['src/chip/LICENSE-jsSID.txt', 'dist/js/chip/LICENSE-jsSID.txt'],
  ['src/machine/LICENSE-c64util.txt', 'dist/js/machine/LICENSE-c64util.txt'],
  ['rom/LICENSE-Microsoft-BASIC.txt', 'dist/js/rom/LICENSE-Microsoft-BASIC.txt'],
]) cpSync(root + from, root + a);
console.log('Page ready in dist/');
