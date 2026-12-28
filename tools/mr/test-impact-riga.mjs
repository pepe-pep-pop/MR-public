#!/usr/bin/env node
/**
 * test-impact-riga.mjs — `mr impact --riga` (0.6-z49): filtro stretto e una riga sola.
 * Invocazione: node tools/mr/test-impact-riga.mjs   (exit 0 = tutti pass)
 * Repo finti in una cartella temporanea: un repo `app` dentro un repo contenitore `ombrello`.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formeDelPath, testoRiga, motivoFuori, soloForma, formaDiCodice, MAX_CARATTERI } from './lib/riga.mjs';
import { parseDiff } from './lib/impact.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const MR = join(here, 'mr.mjs');
const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log(`  ✅ ${name}`); } catch (err) { results.push(false); console.log(`  ❌ ${name}\n     ${err.message}`); }
}
function assert(c, m) { if (!c) throw new Error(m); }

console.log('\ntest-impact-riga.mjs\n');

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mr-riga-')));
const ombrello = join(tmp, 'ombrello');
const app = join(ombrello, 'app');
const git = (root, ...args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf-8' });
const scrivi = (root, rel, testo) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), testo);
};
/** scrive i file, fa un commit e ne ritorna lo sha */
const commit = (root, files, msg = 'x') => {
  for (const [rel, testo] of Object.entries(files)) scrivi(root, rel, testo);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', msg);
  return git(root, 'rev-parse', 'HEAD').trim();
};

const CALC = (limite = 10, diff = 'a - b', somma = 'a + b') => `export function somma(a, b) {\n  return ${somma};\n}\n\nexport function differenza(a, b) {\n  return ${diff};\n}\n\nexport const LIMITE_MASSIMO = ${limite};\n`;
const MOLTI = (v) => `export const MOLTI_VALORE = ${v};\n`;

mkdirSync(app, { recursive: true });
git(ombrello, 'init', '-q', '-b', 'main');
git(app, 'init', '-q', '-b', 'main');
commit(app, {
  'src/calc.ts': CALC(),
  'src/utils.ts': 'export function calcolaTutto() {\n  return 1;\n}\n',
  'src/molti.ts': MOLTI(1),
  'src/solo.ts': 'export const NESSUNO_LO_CITA = 1;\n',
  'packages/a/src/index.ts': 'export function avviaA() {\n  return 1;\n}\n',
  'packages/b/src/index.ts': 'export function avviaB() {\n  return 1;\n}\n',
  'test/calc.test.ts': 'import { somma } from "../src/calc";\nconst CASO_PROVA = 1;\n',
  'package-lock.json': '{\n  "name": "app",\n  "lockfileVersion": 3\n}\n',
  'docs/ancora.md': '---\nid: app/ancora\ncode_refs:\n  - path: src/calc.ts\n    symbol: differenza\n---\n\n# Differenza\n\nLa differenza tra due numeri.\n',
  'docs/percorso.md': '# Calcolo\n\n## Limite\n\nIl file `src/calc.ts` fissa il tetto in `LIMITE_MASSIMO`.\n',
  'docs/link.md': '# Link\n\n## Tetto\n\nVedi [il calcolo](../src/calc.ts): il tetto è `LIMITE_MASSIMO`.\n',
  'docs/base.md': '# Utilità\n\n## Funzioni\n\nIn `utils.ts` c\'è `calcolaTutto`, e in `index.ts` c\'è `avviaA`.\n',
  'docs/archivio/vecchio.md': '# Vecchio\n\n## Limite\n\n`src/calc.ts` e `LIMITE_MASSIMO`.\n',
  'docs/superato.md': '---\nid: app/superato\nstatus: superseded\n---\n\n# Superato\n\n## Limite\n\n`src/calc.ts` e `LIMITE_MASSIMO`.\n',
  'docs/prove.md': '# Prove\n\n## Caso\n\n`test/calc.test.ts` definisce `CASO_PROVA`; il lock è `package-lock.json` (`lockfileVersion`).\n',
  'packages/a/CLAUDE.md': '# Pacchetto a\n\n## Struttura\n\n- `src/index.ts` esporta `avviaA` (e `avviaB` no).\n',
  ...Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`docs/molti-${i}.md`, `# Molti ${i}\n\n## Valore\n\n\`src/molti.ts\` espone \`MOLTI_VALORE\`.\n`])),
}, 'inizio');
writeFileSync(join(ombrello, '.gitignore'), 'app/\n');
commit(ombrello, { 'note.md': '# Note\n\n## App\n\nIl tetto sta in `app/src/calc.ts` (`LIMITE_MASSIMO`).\n', 'altro.md': '# Altro\n\n## App\n\n`src/calc.ts` senza il nome del repo, `LIMITE_MASSIMO`.\n' }, 'ombrello');

