#!/usr/bin/env node
/**
 * test-trova-posta.mjs — `mr trova --posta` e `_out/` nell'indice dei doc (0.6-z50).
 * Invocazione: node tools/mr/test-trova-posta.mjs   (exit 0 = tutti pass)
 * Solo messaggi, nomi e caselle finti, in una cartella temporanea (MR_POSTA_DIR, MR_INDICE_DIR,
 * MR_SESSIONI_TSV, MR_USO_DIR): mai la posta, l'indice o il log veri.
 */
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, statSync, realpathSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { partiNome, queryRifiutata, costruisciIndicePosta } from './lib/posta.mjs';
import { fromTsv } from './lib/indicedoc.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const MR = join(here, 'mr.mjs');
const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log(`  ✅ ${name}`); } catch (err) { results.push(false); console.log(`  ❌ ${name}\n     ${err.message}`); }
}
function assert(c, m) { if (!c) throw new Error(m); }
function write(p, t) { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, t); }

console.log('\ntest-trova-posta.mjs\n');

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mr-posta-')));
const posta = join(tmp, '_posta');
const dirIndice = join(tmp, 'indice');
const uso = join(tmp, 'uso');
const sessioni = join(tmp, 'sessioni.tsv');
write(sessioni, '# casella\tid\nalfa\tlocal_1\nbeta\tlocal_2\ngamma\tlocal_3\n');

// oggetti finti con un nome finto: non devono mai comparire né nell'indice né nell'output
const OGG = 'richiesta-di-Zebedeo-Quarzini';
// la casella esclusa come destinataria (nella copia pubblica è sostituita, con il codice)
const G = 'maintainer';
const msg = (casella, cartella, ts, da, ogg, hash, corpo) => write(join(posta, casella, cartella, `${ts}_${da}_${ogg}${hash ? `-${hash}` : ''}.md`), corpo);
msg('alfa', 'nuovi', '20261201-090000', 'beta', OGG, 'a1b2', '# Oggetto\n\nprima riga\nparla di Zebedeo Quarzini e del melograno\n');
msg('beta', 'letti', '20261202-100000', 'alfa', 'risposta', 'c3d4', '# Risposta\n\nil melograno è pronto\naltro\n');
msg('gamma', 'letti', '20261203-110000', 'beta', 'altro-tema', 'e5f6', '# Altro\n\nmelograno anche qui, task 86cab12cd e #207\n');
msg('gamma', 'nuovi', '20261204-120000', 'beta', 'vecchio-formato', '', '# Vecchio\n\nmelograno senza hash\n');
msg('gamma', 'nuovi', '20261204-120000', 'beta', 'vecchio-secondo', '', '# Vecchio 2\n\nsolo il secondo: tamarindo\n');
for (let i = 0; i < 8; i++) msg('gamma', 'letti', `2026110${i + 1}-080000`, 'beta', `serie-${i}`, `0${i}aa`, '# Serie\n\nmirtillo in serie\n');
// esclusi
write(join(posta, 'alfa', 'allegati', 'x.md'), 'melograno allegato\n');
write(join(posta, 'alfa', 'hof-archivio', '2026-12.md'), 'melograno archivio\n');
write(join(posta, 'alfa', 'sciolto.md'), 'melograno sciolto\n');
write(join(posta, '_diario', '2026-12-01.tsv'), 'melograno diario\n');
write(join(posta, '_diario', 'nota.md'), 'melograno diario\n');
msg(G, 'nuovi', '20261205-130000', 'alfa', 'per-g', 'aaaa', 'melograno per g\n');
msg('alfa', 'nuovi', '20261206-140000', G, 'da-g', 'bbbb', 'melograno da g\n');
msg('alfa', 'letti', '20261207-150000', 'beta', 'nota-iud', 'cccc', 'melograno iud\n');
msg('alfa', 'letti', '20261207-160000', 'beta', 'si-chiude-il-giudizio', 'dddd', 'melagrana chiusa\n');
write(join(posta, 'alfa', 'letti', '20261208-160000_beta_testo-dddd.txt'), 'melograno non md\n');

