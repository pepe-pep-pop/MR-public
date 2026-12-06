#!/usr/bin/env node
/**
 * test-remote.mjs — link verso repo non in locale, letti con gh api (PRD v0.6 R10), senza rete:
 * `gh` è sostituito da uno script finto (MR_GH_BIN) con risposte preparate.
 * Invocazione: node tools/mr/test-remote.mjs   (exit 0 = tutti pass)
 */

import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, realpathSync, chmodSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const MR = join(here, 'mr.mjs');
const write = (root, rel, c) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), c, 'utf-8'); };

const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log(`  ✅ ${name}`); } catch (err) { results.push(false); console.log(`  ❌ ${name}\n     ${err.message}`); }
}
function assert(c, m) { if (!c) throw new Error(m); }

console.log('\ntest-remote.mjs\n');
const base = realpathSync(mkdtempSync(join(tmpdir(), 'mr-remote-test-')));
const docs = join(base, 'docs');
mkdirSync(docs);
execFileSync('git', ['init', '-q', docs]);

// gh finto: repos/acme/remoto → main; contents per (path, ref); compare → un commit; il resto 404
const FILES = {
  'src/a.ts|main': 'export function f() {\n  return 2;\n}\nexport function g() {\n  return 9;\n}\n',
  'src/a.ts|1111111': 'export function f() {\n  return 1;\n}\nexport function g() {\n  return 9;\n}\n',
  'conf.yml|main': 'porta: 2\n',
  'conf.yml|1111111': 'porta: 2\n',
};
const LOG = join(base, 'gh.log');
const fake = join(base, 'gh-finto.cjs');
writeFileSync(fake, `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(LOG)}, args.join(' ') + '\\n');
// quale token vede gh (0.6-z13): solo «mr» o «utente», mai il valore
const quale = { 'finto-generale': 'generale', 'finto-acme': 'acme' }[process.env.GH_TOKEN] || (process.env.GH_TOKEN ? 'altro' : 'utente');
fs.appendFileSync(${JSON.stringify(LOG + '.token')}, (args.find((a) => a.startsWith('repos/')) || '').split('/')[1] + ' ' + quale + '\\n');
const FILES = ${JSON.stringify(FILES)};
const ep = args.find((a) => a.startsWith('repos/'));
if (args.some((a) => a.startsWith('-X') || a === '--method' || a === '-f' || a === '-F')) { process.stderr.write('scrittura vietata'); process.exit(3); }
if (ep === 'repos/acme/remoto') { console.log('main'); process.exit(0); }
let m = ep && ep.match(/^repos\\/acme\\/remoto\\/contents\\/(.+)\\?ref=(.+)$/);
if (m) { const k = decodeURIComponent(m[1]) + '|' + decodeURIComponent(m[2]); if (k in FILES) { process.stdout.write(FILES[k]); process.exit(0); } }
if (ep && ep.startsWith('repos/acme/remoto/compare/')) { console.log(JSON.stringify([{ hash: 'abcd1234', date: '2026-10-03' }])); process.exit(0); }
process.stderr.write('gh: Not Found (HTTP 404)'); process.exit(1);
`);
chmodSync(fake, 0o755);



write(docs, 'nota.md', `---
code_refs:
  - { path: src/a.ts, symbol: f, repo: acme/remoto, verified: { commit: '1111111', date: '2026-10-01' } }
  - { path: src/a.ts, symbol: g, repo: acme/remoto, verified: { commit: '1111111', date: '2026-10-01' } }
  - { path: conf.yml, repo: acme/remoto, verified: { commit: '1111111', date: '2026-10-01' } }
  - { path: src/sparito.ts, repo: acme/remoto, verified: { commit: '1111111' } }
  - { path: src/a.ts, symbol: f, repo: acme/remoto, verified: { commit: '9999999' } }
  - { path: src/a.ts, symbol: f, repo: acme/remoto }
  - { path: src/a.ts, symbol: f, repo: altri/privato, verified: { commit: '1111111' } }
---
# Nota
`);
execFileSync('git', ['-C', docs, 'add', '-A']);
const env = { ...process.env, MR_GH_BIN: fake, MR_GH_PORTACHIAVI: 'no' };
for (const k of Object.keys(env)) if (k.startsWith('MR_GH_TOKEN')) delete env[k];
const run = (...a) => { const r = spawnSync(process.execPath, [MR, ...a], { cwd: docs, encoding: 'utf-8', env }); return { code: r.status, out: r.stdout || '', err: r.stderr || '' }; };

