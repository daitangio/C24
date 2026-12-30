// Prepares the sample of CPU test cases used by npm test: 4 cases for each instruction and
// mode, taken from the complete collection.
//   node tools/cpu-sample.ts /path/65816/v1

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const folder = process.argv[2];
if (!folder) throw new Error('Give the folder of the test cases');
const sample: Record<string, unknown[]> = {};
for (const file of readdirSync(folder).sort()) {
  const cases = JSON.parse(readFileSync(join(folder, file), 'utf8'));
  sample[file.replace('.json', '')] = cases.slice(0, 4);
}
writeFileSync(new URL('../test/data/65816.json.gz', import.meta.url), gzipSync(JSON.stringify(sample), { level: 9 }));