// repo finto con _out/ per l'indice dei doc
const ws = join(tmp, 'ws', 'arch');
write(join(ws, 'README.md'), '# Arch\n\nindice\n');
write(join(ws, '_out', 'report-ciclamino.md'), '# Report\n\nIl ciclamino Sensibile Testo\n');
write(join(ws, '_out', 'piattaforme-interne', 'cartella-riservata', 'x.md'), '# CD\n\nciclamino carta\n');
write(join(ws, '_out', 'giro', 'commenti', 'c.md'), '# C\n\nciclamino commenti\n');
write(join(ws, '_output', 'y.md'), '# Y\n\nciclamino output\n');
execFileSync('git', ['init', '-q', ws]);
execFileSync('git', ['-C', ws, 'add', '-A']);
execFileSync('git', ['-C', ws, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'doc']);
const indiceWs = join(tmp, 'indice-ws.md');
write(indiceWs, ['| slug | gruppo | path | note |', '|---|---|---|---|', `| \`arch\` | software | \`${ws}\` | — |`, ''].join('\n'));

// configurazione con la ricerca accesa: i test non dipendono da un ~/.mr/config.json vero (docs/configurazione.md)
write(join(tmp, 'config.json'), JSON.stringify({ formato: 1, posta: { ricerca: true, escluse: [G], storia: [{ si: true, data: '2026-12-29', cartella: posta }] } }));
const env = { ...process.env, MR_CONFIG: join(tmp, 'config.json'), MR_POSTA_DIR: posta, MR_INDICE_DIR: dirIndice, MR_SESSIONI_TSV: sessioni, MR_USO_DIR: uso, MR_INDICE_ARCH: indiceWs, MR_AGENTI_TSV: join(tmp, 'nessuno.tsv'), MR_LOG: '0' };
const mr = (args, e = {}) => {
  const r = spawnSync(process.execPath, [MR, ...args], { cwd: tmp, encoding: 'utf-8', env: { ...env, ...e } });
  return { code: r.status, out: (r.stdout || '').replace(/\n$/, ''), err: r.stderr || '' };
};
const tp = (args, casella = 'alfa', e = {}) => mr(['trova', ...args, '--posta'], { MR_CASELLA: casella, ...e });

test('partiNome: data, ora, mittente, hash; mai l\'oggetto', () => {
  const p = partiNome(`20261201-090000_beta_${OGG}-a1b2.md`);
  assert(JSON.stringify(p) === JSON.stringify({ data: '2026-12-01', ora: '09:00:00', mittente: 'beta', hash: 'a1b2' }), JSON.stringify(p));
  assert(partiNome('20261201-090000_beta_senza.md').hash === '' && partiNome('nota.md') === null, 'senza hash / non riconosciuto');
});

test('casella mancante o non valida → errore ed exit 2', () => {
  const a = mr(['trova', 'melograno', '--posta'], { MR_CASELLA: '' });
  assert(a.code === 2 && /serve MR_CASELLA/.test(a.err), a.err);
  const b = tp(['melograno'], 'delta');
  assert(b.code === 2 && /non è una casella di sessioni\.tsv/.test(b.err), b.err);
  const c = tp(['melograno'], 'MR-posta');
  assert(c.code === 2, 'il nome del repo non vale come casella');
  const d = tp(['melograno'], 'alfa', { MR_SESSIONI_TSV: join(tmp, 'manca.tsv') });
  assert(d.code === 2 && /non leggibile/.test(d.err), d.err);
});

test('indice della posta: solo casella, mittente, data, ora, hash, n, cartella; 600; niente oggetto', () => {
  const r = tp(['melograno']);
  assert(r.code === 0, r.err);
  const f = join(dirIndice, 'INDICE_POSTA.tsv');
  const t = readFileSync(f, 'utf-8');
  assert(t.split('\n')[0] === 'casella\tmittente\tdata\tora\thash\tn\tcartella', t.split('\n')[0]);
  assert((statSync(f).mode & 0o777) === 0o600, (statSync(f).mode & 0o777).toString(8));
  for (const x of ['Zebedeo', 'Quarzini', 'richiesta', 'risposta', 'altro-tema', 'serie-', '.md', posta]) assert(!t.includes(x), `nell'indice: ${x}`);
  assert(!r.out.includes('Zebedeo') && !r.out.includes('richiesta') && !r.out.includes(posta) && !r.out.includes('.md'), r.out);
});

