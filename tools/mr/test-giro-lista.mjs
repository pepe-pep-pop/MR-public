#!/usr/bin/env node
/**
 * test-giro-lista.mjs — lista mensile delle segnalazioni per workspace (MR 0.6-z44).
 *
 * Dati finti. Unità: chiave stabile, parser tollerante, passaggi di stato, riga dei totali.
 * Giro vero su un repo di prova: lista nuova, aperta che resta, aperta che si chiude (con e senza
 * commit sul doc), ignorata e «non è mio» portate avanti nonostante il segnale, riga modificata a mano,
 * nessuna scrittura senza --write/--out, --senza-lista.
 *
 * Invocazione: node tools/mr/test-giro-lista.mjs   (exit 0 = tutti pass)
 */

import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chiaveSegnalazione, parseLista, avanza, rigaTotali, leggiTotali, totali, riassunto, statoNormale, dataDaNome, scriviLista, mesiTra } from './lib/lista.mjs';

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

console.log('\ntest-giro-lista.mjs\n');
process.env.MR_INDICE_DIR = mkdtempSync(join(tmpdir(), 'mr-indice-'));
process.env.MR_LOG = '0';

// --- unità ---
test('chiave: stabile, 8 esadecimali, cambia con repo o doc, indipendente dal resto', () => {
  const k = chiaveSegnalazione('app', 'docs/a.md');
  assert(/^[0-9a-f]{8}$/.test(k), k);
  assert(k === chiaveSegnalazione('app', 'docs/a.md'), 'stabile');
  assert(k !== chiaveSegnalazione('app', 'docs/b.md') && k !== chiaveSegnalazione('api', 'docs/a.md'), 'distinta');
});

test('riassunto: senza numeri di riga, con il resto contato', () => {
  const blocco = ['- riga 3 (## A): path `src/a.ts` non trovato · causato da abc1234', '- riga 9: command `npm run x` non trovato', '- riga 12 (### Titolo con `codice` (0.4.2, ok)): path `src/b.ts` non trovato', '- riga 30: path `src/c.ts` non trovato', '- riga 31: link `src/d.ts#f` → **drift**'].join('\n');
  const r = riassunto(blocco, 5);
  assert(r.startsWith('5 affermazioni: path `src/a.ts`, command `npm run x`, path `src/b.ts` (+2)'), r);
  assert(!/riga|\d{7}/.test(r), r);
});

test('stato: varianti scritte a mano', () => {
  assert(statoNormale(' Non è mio ') === 'non è mio' && statoNormale("non e' mio") === 'non è mio', 'non è mio');
  assert(statoNormale('**Ignorata**') === 'ignorata' && statoNormale('chiusa') === 'chiusa' && statoNormale('boh') === 'aperta', 'altri');
});

test('nome del file: data del giro e della lista', () => {
  assert(dataDaNome('2026-12-11.md') === '2026-12-11' && dataDaNome('2026-12-11-2-per-workspace.md') === '2026-12-11' && dataDaNome('x.md') === null, 'date');
});

const listaPrev = `---
mr_version: '0.6'
id: mr/x
---

Lista: aperte 2 · nuove 0 · chiuse nel mese 0 · ignorate 1 · non è mio 1 · età media delle aperte 1 mesi.

Una riga scritta a mano che non è una tabella.

## alfa (casella \`casella-x\`)

| chiave | doc | segnalazione | stato | motivo | dal | mesi |
|---|---|---|---|---|---|---|
|   \`aaaaaaaa\`  |  \`app/docs/a.md\`  | 1 affermazione: path \`src/a.ts\` |   aperta  |   | 2026-01-10 | 1.0 |
| \`bbbbbbbb\` | \`app/docs/b.md\` | 2 affermazioni: path \`x \\| y\` | Ignorata | falso positivo: nome in un esempio | 2025-11-01 | 3.3 |
| \`cccccccc\` | \`app/docs/c.md\` | 1 affermazione | non è mio | repo di un altro | 2025-12-01 | 2.3 |
| \`dddddddd\` | \`app/docs/d.md\` | 1 affermazione | chiusa | doc corretto (commit 1234567) | 2025-12-01 | 2.3 |
| \`eeeeeeee\` | \`app/docs/e.md\` | 1 affermazione | ignorata |  | 2026-01-10 | 1.0 |
| riga rotta | senza colonne |

## beta

| chiave | doc | segnalazione | stato | motivo | dal | mesi |
|---|---|---|---|---|---|---|
| \`ffffffff\` | \`api/docs/f.md\` | 1 affermazione | aperta | in lavoro da Tizio | 2026-01-10 | 1.0 |
`;