test('senza --remote: i link a repo non locali restano unresolvable, nessuna chiamata a gh', () => {
  const j = JSON.parse(run('scan', 'nota.md', '--format', 'json').out);
  assert(j.refs.every((r) => r.status === 'unresolvable'), JSON.stringify(j.refs.map((r) => r.status)));
  assert(!existsSync(LOG), 'gh chiamato senza --remote');
});

const { slugValido, ghBinario } = await import('./lib/remote.mjs');

// 0.6-z40 (R9): le righe di diff solo per i repo in elenco (`remoti:` della mappa)
const ELENCO = join(base, 'remoti.yaml');
writeFileSync(ELENCO, 'remoti: [Acme/Remoto]\n');

test('--remote: ok, drift ridotto al simbolo, missing, unresolvable, unverified', () => {
  const j = JSON.parse(run('scan', 'nota.md', '--format', 'json', '--remote', '--repos-file', ELENCO).out);
  const st = j.refs.map((r) => `${r.path}#${r.symbol || ''}@${r.verified || '-'}:${r.status}/${r.level}`);
  const want = [
    'src/a.ts#f@1111111:drift/remote-regex',
    'src/a.ts#g@1111111:ok/remote-regex',
    'conf.yml#@1111111:ok/remote-file',
    'src/sparito.ts#@1111111:missing/remote-file',
    'src/a.ts#f@9999999:unresolvable/remote-regex',
    'src/a.ts#f@-:unverified/remote-regex',
    'src/a.ts#f@1111111:unresolvable/n/a',
  ];
  assert(JSON.stringify(st) === JSON.stringify(want), `\n     ${st.join('\n     ')}`);
  const f = j.refs[0];
  assert(f.diff.includes('-  return 1;') && f.diff.includes('+  return 2;') && !f.diff.join('\n').includes('return 9'), `diff: ${f.diff}`);
  assert(f.commits.length === 1 && f.commits[0].hash === 'abcd1234' && f.code_repo === 'acme/remoto (remoto)', JSON.stringify(f));
});

test('R9: repo fuori elenco: solo lo stato, niente righe di diff né commit, con la nota', () => {
  const j = JSON.parse(run('scan', 'nota.md', '--format', 'json', '--remote').out); // nessuna mappa: elenco vuoto
  const f = j.refs[0];
  assert(f.status === 'drift' && f.level === 'remote-regex', JSON.stringify(f));
  assert(!f.diff && !f.commits && /fuori elenco/.test(f.note), JSON.stringify(f));
  assert(j.refs[1].status === 'ok' && j.refs[3].status === 'missing', 'gli stati restano');
  const md = run('scan', 'nota.md', '--remote').out;
  assert(/fuori elenco/.test(md) && !/return 2;/.test(md), 'il report dice fuori elenco e non ha righe di diff');
});

test('R9: uno slug non valido è rifiutato con una nota, e gh non lo vede mai', () => {
  const doc2 = join(base, 'docs2');
  mkdirSync(doc2);
  execFileSync('git', ['init', '-q', doc2]);
  write(doc2, 'n.md', `---
code_refs:
  - { path: src/a.ts, repo: "acme/remoto/../../orgs/x", verified: { commit: '1111111' } }
  - { path: src/a.ts, repo: "../remoto", verified: { commit: '1111111' } }
  - { path: src/a.ts, repo: "acme/re moto", verified: { commit: '1111111' } }
  - { path: src/a.ts, repo: "acme/..", verified: { commit: '1111111' } }
---
# N
`);
  execFileSync('git', ['-C', doc2, 'add', '-A']);
  const prima = existsSync(LOG) ? readFileSync(LOG, 'utf-8') : '';
  const r = spawnSync(process.execPath, [MR, 'scan', 'n.md', '--format', 'json', '--remote', '--repos-file', ELENCO], { cwd: doc2, encoding: 'utf-8', env });
  const j = JSON.parse(r.stdout);
  assert(j.refs.length === 4 && j.refs.every((x) => x.status === 'unresolvable' && /slug non valido, rifiutato/.test(x.note)), JSON.stringify(j.refs));
  const dopo = existsSync(LOG) ? readFileSync(LOG, 'utf-8') : '';
  assert(dopo === prima, `gh chiamato con uno slug non valido: ${dopo.slice(prima.length)}`);
});