test('esclusioni: allegati, hof-archivio, sciolti, _diario, casella G destinataria, iud, non .md', () => {
  const { voci, esclusi } = costruisciIndicePosta(posta);
  assert(!voci.some((v) => v.casella === G), 'G destinataria');
  assert(voci.some((v) => v.mittente === G), 'i messaggi mandati da G restano');
  assert(!voci.some((v) => v.casella.startsWith('_')), '_diario');
  for (const k of ['allegati/', 'hof-archivio/', 'file sciolti', 'cartelle _ (diario)', 'casella esclusa (destinataria)', 'iud', 'non .md']) assert(esclusi[k] >= 1, `${k}: ${JSON.stringify(esclusi)}`);
  assert(esclusi['iud'] === 1, 'iud solo come parola, non in chiude/giudizio: ' + JSON.stringify(esclusi));
  assert(voci.length === 15, `voci: ${voci.length}`); // più «si-chiude-il-giudizio», che non è iud
  const r = tp(['melograno', '--json']);
  const j = JSON.parse(r.out);
  assert(j.totale === 5, `5 messaggi col melograno (G mittente compreso), non ${j.totale}`);
});

test('messaggio proprio (ricevuto e mandato) con la riga; altrui senza riga e «chiedi alla casella»', () => {
  const r = tp(['melograno']);
  const l = r.out.split('\n');
  assert(l[0] === 'posta: 5 di 5 (propri: 3)', l[0]);
  assert(l.includes('alfa ← beta, 2026-12-01 09:00, a1b2, riga 4'), r.out);
  assert(l.includes('beta ← alfa, 2026-12-02 10:00, c3d4, riga 3'), r.out);
  assert(l.includes(`alfa ← ${G}, 2026-12-06 14:00, bbbb, riga 1`), r.out);
  assert(l.includes('gamma ← beta, 2026-12-03 11:00, e5f6 — non aprirlo: chiedi alla casella gamma'), r.out);
  assert(l.includes('gamma ← beta, 2026-12-04 12:00, senza hash — non aprirlo: chiedi alla casella gamma'), r.out);
  // prima i propri
  const primoAltrui = l.findIndex((x) => x.includes('non aprirlo'));
  assert(l.slice(primoAltrui).every((x) => x.includes('non aprirlo')), 'propri prima');
});

test('senza hash: il secondo file con stessa data e mittente si ritrova (numero d\'ordine)', () => {
  const j = JSON.parse(tp(['tamarindo', '--json'], 'gamma').out);
  assert(j.totale === 1 && j.risultati[0].riga === 3 && j.risultati[0].hash === '', JSON.stringify(j));
});

test('«5 di N» e --tutti fino a 20', () => {
  const r = tp(['mirtillo']);
  const l = r.out.split('\n');
  assert(l[0] === 'posta: 5 di 8 (propri: 0)' && l.filter((x) => x.includes('←')).length === 5, r.out);
  assert(l[l.length - 1] === 'altri 3: aggiungi --tutti (al massimo 20)', l[l.length - 1]);
  const t = tp(['mirtillo', '--tutti']);
  assert(t.out.split('\n')[0] === 'posta: 8 di 8 (propri: 0)', t.out);
});

test('query con email rifiutata; telefono, IBAN e CF a gruppi rifiutati; exit 2', () => {
  for (const q of [['zebedeo@example.com'], ['333', '123', '4567'], ['333.123.45.67'], ['+39', '02', '1234', '5678'], ['IT60', 'X054', '2811', '1010', '0000', '0123', '456'], ['QRZZBD80A01H501X'], ['qrz', 'zbd', '80a01', 'h501x']]) {
    const r = tp(q);
    assert(r.code === 2 && /rifiutata/.test(r.err), `${q.join(' ')}: ${r.code} ${r.err}`);
  }
  assert(queryRifiutata('melograno 2026-12-01') === null && queryRifiutata('#207') === null && queryRifiutata('86cab12cd') === null, 'falsi positivi');
});