test('parser: tollera spazi, righe aggiunte, riga rotta, | scappato; slug dall\'intestazione', () => {
  const p = parseLista(listaPrev);
  assert(p.length === 6, `righe ${p.length}`);
  const a = p.find((r) => r.chiave === 'aaaaaaaa');
  assert(a.slug === 'alfa' && a.repo === 'app' && a.doc === 'docs/a.md' && a.stato === 'aperta' && a.dal === '2026-01-10', JSON.stringify(a));
  assert(p.find((r) => r.chiave === 'bbbbbbbb').seg.includes('x | y'), 'pipe');
  assert(p.find((r) => r.chiave === 'bbbbbbbb').stato === 'ignorata' && p.find((r) => r.chiave === 'ffffffff').slug === 'beta', 'stato e slug');
});

test('avanzamento: tutte le strade, su dati finti', () => {
  const prev = parseLista(listaPrev);
  const att = (k, repo, doc) => ({ chiave: k, slug: 'alfa', repo, doc, seg: 'NUOVO RIASSUNTO' });
  const { righe, chiuseOra } = avanza(prev, [
    att('aaaaaaaa', 'app', 'docs/a.md'), att('bbbbbbbb', 'app', 'docs/b.md'), att('cccccccc', 'app', 'docs/c.md'),
    att('eeeeeeee', 'app', 'docs/e.md'), att('11111111', 'app', 'docs/n.md'), att('22222222', 'app', 'docs/pr.md'),
  ], {
    oggi: '2026-02-10', inCorrezione: new Set(['22222222', 'ffffffff']), letto: (s) => s === 'alfa',
    commitDopo: () => null,
  });
  const r = (k) => righe.find((x) => x.chiave === k);
  assert(r('aaaaaaaa').stato === 'aperta' && r('aaaaaaaa').dal === '2026-01-10' && !r('aaaaaaaa').nuova, 'aperta resta, dal invariato');
  assert(r('aaaaaaaa').seg === 'NUOVO RIASSUNTO', 'riassunto aggiornato');
  assert(r('bbbbbbbb').stato === 'ignorata' && r('bbbbbbbb').motivo.startsWith('falso positivo') && r('bbbbbbbb').dal === '2025-11-01', 'ignorata portata avanti col segnale');
  assert(r('cccccccc').stato === 'non è mio' && r('cccccccc').motivo === 'repo di un altro', 'non è mio portato avanti');
  assert(!r('dddddddd'), 'la chiusa del giro scorso non si riporta');
  assert(r('eeeeeeee').stato === 'aperta', 'ignorata senza motivo resta aperta');
  assert(r('11111111').stato === 'aperta' && r('11111111').nuova && r('11111111').dal === '2026-02-10', 'nuova');
  assert(!r('22222222'), 'nuova già in correzione: non entra');
  assert(r('ffffffff').stato === 'aperta' && r('ffffffff').motivo === 'in lavoro da Tizio' && r('ffffffff').slug === 'beta', 'aperta di un repo non letto: com\'era');
  assert(chiuseOra === 0, 'nessuna chiusa');
  const q = avanza(prev, [], { oggi: '2026-02-10', inCorrezione: new Set(['aaaaaaaa']), commitDopo: () => 'zzz' }).righe.find((x) => x.chiave === 'aaaaaaaa');
  assert(q.stato === 'aperta' && q.motivo === 'in correzione (PR)', 'aperta senza segnale ma in PR: resta aperta, in correzione');
});

test('avanzamento (0.6-z46): aperta diventata probabile falso positivo → ignorata con motivo automatico, non chiusa', () => {
  const prev = parseLista(listaPrev);
  const fp = new Map([['aaaaaaaa', 'doc aggiornato dopo la causa']]);
  const { righe, chiuseOra } = avanza(prev, [], { oggi: '2026-02-10', letto: (s) => s === 'alfa', commitDopo: () => null, falsiPositivi: fp });
  const r = (k) => righe.find((x) => x.chiave === k);
  assert(r('aaaaaaaa').stato === 'ignorata' && r('aaaaaaaa').motivo === 'auto: probabile falso positivo (doc aggiornato dopo la causa), da confermare', JSON.stringify(r('aaaaaaaa')));
  assert(r('eeeeeeee').stato === 'chiusa', 'le altre senza segnale si chiudono come prima');
  assert(chiuseOra === 1, `chiuse ${chiuseOra}`);
  // la riga ignorata con il motivo automatico si porta avanti al giro dopo, come ogni ignorata con motivo
  const dopo = avanza(righe.filter((x) => x.stato !== 'chiusa'), [], { oggi: '2026-03-10', letto: () => true });
  assert(dopo.righe.find((x) => x.chiave === 'aaaaaaaa').stato === 'ignorata', 'portata avanti');
});

