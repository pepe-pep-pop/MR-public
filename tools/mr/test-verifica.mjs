#!/usr/bin/env node
/**
 * test-verifica.mjs — verifica automatica delle segnalazioni del giro (MR 0.6-z45).
 *
 * Dati finti. Unità: affermazioni lette dal testo, esito senza causa. Giro vero su un repo di prova con i tre
 * esiti (probabile vera, da verificare per doc forse chiuso e per date non decisive, probabile falso positivo
 * per doc aggiornato dopo la causa), il commit di solo frontmatter che non conta, la riga stabile, l'appendice,
 * il totale che esclude i falsi positivi, `--precisione` ancora in piedi, la lista per workspace, `--senza-verifica`.
 *
 * Invocazione: node tools/mr/test-verifica.mjs   (exit 0 = tutti pass)
 */

import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { affermazioniDaTesto, verificaSegnalazione } from './lib/verifica.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const GIRO = join(here, 'giro.mjs');
const results = [];
function test(name, fn) {
  try {
    fn();
    results.push(true);
    console.log(`  ✅ ${name}`);
  } catch (err) {
    results.push(false);
    console.log(`  ❌ ${name}\n     ${err.message}`);
  }
}
function assert(c, m) {
  if (!c) throw new Error(m);
}

console.log('\ntest-verifica.mjs\n');
process.env.MR_INDICE_DIR = mkdtempSync(join(tmpdir(), 'mr-indice-'));
process.env.MR_LOG = '0';

test('affermazioni: causa, causa in un altro repo, spostato, senza causa', () => {
  const t = ['- riga 3: path `a` non trovato · causato da abc1234 2026-01-05', '- riga 4: path `b` spostato in `x/b` · causato da def5678 2026-02-01', '- riga 5: path `c` non trovato in k · causato da 1234567 2026-03-01 (repo altro)', '- riga 6: path `d` non trovato'].join('\n');
  const a = affermazioniDaTesto(t);
  assert(a.length === 4 && a[0].hash === 'abc1234' && a[0].date === '2026-01-05', 'prima');
  assert(a[1].spostato && !a[0].spostato, 'spostato');
  assert(a[2].esterna && !a[0].esterna, 'altro repo');
  assert(a[3].hash === null, 'senza causa');
});

test('nessuna affermazione con una causa: probabile falso positivo (senza leggere git)', () => {
  const v = verificaSegnalazione({ testo: '- riga 6: path `d` non trovato', doc: 'x.md' }, { root: '/non/esiste', rev: 'HEAD' });
  assert(v.esito === 'probabile falso positivo' && /nessuna affermazione/.test(v.motivo), JSON.stringify(v));
});

// --- giro vero ---
const git = (cwd, args, data) => execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { env: { ...process.env, GIT_AUTHOR_DATE: `${data}T12:00:00Z`, GIT_COMMITTER_DATE: `${data}T12:00:00Z` }, stdio: 'ignore' });
const write = (root, rel, c) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), c, 'utf-8');
};
const rm = (root, rel) => execFileSync('rm', [join(root, rel)]);
const commit = (root, data, msg) => {
  git(root, ['add', '-A'], data);
  git(root, ['commit', '-q', '-m', msg], data);
};
const base = realpathSync(mkdtempSync(join(tmpdir(), 'mr-verifica-')));
const ws = join(base, 'ws');
const app = join(ws, 'app');
const nomi = ['vera', 'fronte', 'falso', 'chiuso', 'incerto', 'ritoccato'];
for (const n of nomi) write(app, `src/${n}.ts`, `export const ${n} = 1;\n`);
execFileSync('git', ['init', '-q', app]);
commit(app, '2025-03-01', 'codice');
const doc = (n, titolo) => `# ${titolo || `Doc ${n}`}\n\nIl codice sta in \`src/${n}.ts\`.\n`;
write(app, 'docs/vera.md', doc('vera'));
write(app, 'docs/fronte.md', doc('fronte'));
write(app, 'docs/falso.md', doc('falso'));
write(app, 'docs/richiesta-chiuso.md', doc('chiuso', 'Richiesta chiusa'));
write(app, 'docs/incerto.md', doc('incerto'));
commit(app, '2025-03-02', 'documenta');
rm(app, 'src/falso.ts');
commit(app, '2025-04-01', 'togli falso');
write(app, 'docs/falso.md', doc('falso') + '\nVedi anche `src/falso.ts` per i dettagli.\n');
commit(app, '2025-05-01', 'ritocco falso');
// doc ritoccato dopo la causa ma non sul nome: non è un falso positivo
write(app, 'docs/ritoccato.md', doc('ritoccato'));
commit(app, '2025-03-03', 'doc ritoccato');
rm(app, 'src/ritoccato.ts');
commit(app, '2025-05-10', 'togli ritoccato');
write(app, 'docs/ritoccato.md', doc('ritoccato') + '\nUna riga in più, altro argomento.\n');
commit(app, '2025-05-20', 'ritocco altro');
rm(app, 'src/vera.ts');
rm(app, 'src/fronte.ts');
rm(app, 'src/chiuso.ts');
commit(app, '2025-06-01', 'togli vera, fronte e chiuso');
// solo frontmatter dopo la causa: non conta come modifica del doc
write(app, 'docs/fronte.md', `---\nmr_version: '0.6'\nid: prova/fronte\ntitle: Fronte\ntype: guide\nowner: rnd\nstatus: active\n---\n\n` + doc('fronte'));
commit(app, '2025-07-01', 'frontmatter');
// causa e modifica del doc nello stesso giorno: date non decisive
write(app, 'docs/incerto.md', doc('incerto') + '\nRitocco.\n');
rm(app, 'src/incerto.ts');
commit(app, '2025-08-01', 'ritocco e togli incerto');