const riga = (rev, extra = [], env = {}) => {
  const r = spawnSync(process.execPath, [MR, 'impact', rev, '--riga', '--code-repo', app, ...extra], { cwd: app, encoding: 'utf-8', env: { ...process.env, MR_LOG: '0', ...env } });
  return { code: r.status, out: (r.stdout || '').replace(/\n$/, ''), err: r.stderr || '' };
};

// --- commit e casi
const shaLimite = commit(app, { 'src/calc.ts': CALC(20), 'docs/link.md': '# Link\n\n## Tetto\n\nVedi [il calcolo](../src/calc.ts): il tetto è `LIMITE_MASSIMO` (20).\n' }, 'limite');
test('file citato ma nome della sezione uguale (cambia solo il valore) → niente', () => {
  // LIMITE_MASSIMO compare una volta tolto e una aggiunto: il nome non cambia, il valore sì → niente
  const r = riga(shaLimite);
  assert(r.code === 0, `exit ${r.code}`);
  assert(r.out === '', `un valore cambiato con il nome uguale non basta: «${r.out}»`);
});
const shaNome = commit(app, { 'src/calc.ts': CALC(20).replace('LIMITE_MASSIMO', 'TETTO_MASSIMO'), 'docs/link.md': '# Link\n\n## Tetto\n\nVedi [il calcolo](../src/calc.ts): il tetto è `TETTO_MASSIMO`.\n' }, 'rinomina');
test('nome rinominato: path completo → riga, con il contenitore; mai il doc cambiato, gli storici, il path senza nome del repo', () => {
  const r = riga(shaNome);
  assert(r.code === 0, `exit ${r.code}`);
  assert(r.out.split('\n').length === 1, `una riga sola: «${r.out}»`);
  assert(r.out.startsWith('MR: questo commit tocca file citati da 2 doc vivi: docs/percorso.md, [ombrello] note.md.'), r.out);
  assert(r.out.endsWith(`Potrebbero essere da rileggere (mr impact ${shaNome} per i dettagli).`), r.out);
  for (const no of ['docs/link.md', 'vecchio.md', 'superato.md', 'altro.md']) assert(!r.out.includes(no), `${no} non deve uscire: ${r.out}`);
});
const shaAncora = commit(app, { 'src/calc.ts': CALC(20, 'b - a').replace('LIMITE_MASSIMO', 'TETTO_MASSIMO') }, 'differenza');
test('ancora con simbolo toccato → riga', () => {
  const r = riga(shaAncora);
  assert(r.out === `MR: questo commit tocca file citati da 1 doc vivo: docs/ancora.md. Potrebbe essere da rileggere (mr impact ${shaAncora} per i dettagli).`, r.out);
});
const shaSomma = commit(app, { 'src/calc.ts': CALC(20, 'b - a', 'b + a').replace('LIMITE_MASSIMO', 'TETTO_MASSIMO') }, 'somma');
test('ancora su un altro simbolo e nessun nome della sezione cambiato → niente', () => {
  const r = riga(shaSomma);
  assert(r.code === 0 && r.out === '', `«${r.out}»`);
});
const shaUtils = commit(app, { 'src/utils.ts': 'export function calcolaTuttoPiu() {\n  return 2;\n}\n' }, 'utils');
test('nome di file ambiguo da solo (utils.ts) → niente', () => {
  const r = riga(shaUtils);
  assert(r.code === 0 && r.out === '', `«${r.out}»`);
});
const shaB = commit(app, { 'packages/b/src/index.ts': 'export function avviaB() {\n  return 1;\n}\nexport { avviaA } from "../../a/src/index";\n' }, 'b');
test('due src/index.ts di pacchetti diversi: cambiare quello di b non lega il CLAUDE.md di a', () => {
  const r = riga(shaB);
  assert(r.code === 0 && r.out === '', `«${r.out}»`);
});
const shaA = commit(app, { 'packages/a/src/index.ts': 'export function avviaA() {\n  return 2;\n}\nexport function avviaAncora() {\n  return avviaA();\n}\n' }, 'a');
test('...mentre cambiare quello di a lega il CLAUDE.md di a (path relativo alla cartella del doc)', () => {
  const r = riga(shaA);
  assert(r.out.includes('packages/a/CLAUDE.md') && r.out.includes('1 doc vivo'), r.out);
});
const shaMolti = commit(app, { 'src/molti.ts': 'export const MOLTI_VALORE_NUOVO = 2;\n' }, 'molti');
test('più di 3 doc → tre nominati e «altri K»', () => {
  const r = riga(shaMolti);
  assert(r.out.startsWith('MR: questo commit tocca file citati da 5 doc vivi: docs/molti-1.md, docs/molti-2.md, docs/molti-3.md, altri 2. Potrebbero essere da rileggere'), r.out);
  assert(r.out.length <= MAX_CARATTERI, `${r.out.length} caratteri`);
});
const shaSolo = commit(app, { 'src/solo.ts': 'export const NESSUNO_LO_CITA = 2;\nexport const NUOVO_NOME = 3;\n' }, 'solo');
test('nessun doc → output vuoto ed exit 0', () => {
  const r = riga(shaSolo);
  assert(r.code === 0 && r.out === '' && r.err === '', `exit ${r.code} «${r.out}» «${r.err}»`);
});
const shaTest = commit(app, { 'test/calc.test.ts': 'import { somma } from "../src/calc";\nconst CASO_PROVA_DUE = 1;\n', 'package-lock.json': '{\n  "name": "app",\n  "lockfileVersion": 4\n}\n' }, 'test');
test('commit di soli test e lock → niente, anche se un doc li cita con un nome cambiato', () => {
  const r = riga(shaTest, ['--json']);
  const j = JSON.parse(r.out);
  assert(j.riga === '' && j.file_tolti.test === 1 && j.file_tolti.lock === 1 && j.file_tenuti === 0, r.out);
});
const shaForma = commit(app, { 'src/molti.ts': 'export const   MOLTI_VALORE_NUOVO  =  2 ;\n// MOLTI_VALORE in un commento\n' }, 'forma');
test('sola formattazione e commenti → niente', () => {
  const r = riga(shaForma, ['--json']);
  const j = JSON.parse(r.out);
  assert(j.riga === '' && j.file_tolti.forma === 1, r.out);
});
test('bersaglio sbagliato → niente, exit 0 (MR_DEBUG=1 lo dice su stderr)', () => {
  const r = riga('non-esiste');
  assert(r.code === 0 && r.out === '' && r.err === '', `exit ${r.code} «${r.out}» «${r.err}»`);
  const d = spawnSync(process.execPath, [MR, 'impact', 'non-esiste', '--riga', '--code-repo', app], { encoding: 'utf-8', env: { ...process.env, MR_LOG: '0', MR_DEBUG: '1' } });
  assert(d.status === 0 && /errore/.test(d.stderr), d.stderr);
});
test('commit che non esiste con --json → exit 2, errore d uso (contratto, 0.6-z55)', () => {
  const r = riga('non-esiste', ['--format', 'json']);
  assert(r.code === 2, `exit ${r.code}`);
});
test('guasto con --json → exit 3 e «errore» nel JSON (contratto --json con l harness, 0.6-z50)', () => {
  const r = riga(shaLimite, ['--format', 'json'], { MR_PROVA_GUASTO: 'impact --riga' });
  assert(r.code === 3, `exit ${r.code}`);
  const j = JSON.parse(r.out);
  assert(j.errore && j.riga === '' && Array.isArray(j.docs) && j.docs.length === 0, r.out);
});
test('la riga informa e non dà ordini (piano 0.7.1, 0.6-z55)', () => {
  for (const sha of [shaNome, shaAncora]) {
    const r = riga(sha);
    assert(/(?:Potrebbero|Potrebbe) essere da rileggere \(mr impact /.test(r.out), r.out);
    assert(!/Rilegg[a-z]* ora|annota|hof/i.test(r.out), `ordine nella riga: ${r.out}`);
  }
});
test('--staged: doc dal working tree, «questo commit»', () => {
  scrivi(app, 'src/molti.ts', 'export const MOLTI_VALORE = 5;\n');
  git(app, 'add', 'src/molti.ts');
  const r = riga('--staged');
  git(app, 'reset', '-q', '--hard');
  assert(r.out.includes('(mr impact --staged per i dettagli)') && r.out.includes('5 doc vivi'), r.out);
});
test('intervallo a..b → «queste modifiche»', () => {
  const r = riga(`${shaUtils}..${shaMolti}`);
  assert(r.out.startsWith('MR: queste modifiche toccano file citati da '), r.out);
});
test('--riga vale solo per impact e non con --docs', () => {
  const a = spawnSync(process.execPath, [MR, 'trova', 'x', '--riga'], { encoding: 'utf-8', env: { ...process.env, MR_LOG: '0' } });
  assert(a.status === 2 && /--riga vale solo per impact/.test(a.stderr), a.stderr);
  const b = spawnSync(process.execPath, [MR, 'impact', 'HEAD', '--riga', '--docs', app], { encoding: 'utf-8', env: { ...process.env, MR_LOG: '0' } });
  assert(b.status === 2 && /--docs/.test(b.stderr), b.stderr);
});

// --- funzioni
test('formeDelPath: relativo alla cartella del doc e alla radice, mai a una cartella più vicina con lo stesso path', () => {
  const esiste = (p) => ['packages/a/src/index.ts', 'src/index.ts'].includes(p);
  assert(JSON.stringify(formeDelPath('packages/a/src/index.ts', 'packages/a', esiste)) === '["src/index.ts","a/src/index.ts","packages/a/src/index.ts"]', 'a');
  // dalla radice: `src/index.ts` scritto in packages/a/CLAUDE.md è il file di a, non quello della radice
  assert(JSON.stringify(formeDelPath('src/index.ts', 'packages/a', esiste)) === '[]', 'radice');
  assert(JSON.stringify(formeDelPath('docs/raccogli.py', 'docs', () => false)) === '["raccogli.py","docs/raccogli.py"]', 'nome nella cartella del doc');
  assert(JSON.stringify(formeDelPath('docs/index.ts', 'docs', () => false)) === '["docs/index.ts"]', 'nome comune');
});
test('motivoFuori, soloForma e formaDiCodice', () => {
  assert(motivoFuori('a/b.test.ts') === 'test' && motivoFuori('tools/mr/test-x.mjs') === 'test' && motivoFuori('pnpm-lock.yaml') === 'lock' && motivoFuori('x/registro.tsv') === 'dati' && motivoFuori('src/a.ts') === null, 'motivi');
  const f = parseDiff('--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-const a=1;\n+const a = 1;\n').get('x.ts');
  assert(soloForma(f), 'spazi');
  const g = parseDiff('--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-// vecchio\n+// nuovo\n').get('x.ts');
  assert(soloForma(g), 'commenti');
  const h = parseDiff('--- a/x.c\n+++ b/x.c\n@@ -1 +1 @@\n-#include <a.h>\n+#include <b.h>\n').get('x.c');
  assert(!soloForma(h), 'direttiva C');
  assert(formaDiCodice('poolType') && formaDiCodice('is_active') && formaDiCodice('SYNC_TOKEN') && !formaDiCodice('admin') && !formaDiCodice('Presente'), 'forma');
});
test('testoRiga: al più 300 caratteri, nomi accorciati se servono', () => {
  assert(testoRiga([], 'HEAD') === '', 'vuoto');
  const lunghi = Array.from({ length: 6 }, (_, i) => `docs/${'x'.repeat(90)}-${i}.md`);
  const t = testoRiga(lunghi, 'HEAD');
  assert(t.length <= MAX_CARATTERI && t.includes('6 doc vivi'), `${t.length}: ${t}`);
});

rmSync(tmp, { recursive: true, force: true });
const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} pass`);
process.exit(ok === results.length ? 0 : 1);