test('avanzamento: chiusa con commit, chiusa senza, repo non letto resta com\'era', () => {
  const prev = parseLista(listaPrev);
  const { righe, chiuseOra } = avanza(prev, [], { oggi: '2026-02-10', letto: (s) => s === 'alfa', commitDopo: (p) => (p.chiave === 'aaaaaaaa' ? 'abc1234' : null) });
  const r = (k) => righe.find((x) => x.chiave === k);
  assert(r('aaaaaaaa').stato === 'chiusa' && r('aaaaaaaa').motivo === 'doc corretto (commit abc1234)', JSON.stringify(r('aaaaaaaa')));
  assert(r('eeeeeeee').stato === 'chiusa' && r('eeeeeeee').motivo === 'segnale sparito senza modifiche al doc', 'senza commit');
  assert(r('ffffffff').stato === 'aperta' && r('ffffffff').motivo === 'in lavoro da Tizio', 'beta non letto: invariata');
  assert(r('bbbbbbbb').stato === 'ignorata', 'ignorata senza segnale resta ignorata');
  assert(chiuseOra === 2, `chiuse ${chiuseOra}`);
});

test('riga dei totali: formato stabile, a colonna 0, leggibile', () => {
  const righe = [
    { stato: 'aperta', nuova: true, dal: '2026-02-10' }, { stato: 'aperta', nuova: false, dal: '2025-12-11' },
    { stato: 'chiusa', dal: '2026-01-01' }, { stato: 'ignorata', dal: '2026-01-01' }, { stato: 'non è mio', dal: '2026-01-01' },
  ];
  const t = totali(righe, '2026-02-10');
  const riga = rigaTotali(t);
  assert(riga === 'Lista: aperte 2 · nuove 1 · chiuse nel mese 1 · ignorate 1 · non è mio 1 · età media delle aperte 1 mesi.', riga);
  const testo = scriviLista(righe.map((r, i) => ({ ...r, chiave: `0000000${i}`, slug: 's', repo: 'r', doc: `d${i}.md`, seg: 'x', motivo: '' })), { oggi: '2026-02-10' });
  assert(testo.split('\n').includes(riga), 'riga a colonna 0');
  assert(JSON.stringify(leggiTotali(testo)) === JSON.stringify({ aperte: 2, nuove: 1, chiuse: 1, ignorate: 1, nonMio: 1, etaMesi: 1 }), 'leggibile');
  assert(mesiTra('2026-01-10', '2026-02-10') === 1, 'mesi');
});

test('lista scritta: frontmatter light con generato_da, strade in fondo, parser la rilegge', () => {
  const righe = [{ chiave: 'aaaaaaaa', slug: 'alfa', repo: 'app', doc: 'docs/a.md', seg: '1 affermazione', stato: 'aperta', motivo: '', dal: '2026-01-10', nuova: false }];
  const testo = scriviLista(righe, { oggi: '2026-02-10', precedente: '2026-01-10', caselle: new Map([['alfa', 'cas-x']]) });
  assert(/^---\nmr_version: '0.6'\nid: mr\/giro-lista-2026-02-10\n[\s\S]*type: report\nowner: rnd\nstatus: active\n[\s\S]*generato_da: giro\.mjs\n---/.test(testo), 'frontmatter');
  assert(testo.includes('## alfa (casella `cas-x`)') && testo.includes('docs/protocollo-uso-mr.md') && testo.includes('non è mio'), 'sezione e strade');
  const p = parseLista(testo);
  assert(p.length === 1 && p[0].slug === 'alfa' && p[0].stato === 'aperta', 'rilettura');
});

