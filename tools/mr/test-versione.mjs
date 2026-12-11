// 0.6-z43: la versione di mr è una sola. MR_VERSION (mr.mjs), package.json e package-lock.json
// di tools/mr devono dire la stessa cosa: la Plancia di Code Code legge package.json, e fino
// alla z42 era rimasto fermo a 0.6.0-z23. mr-validate e mr-scanner hanno la loro versione del
// tooling (0.5.1) e restano fuori da questo controllo.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MR_VERSION } from './mr.mjs';

const qui = dirname(fileURLToPath(import.meta.url));
let ok = 0, ko = 0;
function test(nome, fn) {
  try { fn(); ok++; console.log(`  ✅ ${nome}`); } catch (e) { ko++; console.log(`  ❌ ${nome}: ${e.message}`); }
}
function assert(c, m) { if (!c) throw new Error(m); }

const pkg = JSON.parse(readFileSync(join(qui, 'package.json'), 'utf8'));
const lock = JSON.parse(readFileSync(join(qui, 'package-lock.json'), 'utf8'));

test('package.json = MR_VERSION', () => assert(pkg.version === MR_VERSION, `package.json ${pkg.version} ≠ MR_VERSION ${MR_VERSION}`));
test('package-lock.json = MR_VERSION', () => {
  assert(lock.version === MR_VERSION, `lock ${lock.version} ≠ ${MR_VERSION}`);
  assert(lock.packages?.['']?.version === MR_VERSION, `lock packages[""] ${lock.packages?.['']?.version} ≠ ${MR_VERSION}`);
});
test('MR_VERSION nel formato 0.6.0-zN', () => assert(/^0\.6\.0-z\d+$/.test(MR_VERSION), MR_VERSION));

console.log(`\n${ok}/${ok + ko} test passati`);
process.exit(ko ? 1 : 0);
