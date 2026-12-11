#!/usr/bin/env node
/**
 * test-registro-uso.mjs — log locale aggregato d'uso (0.6-z41, seconda eccezione alla regola --write).
 * Invocazione: node tools/mr/test-registro-uso.mjs   (exit 0 = tutti pass)
 * Tutte le prove scrivono solo in una cartella temporanea (MR_USO_DIR): mai in ~/.mr/uso.
 */
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, statSync, readdirSync, chmodSync, realpathSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pulisciCasella, leggiUso } from './lib/registro-uso.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const MR = join(here, 'mr.mjs');
const VALIDATE = join(here, '..', 'mr-validate', 'mr-validate.mjs');
const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log(`  ✅ ${name}`); } catch (err) { results.push(false); console.log(`  ❌ ${name}\n     ${err.message}`); }
}
function assert(c, m) { if (!c) throw new Error(m); }

console.log('\ntest-registro-uso.mjs\n');

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mr-uso-')));
const repo = join(tmp, 'repo-prova');
mkdirSync(repo);
execFileSync('git', ['init', '-q'], { cwd: repo });
writeFileSync(join(repo, 'a.md'), '# a\n');

const baseEnv = (uso, extra = {}) => {
  const e = { ...process.env, MR_USO_DIR: uso, ...extra };
  delete e.MR_LOG;
  delete e.MR_CASELLA;
  return { ...e, ...extra };
};
const run = (cwd, env, ...a) => { const r = spawnSync(process.execPath, [MR, ...a], { cwd, encoding: 'utf-8', env }); return { code: r.status, out: r.stdout || '', err: r.stderr || '' }; };
const mese = () => new Date().toISOString().slice(0, 7);
const oggi = () => new Date().toISOString().slice(0, 10);
const tsv = (uso) => readFileSync(join(uso, `${mese()}.tsv`), 'utf-8');

test('il conteggio cresce: stessa riga giorno/comando/casella, n incrementato', () => {
  const uso = join(tmp, 'uso1');
  const env = baseEnv(uso, { MR_CASELLA: 'mr' });
  run(repo, env, 'vivi', '.');
  run(repo, env, 'vivi', '.');
  run(repo, env, 'vivi', '.');
  run(repo, env, 'stato', '.');
  const righe = tsv(uso).trim().split('\n');
  assert(righe.includes(`${oggi()}\tvivi\tmr\t3`), righe.join('|'));
  assert(righe.includes(`${oggi()}\tstato\tmr\t1`), righe.join('|'));
  assert(righe.length === 2, `righe attese 2 (stato non deve contare il validate interno): ${righe.length}`);
});

test('permessi: file 600 e cartella 700, anche se esistevano più larghi', () => {
  const uso = join(tmp, 'uso2');
  mkdirSync(uso, { mode: 0o755 });
  chmodSync(uso, 0o755);
  writeFileSync(join(uso, `${mese()}.tsv`), `${oggi()}\tvivi\tmr\t5\n`, { mode: 0o644 });
  chmodSync(join(uso, `${mese()}.tsv`), 0o644);
  run(repo, baseEnv(uso, { MR_CASELLA: 'mr' }), 'vivi', '.');
  assert((statSync(uso).mode & 0o777) === 0o700, `cartella ${(statSync(uso).mode & 0o777).toString(8)}`);
  assert((statSync(join(uso, `${mese()}.tsv`)).mode & 0o777) === 0o600, 'file non 600');
  assert(tsv(uso).includes(`${oggi()}\tvivi\tmr\t6`), 'conteggio non incrementato');
  assert(readdirSync(uso).length === 1, `file temporaneo rimasto: ${readdirSync(uso)}`);
});

test('nessun argomento, path o parola cercata nel file; solo quattro colonne', () => {
  const uso = join(tmp, 'uso3');
  const env = baseEnv(uso, { MR_CASELLA: 'mr' });
  run(repo, env, 'trova', 'parolasegretissima', '--senza-rinnovo');
  run(repo, env, 'impact', join(repo, 'a.md'));
  const t = tsv(uso);
  assert(!/segretissima|a\.md|repo-prova|--senza/.test(t), t);
  for (const r of t.trim().split('\n')) assert(/^\d{4}-\d{2}-\d{2}\t[a-z-]+\t[A-Za-z0-9._-]+\t\d+$/.test(r), r);
  assert(/\ttrova\tmr\t1/.test(t) && /\timpact\tmr\t1/.test(t), t);
});

test('casella: MR_CASELLA, poi basename del repo git, poi «-»; solo caratteri ammessi, max 40', () => {
  const uso = join(tmp, 'uso4');
  run(repo, baseEnv(uso), 'vivi', '.');
  assert(tsv(uso).includes('\tvivi\trepo-prova\t1'), tsv(uso));
  const fuori = join(tmp, 'senza-git');
  mkdirSync(fuori);
  run(fuori, { ...baseEnv(uso), GIT_CEILING_DIRECTORIES: tmp }, 'vivi', fuori);
  assert(tsv(uso).includes('\tvivi\t-\t1'), tsv(uso));
  assert(pulisciCasella('a b/c;d') === 'a_b_c_d', pulisciCasella('a b/c;d'));
  assert(pulisciCasella('x'.repeat(80)).length === 40, 'oltre 40');
  assert(pulisciCasella('') === '-' && pulisciCasella(undefined) === '-', 'vuoto');
});