test('nome e cognome finti: trovati (nessun limite sui nomi)', () => {
  const r = tp(['Zebedeo', 'Quarzini']);
  assert(r.code === 0 && r.out.split('\n')[1] === 'alfa ← beta, 2026-12-01 09:00, a1b2, riga 4', r.out);
  const b = tp(['zebedeo', 'quarzini'], 'gamma');
  assert(b.out.includes('non aprirlo: chiedi alla casella alfa') && !/riga/.test(b.out.split('\n')[1]), b.out);
});

test('id: task ClickUp e #207, alla lettera', () => {
  const a = JSON.parse(tp(['86cab12cd', '--json'], 'beta').out);
  assert(a.totale === 1 && a.risultati[0].proprio && a.risultati[0].riga === 3 && a.per_id[0] === '86cab12cd', JSON.stringify(a));
  const b = JSON.parse(tp(['#207', '--json'], 'beta').out);
  assert(b.totale === 1, JSON.stringify(b));
  assert(JSON.parse(tp(['#20', '--json'], 'beta').out).totale === 0, '#20 non è #207');
});

test('--json: stessi campi, nessun path, nome di file od oggetto', () => {
  const r = tp(['melograno', '--json']);
  assert(!r.out.includes(posta) && !r.out.includes(dirIndice) && !r.out.includes('.md') && !r.out.includes('richiesta'), r.out);
  const j = JSON.parse(r.out);
  const altrui = j.risultati.find((x) => !x.proprio);
  assert(altrui && altrui.riga === undefined && altrui.chiedi_a === altrui.casella, JSON.stringify(altrui));
  assert(Object.keys(j.risultati[0]).sort().join(',') === 'casella,data,hash,mittente,ora,proprio,riga', Object.keys(j.risultati[0]).join(','));
});

test('log d\'uso: trova, trova-posta e trova-vuota; mai le parole', () => {
  const e = { MR_LOG: '1' };
  tp(['melograno'], 'alfa', e);
  tp(['inesistentissimo'], 'alfa', e);
  const mese = new Date().toISOString().slice(0, 7);
  const t = readFileSync(join(uso, `${mese}.tsv`), 'utf-8');
  assert(/\ttrova-posta\talfa\t2\n/.test(t) && /\ttrova-vuota\talfa\t1\n/.test(t) && /\ttrova\talfa\t2\n/.test(t), t);
  assert(!t.includes('melograno') && !t.includes('inesistentissimo'), t);
});

test('senza --posta la posta non compare; --posta non si combina con i filtri dei doc', () => {
  const r = mr(['indice', '--indice', indiceWs, '--write']);
  assert(r.code === 0, r.err + r.out);
  const d = mr(['trova', 'melograno', '--json', '--senza-rinnovo'], { MR_CASELLA: 'alfa' });
  const j = JSON.parse(d.out);
  assert(!j.risultati.length && !j.testo.risultati.length, d.out);
  assert(!readFileSync(join(dirIndice, 'INDICE_DOC.tsv'), 'utf-8').includes('_posta'), 'posta nell\'indice dei doc');
  assert(tp(['melograno', '--owner', 'x']).code === 2, '--owner con --posta');
});