const indice = join(base, 'indice.md');
writeFileSync(indice, ['# Indice', '', '| Slug | Gruppo | Path | Nota |', '|---|---|---|---|', `| \`ws\` | software | \`${ws}\` | casella: prova-x |`, ''].join('\n'));
const out = join(base, 'out');
mkdirSync(out);
const run = (...a) => spawnSync(process.execPath, [GIRO, '--indice', indice, '--only', 'ws', '--senza-pr', ...a], { encoding: 'utf-8', cwd: base });
const r = run('--out', join(out, '2026-12-11.md'));
const rep = readFileSync(join(out, '2026-12-11.md'), 'utf-8');
const blocco = (n) => {
  const i = rep.indexOf(`### ws/app/docs/${n}.md`);
  return i < 0 ? '' : rep.slice(i, rep.indexOf('\n### ', i + 5) < 0 ? undefined : rep.indexOf('\n### ', i + 5));
};

test('giro riuscito', () => assert(r.status === 0, r.stderr + r.stdout));

test('probabile vera: causa nel repo, doc fermo prima', () => {
  assert(/##### Verifica automatica: probabile vera — /.test(blocco('vera')), blocco('vera') || 'blocco assente');
});

test('commit di solo frontmatter dopo la causa: non conta, resta probabile vera', () => {
  assert(/##### Verifica automatica: probabile vera — /.test(blocco('fronte')), blocco('fronte') || 'blocco assente');
});

test('doc di tipo richiesta e fermo da più di 30 giorni prima della causa: da verificare, status done', () => {
  const b = blocco('richiesta-chiuso');
  assert(/##### Verifica automatica: da verificare — doc forse chiuso: proporre status done/.test(b), b || 'blocco assente');
});

test('causa e modifica del doc nello stesso giorno: da verificare', () => {
  assert(/##### Verifica automatica: da verificare — /.test(blocco('incerto')), blocco('incerto') || 'blocco assente');
});

test('doc ritoccato dopo la causa ma non sul nome: da verificare, non falso positivo', () => {
  assert(/##### Verifica automatica: da verificare — doc ritoccato dopo la causa/.test(blocco('ritoccato')), blocco('ritoccato') || 'blocco assente');
});

test('doc aggiornato sul nome dopo la causa: probabile falso positivo, in appendice e non tra le prodotte', () => {
  assert(blocco('falso') === '', 'non deve avere un blocco tra le segnalazioni');
  const i = rep.indexOf('## Appendice: probabili falsi positivi (verifica automatica)');
  assert(i > 0, 'sezione');
  assert(/\| ws\/app\/docs\/falso\.md \| docs\/falso\.md \| \d+ \| doc aggiornato dopo la causa, sul nome/.test(rep.slice(i)), rep.slice(i, i + 600));
});

test('riga stabile a colonna 0 e totale senza i falsi positivi', () => {
  const l = rep.split('\n');
  assert(l.includes('Verifica automatica: probabile vera 2 · da verificare 3 · probabile falso positivo 1 · probabili falsi positivi in appendice: 1.'), l.filter((x) => x.startsWith('Verifica')).join('|'));
  assert(/Workspace letti: 1 · repo letti: 1 · segnalazioni: 5 · /.test(rep), 'totale');
  assert(/Segnalazioni prodotte: 5 /.test(rep), 'riepilogo');
});

test('--precisione continua a funzionare sul report con la verifica', () => {
  const p = spawnSync(process.execPath, [GIRO, '--precisione', '--file', join(out, '2026-12-11.md')], { encoding: 'utf-8' });
  assert(p.status === 0 && /confermate \/ prodotte = 0\/5/.test(p.stdout), p.stdout + p.stderr);
});

test('lista per workspace: il falso positivo non entra, l\'esito sta nel motivo delle aperte', () => {
  const l = readFileSync(join(out, '2026-12-11-per-workspace.md'), 'utf-8');
  assert(!l.includes('docs/falso.md'), 'falso positivo in lista');
  assert(/\| aperta \| auto: probabile vera \(/.test(l) && /\| aperta \| auto: da verificare \(/.test(l), l);
});

test('--senza-verifica: niente esiti, niente appendice, le 6 segnalazioni come prima', () => {
  const o2 = join(out, 'senza');
  mkdirSync(o2);
  const r2 = run('--out', join(o2, '2026-12-11.md'), '--senza-lista', '--senza-verifica');
  const rep2 = readFileSync(join(o2, '2026-12-11.md'), 'utf-8');
  assert(r2.status === 0, r2.stderr);
  assert(!/##### Verifica automatica/.test(rep2) && !rep2.includes('## Appendice: probabili falsi positivi'), 'esiti presenti');
  assert(/Verifica automatica: non eseguita/.test(rep2) && /segnalazioni: 6 · /.test(rep2), 'conteggio');
});

const ko = results.filter((x) => !x).length;
console.log(`\n${results.length - ko}/${results.length} pass${ko ? `, ${ko} fail` : ''}\n`);
process.exit(ko ? 1 : 0);