test('MR_LOG=0 spegne tutto: nessun file, nessuna cartella', () => {
  const uso = join(tmp, 'uso5');
  run(repo, baseEnv(uso, { MR_LOG: '0', MR_CASELLA: 'mr' }), 'vivi', '.');
  let esiste = true;
  try { statSync(uso); } catch { esiste = false; }
  assert(!esiste, 'cartella creata con MR_LOG=0');
});

test('cartella di IUD: nessun log (HOME finta, cwd = <home>/IUD)', () => {
  const uso = join(tmp, 'uso6');
  const casa = join(tmp, 'casa');
  mkdirSync(join(casa, 'IUD', 'sotto'), { recursive: true });
  for (const cwd of [join(casa, 'IUD'), join(casa, 'IUD', 'sotto')]) {
    run(cwd, baseEnv(uso, { HOME: casa, MR_CASELLA: 'mr' }), 'vivi', '.');
  }
  let esiste = true;
  try { statSync(uso); } catch { esiste = false; }
  assert(!esiste, 'log scritto dalla cartella di IUD');
  // controllo: da un'altra cartella della stessa casa il log funziona
  run(repo, baseEnv(uso, { HOME: casa, MR_CASELLA: 'mr' }), 'vivi', '.');
  assert(tsv(uso).includes('\tvivi\tmr\t1'), 'senza IUD il log deve funzionare');
});

test('errore di scrittura: stesso exit code e stesso output, nessun messaggio', () => {
  const buono = run(repo, baseEnv(join(tmp, 'uso7'), { MR_CASELLA: 'mr' }), 'vivi', '.');
  const rotto = join(tmp, 'e-un-file');
  writeFileSync(rotto, 'x');
  const r = run(repo, baseEnv(join(rotto, 'sotto'), { MR_CASELLA: 'mr' }), 'vivi', '.'); // mkdir impossibile
  assert(r.code === buono.code, `exit ${r.code} contro ${buono.code}`);
  assert(r.out === buono.out, 'output diverso');
  assert(r.err === buono.err && r.err === '', `stderr: ${r.err}`);
  // cartella non scrivibile
  const ro = join(tmp, 'uso-ro');
  mkdirSync(ro, { mode: 0o500 });
  chmodSync(ro, 0o500);
  const r2 = run(repo, baseEnv(ro, { MR_CASELLA: 'mr' }), 'vivi', '.');
  chmodSync(ro, 0o700);
  assert(r2.code === buono.code && r2.out === buono.out && r2.err === '', 'cartella non scrivibile cambia il comando');
});

test('un exit code non zero del comando resta uguale (uso scorretto = 2) e il log conta solo i comandi validi', () => {
  const uso = join(tmp, 'uso8');
  const r = run(repo, baseEnv(uso, { MR_CASELLA: 'mr' }), 'inesistente');
  assert(r.code === 2, `exit ${r.code}`);
  let esiste = true;
  try { statSync(uso); } catch { esiste = false; }
  assert(!esiste, 'comando sconosciuto contato');
});

test('validate e giro scrivono la loro riga', () => {
  const uso = join(tmp, 'uso9');
  const env = baseEnv(uso, { MR_CASELLA: 'mr' });
  spawnSync(process.execPath, [VALIDATE, '--profile', 'light', join(repo, 'a.md')], { cwd: repo, env, encoding: 'utf-8' });
  spawnSync(process.execPath, [join(here, 'giro.mjs'), '--precisione', '--giro-dir', join(tmp, 'giro-vuota')], { cwd: repo, env, encoding: 'utf-8' });
  const t = tsv(uso);
  assert(t.includes('\tvalidate\tmr\t1') && t.includes('\tgiro\tmr\t1'), t);
});

test('uso.mjs --log: totali per comando, casella e giorno; sola lettura', () => {
  const uso = join(tmp, 'uso10');
  mkdirSync(uso, { mode: 0o700 });
  writeFileSync(join(uso, `${mese()}.tsv`), `${oggi()}\ttrova\talfa\t4\n${oggi()}\timpact\tbeta\t2\n`, { mode: 0o600 });
  const prima = readFileSync(join(uso, `${mese()}.tsv`), 'utf-8');
  const r = spawnSync(process.execPath, [join(here, 'uso.mjs'), '--log', '--mesi', '2'], { encoding: 'utf-8', env: baseEnv(uso) });
  assert(r.status === 0, `exit ${r.status} ${r.stderr}`);
  assert(/Totale invocazioni: 6/.test(r.stdout) && /\| trova \| 4 \|/.test(r.stdout) && /\| beta \| 2 \|/.test(r.stdout) && r.stdout.includes(`| ${oggi()} | 6 |`), r.stdout);
  assert(readFileSync(join(uso, `${mese()}.tsv`), 'utf-8') === prima, 'il log è stato modificato dalla lettura');
  assert(leggiUso(1, uso).length === 2, 'leggiUso');
  const vuoto = spawnSync(process.execPath, [join(here, 'uso.mjs'), '--log'], { encoding: 'utf-8', env: baseEnv(join(tmp, 'non-esiste')) });
  assert(vuoto.status === 0 && /Nessun conteggio/.test(vuoto.stdout), vuoto.stdout);
});

rmSync(tmp, { recursive: true, force: true });
const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} test passati\n`);
process.exit(ok === results.length ? 0 : 1);