test('_out/ nell\'indice dei doc (titolo dal nome, senza riassunto); cartella-riservata, commenti/ e _output fuori', () => {
  const r = mr(['indice', '--indice', indiceWs, '--write']);
  assert(/_out\/: cartella-riservata 1/.test(r.out) && /_out\/: commenti\/ 1/.test(r.out) && /generati \(_output…\/\) 1/.test(r.out), r.out);
  const vs = fromTsv(readFileSync(join(dirIndice, 'INDICE_DOC.tsv'), 'utf-8'));
  const o = vs.find((v) => v.percorso.endsWith('_out/report-ciclamino.md'));
  assert(o && o.titolo === 'report-ciclamino' && o.riassunto === '' && o.stato === 'storico', JSON.stringify(o));
  assert(!vs.some((v) => /cartella-riservata|commenti|_output/.test(v.percorso)), 'esclusi nell\'indice');
  const t = mr(['trova', 'ciclamino', '--senza-rinnovo']);
  assert(t.out === '1. arch/_out/report-ciclamino.md (_out, storico) · chi: ?', t.out);
  const s = mr(['trova', 'sensibile', '--senza-rinnovo']);
  assert(s.out === '1. arch/_out/report-ciclamino.md:3 (_out, storico) · chi: ?', s.out);
  const l = mr(['trova', 'ciclamino', 'sensibile', '--tutti', '--senza-rinnovo']);
  assert(!/sezione|Sensibile Testo|\*\*/.test(l.out.split('\n').filter((x) => x.includes('_out/')).join('\n')), l.out);
});

test('R1 di special: sha interi e frasi con numeri ammessi; IBAN, telefono a gruppi e cifre larghe rifiutati', () => {
  for (const x of ['a94000756d4e9f677c7800994d0f0c0b326f39c5', '4bb3a00', 'del 27 dicembre intake clickup', 'sf26 verifica app-web orari', 'fase 22 hubspot respond'])
    assert(queryRifiutata(x) === null, `rifiutata: ${x}`);
  for (const x of ['DE89 3704 0044 0532 0130 00', '#3331234567', '333_1234567', '333,123,4567', '\uff13\uff13\uff13\uff11\uff12\uff13\uff14\uff15\uff16\uff17'])
    assert(queryRifiutata(x) !== null, `ammessa: ${x}`);
});

test('R2 di special: un messaggio spostato da nuovi/ a letti/ dopo la prima ricerca si ritrova subito', () => {
  msg('alfa', 'nuovi', '20261210-080000', 'beta', 'spostato', 'f00d', 'pompelmo rosa\n');
  const a = tp(['pompelmo']);
  assert(a.out.includes('alfa ← beta, 2026-12-10 08:00, f00d, riga 1'), a.out);
  mkdirSync(join(posta, 'alfa', 'letti'), { recursive: true });
  renameSync(join(posta, 'alfa', 'nuovi', '20261210-080000_beta_spostato-f00d.md'), join(posta, 'alfa', 'letti', '20261210-080000_beta_spostato-f00d.md'));
  const b = tp(['pompelmo']);
  assert(b.out.includes('alfa ← beta, 2026-12-10 08:00, f00d, riga 1'), b.out);
});

test('z51: IBAN tedesco senza spazi rifiutato; sha interi ancora ammessi', () => {
  assert(queryRifiutata('DE89370400440532013000') !== null, 'IBAN DE attaccato ammesso');
  assert(queryRifiutata('BE68539007547034') !== null, 'IBAN BE attaccato ammesso');
  for (const x of ['a94000756d4e9f677c7800994d0f0c0b326f39c5', '4bb3a00', 'deadbeef12']) assert(queryRifiutata(x) === null, `rifiutato: ${x}`);
});

test('z51: repo#N trova anche «#N» e «PR N» con il nome del repo nello stesso messaggio', () => {
  msg('alfa', 'letti', '20261211-090000', 'beta', 'pr', 'a993', 'intro\nla PR #993 di Fintorepo è pronta\n');
  msg('alfa', 'letti', '20261211-100000', 'beta', 'pr2', 'b993', 'PR 993 mergiata\nrepo Fintorepo\n');
  msg('alfa', 'letti', '20261211-110000', 'beta', 'altro', 'c993', 'la #993 di un altro repo\n');
  const r = tp(['Fintorepo#993']);
  assert(r.out.includes('alfa ← beta, 2026-12-11 09:00, a993, riga 2'), r.out);
  assert(r.out.includes('alfa ← beta, 2026-12-11 10:00, b993, riga 1'), r.out);
  assert(!r.out.includes('c993'), 'senza il nome del repo non vale: ' + r.out);
});

const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} pass`);
process.exit(ok === results.length ? 0 : 1);