// --- giro vero su un repo di prova ---
const git = (cwd, args, data) => execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { env: { ...process.env, GIT_AUTHOR_DATE: `${data}T12:00:00Z`, GIT_COMMITTER_DATE: `${data}T12:00:00Z` }, stdio: 'ignore' });
const write = (root, rel, c) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), c, 'utf-8');
};
const base = realpathSync(mkdtempSync(join(tmpdir(), 'mr-lista-')));
const ws = join(base, 'ws');
const app = join(ws, 'app');
for (const n of ['a', 'b', 'c', 'd', 'e']) write(app, `src/${n}.ts`, `export const ${n} = 1;\n`);
execFileSync('git', ['init', '-q', app]);
git(app, ['add', '-A'], '2025-12-20');
git(app, ['commit', '-q', '-m', 'codice'], '2025-12-20');
for (const n of ['a', 'b', 'c', 'd', 'e']) execFileSync('rm', [join(app, `src/${n}.ts`)]);
for (const n of ['a', 'b', 'c', 'd', 'e']) write(app, `docs/${n}.md`, `# Doc ${n}\n\nIl codice sta in \`src/${n}.ts\`.\n`);
git(app, ['add', '-A'], '2026-01-05');
git(app, ['commit', '-q', '-m', 'togli e documenta'], '2026-01-05');
const indice = join(base, 'indice.md');
writeFileSync(indice, ['# Indice', '', '| Slug | Gruppo | Path | Nota |', '|---|---|---|---|', `| \`ws\` | software | \`${ws}\` | casella: prova-x |`, ''].join('\n'));
const out = join(base, 'out');
mkdirSync(out);
const run = (...a) => spawnSync(process.execPath, [GIRO, '--indice', indice, '--only', 'ws', '--senza-pr', '--senza-verifica', ...a], { encoding: 'utf-8', cwd: base });
const chiave = (n) => chiaveSegnalazione('app', `docs/${n}.md`);

const r0 = run();
test('senza --write né --out: niente scritto, nemmeno la lista', () => {
  assert(r0.status === 0, r0.stderr);
  assert(readdirSync(out).length === 0 && !existsSync(join(base, 'report')), 'nessun file');
  assert(!/lista per workspace/.test(r0.stdout), 'nessuna riga sulla lista');
  assert(/segnalazioni: 5 ·/.test(r0.stdout), 'il giro vede 5 segnalazioni');
});

const r1 = run('--out', join(out, '2026-01-10.md'));
const l1 = existsSync(join(out, '2026-01-10-per-workspace.md')) ? readFileSync(join(out, '2026-01-10-per-workspace.md'), 'utf-8') : '';
test('lista nuova senza precedente: 5 aperte nuove, casella dall\'indice, dal = data del giro', () => {
  assert(r1.status === 0, r1.stderr);
  assert(leggiTotali(l1)?.aperte === 5 && leggiTotali(l1).nuove === 5 && leggiTotali(l1).chiuse === 0, l1.split('\n').slice(0, 20).join('\n'));
  assert(l1.includes('## ws (casella `prova-x`)'), 'intestazione');
  const p = parseLista(l1);
  assert(p.length === 5 && p.every((x) => x.dal === '2026-01-10' && x.stato === 'aperta'), 'righe');
  assert(p.find((x) => x.chiave === chiave('a')).seg.includes('path `src/a.ts`'), 'riassunto');
  assert(/generato_da: giro\.mjs/.test(l1) && /^Lista: aperte 5 /m.test(l1), 'frontmatter e totali');
});

test('--senza-lista: il report c\'è, la lista no', () => {
  const r = run('--out', join(out, '2026-01-11.md'), '--senza-lista');
  assert(r.status === 0 && existsSync(join(out, '2026-01-11.md')) && !existsSync(join(out, '2026-01-11-per-workspace.md')), 'niente lista');
});

// seconda lista: a ignorata con motivo (riga con spazi), b non è mio, c resta, d corretto nel doc, e segnale sparito senza modifiche al doc
let l1mod = l1
  .replace(new RegExp(`\\| \`${chiave('a')}\` \\|(.*?)\\| aperta \\| +\\|`), (m, mid) => `|   \`${chiave('a')}\`  |${mid}|  Ignorata  |  falso positivo: esempio nel doc  |`)
  .replace(new RegExp(`\\| \`${chiave('b')}\` \\|(.*?)\\| aperta \\| +\\|`), (m, mid) => `| \`${chiave('b')}\` |${mid}| non è mio | repo di un altro |`);
