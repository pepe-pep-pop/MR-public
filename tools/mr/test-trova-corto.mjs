#!/usr/bin/env node
/**
 * test-trova-corto.mjs — `mr trova` corto, casella, ricerca per id e «trova-vuota» (0.6-z48).
 * Invocazione: node tools/mr/test-trova-corto.mjs   (exit 0 = tutti pass)
 * Indice, agenti.tsv e log d'uso sono finti, in una cartella temporanea.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toTsv } from './lib/indicedoc.mjs';
import { riconosciId, leggiCaselle, casellaDi, idNelTesto, idNellaRiga } from './lib/trovacorto.mjs';
import { esitoTrova } from './uso.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const MR = join(here, 'mr.mjs');
const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log(`  ✅ ${name}`); } catch (err) { results.push(false); console.log(`  ❌ ${name}\n     ${err.message}`); }
}
function assert(c, m) { if (!c) throw new Error(m); }

console.log('\ntest-trova-corto.mjs\n');

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mr-corto-')));
const dirIndice = join(tmp, 'indice');
const agenti = join(tmp, 'agenti.tsv');
const uso = join(tmp, 'uso');
mkdirSync(dirIndice);
const repo = join(tmp, 'ws', 'app');
const voci = [];
function doc(rel, corpo, extra = {}) {
  const percorso = join(repo, rel);
  mkdirSync(dirname(percorso), { recursive: true });
  writeFileSync(percorso, corpo);
  voci.push({ id: '', titolo: rel, type: 'runbook', owner: 'proprietario', status: 'active', last_updated: '2026-01-01', percorso, riassunto: '', stato: 'vivo', workspace: 'app', repo: 'app', ...extra });
}
const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
for (let i = 1; i <= 7; i++) doc(`docs/rilascio-${i}.md`, `# Rilascio ${i}\n\nrilascio di prova\n`, { titolo: `Rilascio ${i}`, riassunto: 'rilascio di prova' });
doc('docs/sub/interno/nota.md', '# Nota interna\n\nzafferano\n', { titolo: 'Nota zafferano' });
doc('docs/sub/altro.md', '# Altro\n\nzenzero\n', { titolo: 'Nota zenzero' });
doc('note/fuori.md', '# Fuori\n\ncurcuma\n', { titolo: 'Nota curcuma' });
doc('note/senza.md', '# Senza\n\ncardamomo\n', { titolo: 'Nota cardamomo', owner: '' });
doc('docs/id.md', `# Storia\n\nprima riga\nil testo RISERVATO della riga cita #207, app#88 e ${SHA}\ntask CU-86cab12cd e https://example.invalid/t/124a917abcd\nworkflow wf-123\n`, { titolo: 'Storia delle modifiche' });
doc('docs/quasi.md', '# Quasi\n\n#2071 wf-1234 86cab12cdz xapp#88\n', { titolo: 'Quasi id' });
for (let i = 1; i <= 7; i++) doc(`docs/molti-${i}.md`, `# Molti ${i}\n\nvedi #555\n`, { titolo: `Molti ${i}` });
doc('docs/date.md', '# Date\n\n2026-12-27 27/12 z47 0.6.0-z47 v0.6 mp3 h264 utf8 base64 sha256 2026 12345 hof-mr-1\n', { titolo: 'Date e versioni' });
writeFileSync(join(dirIndice, 'INDICE_DOC.tsv'), toTsv(voci));
writeFileSync(agenti, `# commento\n${repo}\tradice\n${repo}/docs/sub\tsotto,seconda\n${repo}/docs/sub/interno\tfondo\n${tmp}/ws/ap\tsbagliata\n${repo}/docs\tdocumenti\n`);
const agentiSenzaNote = join(tmp, 'agenti-docs.tsv');
writeFileSync(agentiSenzaNote, `${repo}/docs\tdocumenti\n`);

const env = { ...process.env, MR_INDICE_DIR: dirIndice, MR_AGENTI_TSV: agenti, MR_USO_DIR: uso, MR_CASELLA: 'prova' };
delete env.MR_LOG;
const trova = (args, e = {}) => {
  const r = spawnSync(process.execPath, [MR, 'trova', ...args, '--senza-rinnovo'], { cwd: tmp, encoding: 'utf-8', env: { ...env, MR_LOG: '0', ...e } });
  return { code: r.status, out: (r.stdout || '').replace(/\n$/, ''), err: r.stderr || '' };
};
const righe = (o) => o.split('\n');

test('default: al massimo 3 risultati in 5 righe, con percorso, type, stato e casella', () => {
  const r = trova(['rilascio']);
  assert(r.code === 0, r.err);
  const l = righe(r.out);
  assert(l.length === 4, r.out);
  assert(l[0] === '1. Rilascio 1 — app/docs/rilascio-1.md (runbook, vivo) · chi: documenti', l[0]);
  assert(l[3] === 'altri 4: mr trova rilascio --tutti', l[3]);
  const f = righe(trova(['rilascio', 'prova'], {}).out);
  assert(f.length <= 5 && f.filter((x) => /^\d\. /.test(x)).length === 3, f.join('\n'));
  assert(righe(trova(['zafferano']).out).length === 1, 'un solo doc: nessuna riga «altri»');
  assert(righe(trova(['rilascio', '--max', '1']).out).filter((x) => /^\d\. /.test(x)).length === 1, '--max');
});

test('default: frase presente solo nel testo, in forma corta con la riga; parziali segnalati', () => {
  const r = trova(['testo RISERVATO della riga']);
  assert(/^1\. Storia delle modifiche — app\/docs\/id\.md:4 \(runbook, vivo\) · chi: documenti$/.test(righe(r.out)[0]), r.out);
  const p = trova(['rilascio', 'inesistentissimo']);
  assert(/^⚠️ Risultati parziali/.test(p.out) && righe(p.out).length === 5, p.out);
});

test('--tutti: il formato lungo di prima', () => {
  const r = trova(['rilascio', '--tutti']);
  assert(/^# Trova «rilascio» — 7 di 7 /.test(r.out), r.out);
  assert(r.out.includes(`   ${join(repo, 'docs/rilascio-7.md')}`) && r.out.includes('## Nel testo dei doc') && r.out.includes('owner proprietario'), r.out);
  assert(!r.out.includes('· chi:'), 'la casella non entra nel formato lungo');
});

test('casella: prefisso più lungo, la prima se sono più di una, poi owner, poi «?»', () => {
  assert(/chi: fondo$/.test(trova(['zafferano']).out), trova(['zafferano']).out);
  assert(/chi: sotto$/.test(trova(['zenzero']).out), 'più caselle');
  assert(/chi: radice$/.test(trova(['curcuma']).out), 'radice');
  assert(/chi: proprietario$/.test(trova(['curcuma'], { MR_AGENTI_TSV: agentiSenzaNote }).out), 'owner');
  assert(/chi: \?$/.test(trova(['cardamomo'], { MR_AGENTI_TSV: agentiSenzaNote }).out), '?');
  assert(/chi: proprietario$/.test(trova(['curcuma'], { MR_AGENTI_TSV: join(tmp, 'manca') }).out), 'file assente');
  assert(casellaDi({ percorso: '/x/appendice/a.md' }, [{ cartella: '/x/app', casella: 'no' }]) === '?', 'prefisso di cartella intera');
  // radice di GL: l'owner del doc vale più della casella assegnata alla radice
  process.env.MR_GL_ROOT = '/gl';
  const rad = [{ cartella: '/gl', casella: 'radice' }, { cartella: '/gl/sub', casella: 'sub' }];
  assert(casellaDi({ percorso: '/gl/doc/a.md', owner: 'arch' }, rad) === 'arch', 'radice + owner: owner');
  assert(casellaDi({ percorso: '/gl/doc/a.md' }, rad) === 'radice', 'radice senza owner: casella della radice');
  assert(casellaDi({ percorso: '/gl/sub/a.md', owner: 'arch' }, rad) === 'sub', 'prefisso specifico: vince sull owner');
  delete process.env.MR_GL_ROOT;
  // cartella condivisa: l'owner che è una delle caselle della cartella vale più della prima casella
  const cond = [{ cartella: '/r/medx', casella: 'prima', tutte: ['prima', 'seconda', 'terza'] }];
  assert(casellaDi({ percorso: '/r/medx/doc/a.md', owner: 'terza' }, cond) === 'terza', 'owner tra le caselle: owner');
  assert(casellaDi({ percorso: '/r/medx/doc/a.md', owner: 'esterno' }, cond) === 'prima', 'owner non tra le caselle: prima casella');
  assert(casellaDi({ percorso: '/r/medx/doc/a.md' }, cond) === 'prima', 'senza owner: prima casella');
  const c = leggiCaselle(agenti);
  assert(c.length === 5 && leggiCaselle(join(tmp, 'manca')).length === 0, String(c.length));
});

test('id: path:riga, titolo e casella, mai il testo della riga', () => {
  for (const [q, riga] of [['#207', 4], ['app#88', 4], [SHA.slice(0, 7), 4], [SHA, 4], ['CU-86cab12cd', 5], ['86cab12cd', 5], ['124a917abcd', 5], ['wf-123', 6]]) {
    const r = trova([q]);
    assert(r.out === `app/docs/id.md:${riga} — Storia delle modifiche · chi: documenti`, `${q}: ${r.out}`);
  }
  assert(!/RISERVATO/.test(trova(['#207', '--tutti']).out), 'testo della riga stampato');
  assert(trova(['la', 'PR', '#207?']).out.startsWith('app/docs/id.md:4'), 'id in una frase');
});

test('id: al massimo 5 righe e «altri N»; --tutti li dà tutti', () => {
  const l = righe(trova(['#555']).out);
  assert(l.length === 6 && l[5] === "altri 2: mr trova '#555' --tutti", l.join('\n'));
  assert(righe(trova(['#555', '--tutti']).out).length === 7, 'tutti');
});

test('id assente: messaggio fisso', () => {
  assert(trova(['#999999']).out === 'nessun doc contiene #999999 (la posta si cerca con --posta)', trova(['#999999']).out);
});

test('falsi id: date, versioni, parole con cifre, anni, numeri, file con cifre', () => {
  const falsi = ['2026-12-27', '27/12', 'z47', '0.6.0-z47', 'v0.6', 'mp3', 'h264', 'utf8', 'utf-8', 'utf-16', 'base64', 'sha256', 'sha-256', 'iso-8601', '2026', '12345', '1234567', '20261227', 'hof-mr-1', 'hof-mr-1.md', 'deadbeef', 'facciata', 'learnworlds', 'proxy-v2', 'C#'];
  for (const q of falsi) assert(riconosciId(q) === null, `id falso: ${q}`);
  for (const q of ['#1', 'repo#12', 'a1b2c3d', '86cab12cd', '124a917abcd', 'CU-86cab12cd', 'wf-123']) assert(riconosciId(q), `id non riconosciuto: ${q}`);
  for (const q of ['2026-12-27', '27/12', 'z47', 'v0.6', 'sha256', 'hof-mr-1']) {
    const o = trova([q]).out;
    assert(!/nessun doc contiene|^app\/.*:\d+ —/m.test(o), `${q} cercato come id: ${o}`);
  }
});

test('--parole: tutto come parole', () => {
  const o = trova(['#999999', '--parole']).out;
  assert(!/nessun doc contiene #/.test(o) && /^Nessun doc/.test(o), o);
  assert(/^# Trova «#207»/.test(trova(['#207', '--parole', '--tutti']).out), 'parole e tutti');
});

test('--json: casella su ogni risultato; per id, i doc stanno in testo.risultati', () => {
  const j = JSON.parse(trova(['rilascio', '--json']).out);
  assert(j.risultati.length === 7 && j.risultati.every((v) => v.casella === 'documenti'), JSON.stringify(j.risultati[0]));
  assert(j.testo.risultati.every((v) => v.casella === 'documenti') && !('percorsi' in j.testo) && !('trovatiTutti' in j) && !('per_id' in j), 'campi');
  const i = JSON.parse(trova(['#207', '--json']).out);
  assert(i.per_id[0] === '#207' && i.testo.risultati[0].riga === 4 && i.testo.risultati[0].casella === 'documenti' && !i.risultati.length, JSON.stringify(i));
});

test('log d\'uso: trova-vuota solo senza risultati, mai le parole; uso --log dà la quota', () => {
  const e = { MR_LOG: '1' };
  trova(['rilascio'], e);
  trova(['#207'], e);
  trova(['#999999'], e);
  trova(['parolachenonesiste'], e);
  const f = `${new Date().toISOString().slice(0, 7)}.tsv`;
  const t = readFileSync(join(uso, f), 'utf-8');
  assert(/\ttrova\tprova\t4\n/.test(t) && /\ttrova-vuota\tprova\t2\n/.test(t), t);
  assert(!/rilascio|999999|207|inesist|parolache/.test(t), t);
  const r = spawnSync(process.execPath, [join(here, 'uso.mjs'), '--log'], { encoding: 'utf-8', env });
  assert(/Totale invocazioni: 4\n/.test(r.stdout) && /Ricerche `trova` vuote: 2 su 4 \(50%/.test(r.stdout) && !/\| trova-vuota \|/.test(r.stdout), r.stdout);
});

test('uso.mjs legge l\'output corto e quello per id (percorsi e vuote)', () => {
  const a = esitoTrova(trova(['rilascio']).out);
  assert(a.risultati === 3 && a.percorsi[0] === 'app/docs/rilascio-1.md', JSON.stringify(a));
  const b = esitoTrova(trova(['#207']).out);
  assert(b.risultati === 1 && b.percorsi[0] === 'app/docs/id.md', JSON.stringify(b));
  assert(esitoTrova(trova(['#999999']).out).risultati === 0 && esitoTrova(trova(['parolachenonesiste']).out).risultati === 0, 'vuote');
});

rmSync(tmp, { recursive: true, force: true });
test('z51: repo#N vale anche come «#N», «PR N» o «repo #N» se il nome del repo sta nello stesso testo', () => {
  const x = riconosciId('fintorepo#993');
  for (const t of ['la PR #993 di fintorepo', 'Fintorepo #993 mergiata', 'PR 993 in fintorepo', 'fintorepo#993']) assert(idNelTesto(x, t), `non trovato: ${t}`);
  for (const t of ['#993 di altrorepo', 'fintorepo #9931', 'fintorepox #993']) assert(!idNelTesto(x, t), `trovato per sbaglio: ${t}`);
  assert(idNellaRiga(x, 'vedi #993') && !idNellaRiga(x, 'vedi #9931'), 'riga');
  assert(!riconosciId('#993').reN, '#N nudo resta com era');
});

const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} test passati\n`);
process.exit(ok === results.length ? 0 : 1);