test('R9: slugValido e ghBinario (R14), unit', () => {
  for (const ok of ['acme/remoto', 'A-b.c/d_e.f']) assert(slugValido(ok), ok);
  for (const no of ['acme', 'acme/', '/x', 'a/b/c', 'a b/c', '../x', 'a/..', 'a/.', 'a/b?x=1', 'a/b\n', '', null, undefined]) assert(!slugValido(no), String(no));
  const orig = console.error;
  const avvisi = [];
  console.error = (m) => avvisi.push(m);
  try {
    assert(ghBinario({}) === 'gh' && ghBinario({ MR_GH_BIN: '' }) === 'gh', 'senza variabile: gh');
    assert(ghBinario({ MR_GH_BIN: fake }) === fake, 'path assoluto eseguibile: accettato');
    assert(avvisi.length === 0, `nessun avviso per un valore valido: ${avvisi}`);
    assert(ghBinario({ MR_GH_BIN: 'gh-finto.cjs' }) === 'gh', 'relativo: rifiutato');
    assert(avvisi.length === 1 && /MR_GH_BIN ignorata/.test(avvisi[0]), `avviso: ${avvisi}`);
    assert(ghBinario({ MR_GH_BIN: join(base, 'non-esiste') }) === 'gh', 'inesistente: rifiutato');
    const nonEseg = join(base, 'non-eseguibile.sh');
    writeFileSync(nonEseg, '#!/bin/sh\n');
    chmodSync(nonEseg, 0o644);
    assert(ghBinario({ MR_GH_BIN: nonEseg }) === 'gh', 'non eseguibile: rifiutato');
    assert(ghBinario({ MR_GH_BIN: base }) === 'gh', 'cartella: rifiutata');
  } finally { console.error = orig; }
});

test('R14: MR_GH_BIN relativo o inesistente nel processo vero: avviso su stderr e si usa gh (PATH finto vuoto, nessuna rete)', () => {
  const vuoto = join(base, 'bin-vuoto');
  mkdirSync(vuoto);
  const git = execFileSync('/usr/bin/which', ['git'], { encoding: 'utf-8' }).trim();
  symlinkSync(git, join(vuoto, 'git')); // solo git: gh non c'è, quindi un avviso e nessuna rete
  const r = spawnSync(process.execPath, [MR, 'scan', 'nota.md', '--format', 'json', '--remote'], { cwd: docs, encoding: 'utf-8', env: { ...env, MR_GH_BIN: 'gh-finto.cjs', PATH: vuoto } });
  assert(/MR_GH_BIN ignorata/.test(r.stderr), r.stderr);
  const j = JSON.parse(r.stdout);
  assert(j.refs.every((x) => x.status === 'unresolvable'), 'senza gh, tutto unresolvable');
});

test('solo letture: nessuna chiamata con metodo o campi di scrittura', () => {
  const log = readFileSync(LOG, 'utf-8');
  assert(!/(^|\s)(-X|--method|-f|-F|--field|--raw-field)(\s|$)/m.test(log), log);
  assert(log.split('\n').filter(Boolean).every((l) => /^api /.test(l)), log);
});

// token in sola lettura per owner (0.6-z13, R8): il gh finto scrive «<owner> <token visto>», mai il valore
const tokenVisti = (extra) => {
  rmSync(LOG + '.token', { force: true });
  const r = spawnSync(process.execPath, [MR, 'scan', 'nota.md', '--remote'], { cwd: docs, encoding: 'utf-8', env: { ...env, ...extra } });
  assert(!/finto-(acme|generale)/.test(r.stdout + r.stderr), 'valore del token stampato');
  const visti = {};
  for (const l of readFileSync(LOG + '.token', 'utf-8').split('\n').filter(Boolean)) { const [o, t] = l.split(' '); (visti[o] ??= new Set()).add(t); }
  return Object.fromEntries(Object.entries(visti).map(([o, t]) => [o, [...t].join(',')]));
};

test('R8, token dell\'owner: MR_GH_TOKEN_<OWNER> solo per i repo di quell\'owner, gli altri con la generale', () => {
  const v = tokenVisti({ MR_GH_TOKEN_ACME: 'finto-acme', MR_GH_TOKEN: 'finto-generale' });
  assert(v.acme === 'acme' && (!v.altri || v.altri === 'generale'), JSON.stringify(v));
});

test('R8, solo la generale: MR_GH_TOKEN per ogni owner', () => {
  const v = tokenVisti({ MR_GH_TOKEN: 'finto-generale' });
  assert(v.acme === 'generale' && (!v.altri || v.altri === 'generale'), JSON.stringify(v));
});

test('R8, nessuna variabile per l\'owner né generale: l\'autenticazione di gh, come prima', () => {
  const v = tokenVisti({ MR_GH_TOKEN_ALTRI: 'finto-generale' });
  assert(v.acme === 'utente', JSON.stringify(v));
  const n = tokenVisti({});
  assert(Object.values(n).every((t) => t === 'utente'), JSON.stringify(n));
});

rmSync(base, { recursive: true, force: true });
const passed = results.filter(Boolean).length;
console.log(`\nRisultato: ${passed}/${results.length} PASS`);
process.exit(passed === results.length ? 0 : 1);