l1mod += '\nUna riga aggiunta a mano in fondo.\n';
mkdirSync(join(out, 'g2'));
writeFileSync(join(out, 'g2', '2026-01-10-per-workspace.md'), l1mod);
write(app, 'docs/d.md', '# Doc d\n\nNiente più riferimenti al codice.\n');
git(app, ['add', 'docs/d.md'], '2026-01-20');
git(app, ['commit', '-q', '-m', 'correggi d'], '2026-01-20');
// e: il codice torna, il doc non cambia
write(app, 'src/e.ts', 'export const e = 1;\n');
git(app, ['add', 'src/e.ts'], '2026-01-21');
git(app, ['commit', '-q', '-m', 'ripristina e'], '2026-01-21');
// un'altra segnalazione, nuova nel secondo giro
write(app, 'docs/n.md', '# Doc n\n\nVedi `src/a.ts`.\n');
git(app, ['add', 'docs/n.md'], '2026-02-01');
git(app, ['commit', '-q', '-m', 'doc n'], '2026-02-01');

const r2 = run('--out', join(out, 'g2', '2026-02-10.md'));
const l2 = existsSync(join(out, 'g2', '2026-02-10-per-workspace.md')) ? readFileSync(join(out, 'g2', '2026-02-10-per-workspace.md'), 'utf-8') : '';
const p2 = parseLista(l2);
const riga2 = (k) => p2.find((x) => x.chiave === k);
test('seconda lista: precedente trovata da sola nella cartella (data minore), totali coerenti', () => {
  assert(r2.status === 0, r2.stderr + r2.stdout);
  const t = leggiTotali(l2);
  assert(t && t.aperte === 2 && t.nuove === 1 && t.chiuse === 2 && t.ignorate === 1 && t.nonMio === 1, JSON.stringify(t));
  assert(l2.includes('dalla lista del 2026-01-10'), 'precedente');
});
test('ignorata portata avanti nonostante il segnale, col suo motivo e il suo dal', () => {
  const x = riga2(chiave('a'));
  assert(x.stato === 'ignorata' && x.motivo === 'falso positivo: esempio nel doc' && x.dal === '2026-01-10', JSON.stringify(x));
});
test('«non è mio» portato avanti', () => {
  const x = riga2(chiave('b'));
  assert(x.stato === 'non è mio' && x.motivo === 'repo di un altro', JSON.stringify(x));
});
test('aperta che resta: dal invariato, mesi ricalcolati', () => {
  const x = riga2(chiave('c'));
  assert(x.stato === 'aperta' && x.dal === '2026-01-10', JSON.stringify(x));
  assert(new RegExp(`\\| \`${chiave('c')}\` \\|.*\\| 2026-01-10 \\| 1 \\|`).test(l2), 'mesi 1');
});
test('aperta che si chiude con commit sul doc', () => {
  const x = riga2(chiave('d'));
  assert(x.stato === 'chiusa' && /^doc corretto \(commit [0-9a-f]{7}\)$/.test(x.motivo), JSON.stringify(x));
});
test('aperta che si chiude senza commit sul doc', () => {
  const x = riga2(chiave('e'));
  assert(x.stato === 'chiusa' && x.motivo === 'segnale sparito senza modifiche al doc', JSON.stringify(x));
});
test('segnalazione nuova del secondo giro: aperta, dal = data del giro', () => {
  const x = riga2(chiave('n'));
  assert(x.stato === 'aperta' && x.dal === '2026-02-10', JSON.stringify(x));
});

test('terza lista: le chiuse del giro scorso non si riportano; --lista-precedente esplicita', () => {
  const r = run('--out', join(out, 'g2', '2026-03-12.md'), '--lista-precedente', join(out, 'g2', '2026-02-10-per-workspace.md'));
  const l3 = readFileSync(join(out, 'g2', '2026-03-12-per-workspace.md'), 'utf-8');
  const p = parseLista(l3);
  assert(r.status === 0 && !p.find((x) => x.chiave === chiave('d')) && !p.find((x) => x.chiave === chiave('e')), 'chiuse sparite');
  assert(leggiTotali(l3).chiuse === 0 && leggiTotali(l3).aperte === 2, JSON.stringify(leggiTotali(l3)));
});

test('lista precedente inesistente: errore d\'uso', () => {
  const r = run('--out', join(out, 'g2', '2026-04-01.md'), '--lista-precedente', join(out, 'non-esiste.md'));
  assert(r.status === 2 && /lista precedente non trovata/.test(r.stderr), r.stderr);
});

const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} test passati\n`);
process.exit(ok === results.length ? 0 : 1);
