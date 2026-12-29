#!/usr/bin/env node
/**
 * test-contratto.mjs — il contratto della riga di comando con chi chiama MR da programma (0.6-z55):
 * campo `formato` in ogni uscita JSON, codici di uscita 0/1/2/3, `--max-righe`, `--timeout`.
 * Invocazione: node tools/mr/test-contratto.mjs   (exit 0 = tutti pass)
 * Repo, indice, posta e log d'uso finti, in una cartella temporanea; nomi finti.
 */
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toTsv } from './lib/indicedoc.mjs';
import { FORMATO, tagliaElenchi, limitaUscita } from './lib/contratto.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const MR = join(here, 'mr.mjs');
const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log(`  ✅ ${name}`); } catch (err) { results.push(false); console.log(`  ❌ ${name}\n     ${err.message}`); }
}
function assert(c, m) { if (!c) throw new Error(m); }

console.log('\ntest-contratto.mjs\n');

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mr-contratto-')));
const scrivi = (p, t) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, t); };
const git = (root, ...a) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf-8' });

// --- repo finto: codice, un doc che lo cita, un doc con un nome che non esiste
const repo = join(tmp, 'app');
mkdirSync(repo);
git(repo, 'init', '-q', '-b', 'main');
scrivi(join(repo, 'src/calc.ts'), 'export const LIMITE_MASSIMO = 10;\n');
scrivi(join(repo, 'docs/calc.md'), '# Calcolo\n\n## Limite\n\nIl file `src/calc.ts` fissa il tetto in `LIMITE_MASSIMO`.\n');
scrivi(join(repo, 'docs/rotto.md'), '# Rotto\n\n## Nomi\n\nLa funzione `funzioneCheNonEsiste` e il file `src/manca.ts`.\n');
for (let i = 1; i <= 6; i++) scrivi(join(repo, `docs/molti-${i}.md`), `# Molti ${i}\n\n## Tetto\n\n\`src/calc.ts\` e \`LIMITE_MASSIMO\`.\n`);
git(repo, 'add', '-A');
git(repo, 'commit', '-q', '-m', 'inizio');
scrivi(join(repo, 'src/calc.ts'), 'export const TETTO_MASSIMO = 10;\n');
git(repo, 'add', '-A');
git(repo, 'commit', '-q', '-m', 'rinomina');
const sha = git(repo, 'rev-parse', 'HEAD').trim();

// --- indice finto per trova: 8 doc con la stessa parola
const dirIndice = join(tmp, 'indice');
mkdirSync(dirIndice);
const voci = [];
for (let i = 1; i <= 8; i++) voci.push({ id: `app/m${i}`, titolo: `Mandorla ${i}`, type: 'reference', owner: 'prova', status: 'active', last_updated: '2026-01-01', percorso: join(repo, `docs/molti-${Math.min(i, 6)}.md`), riassunto: 'mandorla', stato: 'vivo', workspace: 'app', repo: 'app' });
writeFileSync(join(dirIndice, 'INDICE_DOC.tsv'), toTsv(voci));

// --- posta finta
const posta = join(tmp, '_posta');
scrivi(join(posta, 'alfa', 'nuovi', '20261201-090000_beta_oggetto-a1b2.md'), '# Oggetto\n\nparla del melograno\n');
const sessioni = join(tmp, 'sessioni.tsv');
scrivi(sessioni, '# casella\tid\nalfa\tlocal_1\nbeta\tlocal_2\n');
const uso = join(tmp, 'uso');

// configurazione finta con la ricerca accesa sulla posta di prova (z57, docs/configurazione.md)
writeFileSync(join(tmp, 'config.json'), JSON.stringify({ formato: 1, posta: { ricerca: true, escluse: [], storia: [{ si: true, data: '2026-12-29', cartella: posta }] } }));
const base = { ...process.env, MR_CONFIG: join(tmp, 'config.json'), MR_INDICE_DIR: dirIndice, MR_AGENTI_TSV: join(tmp, 'nessuno.tsv'), MR_REGISTRO_TSV: join(tmp, 'nessuno.tsv'), MR_POSTA_DIR: posta, MR_SESSIONI_TSV: sessioni, MR_LOG: '0' };
delete base.MR_PROVA_GUASTO;
delete base.MR_PROVA_LENTO;
const mr = (args, e = {}) => {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [MR, ...args], { cwd: repo, encoding: 'utf-8', env: { ...base, ...e } });
  return { code: r.status, out: (r.stdout || '').replace(/\n$/, ''), err: r.stderr || '', ms: Date.now() - t0 };
};
const json = (r) => { try { return JSON.parse(r.out); } catch { throw new Error(`non è JSON (exit ${r.code}): ${r.out.slice(0, 200)} ${r.err.slice(0, 200)}`); } };

// i comandi che l'harness usa, più gli altri in sola lettura
const COMANDI = {
  claims: ['claims', 'docs/calc.md', '--json'],
  scan: ['scan', 'docs/calc.md', '--json'],
  impact: ['impact', sha, '--json'],
  'impact --riga': ['impact', sha, '--riga', '--json'],
  trova: ['trova', 'mandorla', '--senza-rinnovo', '--json'],
  'trova --posta': ['trova', 'melograno', '--posta', '--json'],
  vivi: ['vivi', '--json'],
  env: ['env', '--json'],
  stato: ['stato', '--json'],
  coverage: ['coverage', '--json'],
  date: ['date', 'docs/calc.md', '--json'],
};
const conCasella = (k) => (k === 'trova --posta' ? { MR_CASELLA: 'alfa' } : {});

// --- formato
test(`formato: ogni uscita --json ha «formato»: ${FORMATO} in testa (${Object.keys(COMANDI).length} comandi)`, () => {
  for (const [k, args] of Object.entries(COMANDI)) {
    const r = mr(args, conCasella(k));
    assert(r.code === 0, `${k}: exit ${r.code} ${r.err}`);
    const j = json(r);
    assert(Object.keys(j)[0] === 'formato' && j.formato === FORMATO, `${k}: ${Object.keys(j).slice(0, 3)}`);
  }
});
test('formato: le uscite testo non cambiano (nessun «formato»)', () => {
  for (const [k, args] of Object.entries(COMANDI)) {
    const r = mr(args.filter((a) => a !== '--json'), conCasella(k));
    assert(r.code === 0 && !/"formato"/.test(r.out), `${k}: exit ${r.code}`);
  }
});

// --- codici di uscita
test('exit 0: niente da dire (trova senza risultati, impact --riga senza riga)', () => {
  const t = mr(['trova', 'nessunaparolacosì', '--senza-rinnovo', '--json']);
  assert(t.code === 0 && json(t).risultati.length === 0 && !json(t).troncato && !json(t).errore, t.out);
  const r = mr(['impact', 'HEAD~1', '--riga']);
  assert(r.code === 0 && r.out === '' && r.err === '', `«${r.out}» «${r.err}»`);
});
test('exit 1: solo con --fail e un segnale', () => {
  assert(mr(['claims', 'docs/rotto.md']).code === 0, 'senza --fail');
  assert(mr(['claims', 'docs/rotto.md', '--fail']).code === 1, 'con --fail');
});
test('exit 2: comando scritto male (opzione, valore, path, commit, ricerca rifiutata)', () => {
  const casi = [
    ['comando', ['sbagliato']],
    ['--max-righe 0', ['trova', 'x', '--max-righe', '0']],
    ['--timeout abc', ['trova', 'x', '--timeout', 'abc']],
    ['--timeout oltre 10 minuti', ['trova', 'x', '--timeout', '600001']],
    ['--timeout con --write', ['indice', '--write', '--timeout', '1000']],
    ['path', ['claims', 'docs/non-esiste.md', '--json']],
    ['--rev', ['claims', 'docs/calc.md', '--rev', 'nonesiste', '--json']],
    ['commit con --riga --json', ['impact', 'nonesiste', '--riga', '--json']],
    ['posta con un indirizzo', ['trova', 'qualcuno@example.invalid', '--posta', '--json']],
  ];
  for (const [nome, args] of casi) {
    const r = mr(args, { MR_CASELLA: 'alfa' });
    assert(r.code === 2 && r.err.length > 0 && !/interno/.test(r.err), `${nome}: exit ${r.code} «${r.err.slice(0, 120)}»`);
  }
});
test('exit 3: guasto interno; con --json anche un JSON con «errore» e «formato», senza --json solo stderr', () => {
  for (const [k, args] of Object.entries(COMANDI)) {
    const guasto = k === 'trova --posta' ? 'trova' : k;
    const r = mr(args, { MR_PROVA_GUASTO: guasto, ...conCasella(k) });
    assert(r.code === 3, `${k}: exit ${r.code}`);
    const j = json(r);
    assert(j.formato === FORMATO && j.errore === 'guasto interno di MR' && /errore interno di MR/.test(r.err), `${k}: ${r.out}`);
  }
  const t = mr(['trova', 'mandorla', '--senza-rinnovo'], { MR_PROVA_GUASTO: 'trova' });
  assert(t.code === 3 && t.out === '' && /errore interno di MR: guasto simulato/.test(t.err), `«${t.out}» «${t.err}»`);
});
test('exit 3: guasto vero, indice con l\'intestazione rotta', () => {
  const rotto = join(tmp, 'indice-rotto');
  scrivi(join(rotto, 'INDICE_DOC.tsv'), 'colonna\taltra\nx\ty\n');
  const r = mr(['trova', 'mandorla', '--senza-rinnovo', '--json'], { MR_INDICE_DIR: rotto });
  assert(r.code === 3 && json(r).errore === 'guasto interno di MR', `exit ${r.code} ${r.out}`);
});
test('impact --riga senza --json: un guasto resta silenzioso con exit 0 (hook)', () => {
  const r = mr(['impact', sha, '--riga'], { MR_PROVA_GUASTO: 'impact --riga' });
  assert(r.code === 0 && r.out === '' && r.err === '', `exit ${r.code} «${r.out}» «${r.err}»`);
});

// --- --max-righe
test('--max-righe, JSON: nessun elenco oltre n voci; troncato, mancanti, motivo', () => {
  const tutti = json(mr(['trova', 'mandorla', '--senza-rinnovo', '--tutti', '--json']));
  const r = mr(['trova', 'mandorla', '--senza-rinnovo', '--tutti', '--json', '--max-righe', '2']);
  const j = json(r);
  assert(r.code === 0 && j.formato === FORMATO && j.risultati.length === 2 && j.troncato === true && j.motivo === 'max-righe', r.out.slice(0, 300));
  assert(j.mancanti >= tutti.risultati.length - 2, `mancanti ${j.mancanti}`);
  const imp = json(mr(['impact', sha, '--json', '--max-righe', '1']));
  assert(imp.items.length === 1 && imp.troncato === true && imp.mancanti > 0, JSON.stringify(imp).slice(0, 200));
});
test('--max-righe, testo: al massimo n righe, l\'ultima dice quante mancano', () => {
  const r = mr(['impact', sha, '--max-righe', '4']);
  const righe = r.out.split('\n');
  assert(r.code === 0 && righe.length === 4 && /^… altre \d+ righe tagliate \(--max-righe 4\)$/.test(righe[3]), r.out);
});
test('--max-righe sopra la lunghezza: uscita identica a senza', () => {
  for (const args of [COMANDI.trova, COMANDI.impact, ['impact', sha], ['trova', 'mandorla', '--senza-rinnovo'], ['impact', sha, '--riga']]) {
    const a = mr(args);
    const b = mr([...args, '--max-righe', '99999']);
    assert(a.out === b.out && a.code === b.code, args.join(' '));
  }
});
test('tagliaElenchi e limitaUscita: a qualunque profondità; JSON non valido resta com\'è', () => {
  const { valore, tolte } = tagliaElenchi({ a: [1, 2, 3], b: { c: [[1, 2, 3], 4, 5] } }, 2);
  assert(JSON.stringify(valore) === '{"a":[1,2],"b":{"c":[[1,2],4]}}' && tolte === 3, JSON.stringify(valore) + tolte);
  assert(limitaUscita('non json', 1, true) === 'non json', 'testo');
  assert(limitaUscita('a\nb', 2, false) === 'a\nb', 'entro il tetto');
});

// --- --timeout
test('--timeout scaduto, JSON: exit 0, troncato, mancanti null, motivo timeout; si ferma in tempo', () => {
  const r = mr([...COMANDI.trova, '--timeout', '300'], { MR_PROVA_LENTO: '20000' });
  const j = json(r);
  assert(r.code === 0 && j.formato === FORMATO && j.troncato === true && j.mancanti === null && j.motivo === 'timeout' && j.command === 'trova', r.out);
  assert(r.ms < 10000, `${r.ms} ms`);
});
test('--timeout scaduto, testo: una riga; impact --riga senza --json: niente', () => {
  const t = mr(['trova', 'mandorla', '--senza-rinnovo', '--timeout', '300'], { MR_PROVA_LENTO: '20000' });
  assert(t.code === 0 && t.out === 'MR: tempo scaduto dopo 300 ms (--timeout), nessun risultato.', t.out);
  const r = mr(['impact', sha, '--riga', '--timeout', '300'], { MR_PROVA_LENTO: '20000' });
  assert(r.code === 0 && r.out === '' && r.err === '', `«${r.out}»`);
  const j = json(mr(['impact', sha, '--riga', '--json', '--timeout', '300'], { MR_PROVA_LENTO: '20000' }));
  assert(j.command === 'impact --riga' && j.troncato === true, JSON.stringify(j));
});
test('--timeout non scaduto: uscita ed exit come senza; errori e guasti passano dal figlio', () => {
  for (const args of [COMANDI.trova, ['impact', sha], ['claims', 'docs/rotto.md', '--fail']]) {
    const a = mr(args);
    const b = mr([...args, '--timeout', '60000']);
    assert(a.out === b.out && a.code === b.code, `${args.join(' ')}: ${a.code}/${b.code}`);
  }
  assert(mr(['claims', 'docs/non-esiste.md', '--timeout', '60000']).code === 2, 'errore d\'uso');
  const g = mr([...COMANDI.trova, '--timeout', '60000'], { MR_PROVA_GUASTO: 'trova' });
  assert(g.code === 3 && json(g).errore, `guasto: exit ${g.code}`);
});
test('--timeout e --max-righe insieme', () => {
  const j = json(mr(['trova', 'mandorla', '--senza-rinnovo', '--tutti', '--json', '--max-righe', '1', '--timeout', '60000']));
  assert(j.risultati.length === 1 && j.troncato === true && j.motivo === 'max-righe', JSON.stringify(j).slice(0, 200));
});

// --- i quattro stati si distinguono
test('niente da dire, MR rotto, MR lento, comando scritto male: quattro risposte diverse', () => {
  const niente = mr(['trova', 'nessunaparolacosì', '--senza-rinnovo', '--json']);
  const rotto = mr(COMANDI.trova, { MR_PROVA_GUASTO: 'trova' });
  const lento = mr([...COMANDI.trova, '--timeout', '300'], { MR_PROVA_LENTO: '20000' });
  const male = mr(['trova', '--max-righe', 'tante']);
  const firma = (r) => { let j = null; try { j = JSON.parse(r.out); } catch { /* testo */ } return `${r.code}|${j?.errore ? 'errore' : ''}|${j?.troncato ? j.motivo : ''}`; };
  const f = [niente, rotto, lento, male].map(firma);
  assert(new Set(f).size === 4 && f[0] === '0||' && f[1] === '3|errore|' && f[2] === '0||timeout' && f[3].startsWith('2|'), f.join(' · '));
});

// --- log d'uso
test('log d\'uso: con --timeout conta una volta sola (il figlio)', () => {
  const r = mr([...COMANDI.trova, '--timeout', '60000'], { MR_LOG: '1', MR_USO_DIR: uso, MR_CASELLA: 'prova' });
  assert(r.code === 0, r.err);
  const f = readdirSync(uso).filter((x) => x.endsWith('.tsv'));
  const righe = f.flatMap((x) => readFileSync(join(uso, x), 'utf-8').split('\n')).filter((l) => /\ttrova\t/.test(l));
  assert(righe.length === 1 && righe[0].endsWith('\t1'), righe.join(' / '));
});

// --- errori più chiari (sprint del 27-28/12)
test('--timeout: un MR_FIGLIO_TIMEOUT rimasto nell\'ambiente non spegne il tempo massimo', () => {
  const j = json(mr([...COMANDI.trova, '--timeout', '300'], { MR_PROVA_LENTO: '20000', MR_FIGLIO_TIMEOUT: '1' }));
  assert(j.troncato === true && j.motivo === 'timeout', JSON.stringify(j));
});
const fermaDaFuori = (args, e = {}) => new Promise((ok) => {
  const p = spawn(process.execPath, [MR, ...args], { cwd: repo, env: { ...base, MR_PROVA_LENTO: '20000', ...e } });
  let out = '';
  let err = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { err += d; });
  p.on('close', (code) => ok({ code, out: out.replace(/\n$/, ''), err }));
  // il figlio parte dopo qualche decina di ms: lo cerco tra i figli del padre e lo uccido
  const t0 = Date.now();
  const cerca = setInterval(() => {
    let figli = '';
    try { figli = execFileSync('pgrep', ['-P', String(p.pid)], { encoding: 'utf-8' }).trim(); } catch { /* non ancora */ }
    if (figli || Date.now() - t0 > 5000) {
      clearInterval(cerca);
      for (const pid of figli.split('\n').filter(Boolean)) process.kill(Number(pid), 'SIGKILL');
    }
  }, 50);
});
const ucciso = await fermaDaFuori([...COMANDI.trova, '--timeout', '60000']);
const uccisoTesto = await fermaDaFuori(['trova', 'mandorla', '--senza-rinnovo', '--timeout', '60000']);
const uccisoRiga = await fermaDaFuori(['impact', sha, '--riga', '--timeout', '60000']);
test('--timeout: un figlio fermato da fuori è un guasto (3), non un «timeout»', () => {
  const j = json(ucciso);
  assert(ucciso.code === 3 && j.errore === 'guasto interno di MR' && !j.troncato && /fermato da fuori \(SIGKILL\)/.test(ucciso.err), `exit ${ucciso.code} ${ucciso.out} ${ucciso.err}`);
  assert(uccisoTesto.code === 3 && uccisoTesto.out === '' && /fermato da fuori/.test(uccisoTesto.err), `testo: exit ${uccisoTesto.code}`);
  assert(uccisoRiga.code === 0 && uccisoRiga.out === '' && uccisoRiga.err === '', `riga: exit ${uccisoRiga.code} «${uccisoRiga.err}»`);
});
test('--timeout: un figlio che muore per un segnale passa avanti il suo stderr', () => {
  // il figlio si uccide da sé con SIGABRT dopo aver scritto su stderr (MR_PROVA_SEGNALE, solo test)
  const r = mr([...COMANDI.trova, '--timeout', '60000'], { MR_PROVA_SEGNALE: 'SIGABRT' });
  assert(r.code === 3 && /diagnosi di prova/.test(r.err) && /fermato da fuori \(SIGABRT\)/.test(r.err) && json(r).errore, `exit ${r.code} ${r.err}`);
});
test('indice dei doc mancante: con --senza-rinnovo exit 2 e il rimedio', () => {
  const vuota = join(tmp, 'indice-vuoto');
  mkdirSync(vuota, { recursive: true });
  const r = mr(['trova', 'mandorla', '--senza-rinnovo'], { MR_INDICE_DIR: vuota });
  assert(r.code === 2 && /indice dei doc non trovato .* --senza-rinnovo: togli l'opzione o lancia `mr indice --write`/.test(r.err), `exit ${r.code} ${r.err}`);
});
test('indice dei doc mancante senza l\'elenco dei workspace: exit 2 e il rimedio', () => {
  const vuota = join(tmp, 'indice-vuoto-2');
  mkdirSync(vuota, { recursive: true });
  const r = mr(['trova', 'mandorla'], { MR_INDICE_DIR: vuota, MR_INDICE_ARCH: join(tmp, 'elenco-che-non-esiste.md') });
  assert(r.code === 2 && /non si può rigenerare: manca l'elenco dei workspace/.test(r.err), `exit ${r.code} ${r.err}`);
});
test('indice dei doc mancante e rigenerazione fallita: guasto (3) che dice cosa è successo', () => {
  const elenco = join(tmp, 'elenco.md');
  scrivi(elenco, ['| slug | gruppo | path | note |', '|---|---|---|---|', `| \`app\` | software | \`${repo}\` | — |`, ''].join('\n'));
  const nonCartella = join(tmp, 'indice-file');
  scrivi(nonCartella, 'un file, non una cartella\n');
  const r = mr(['trova', 'mandorla', '--json'], { MR_INDICE_DIR: nonCartella, MR_INDICE_ARCH: elenco });
  assert(r.code === 3 && json(r).errore === 'guasto interno di MR' && /indice dei doc non trovato .* e rigenerazione automatica fallita: /.test(r.err), `exit ${r.code} ${r.err}`);
});
test('indice della posta mancante: --senza-rinnovo → 2; rigenerazione fallita → 3', () => {
  const vuota = join(tmp, 'indice-vuoto-3');
  mkdirSync(vuota, { recursive: true });
  const a = mr(['trova', 'melograno', '--posta', '--senza-rinnovo'], { MR_CASELLA: 'alfa', MR_INDICE_DIR: vuota });
  assert(a.code === 2 && /indice della posta non trovato .* --senza-rinnovo/.test(a.err), `exit ${a.code} ${a.err}`);
  const nonCartella = join(tmp, 'indice-file');
  const b = mr(['trova', 'melograno', '--posta'], { MR_CASELLA: 'alfa', MR_INDICE_DIR: nonCartella });
  assert(b.code === 3 && /indice della posta non trovato .* e rigenerazione automatica fallita: /.test(b.err), `exit ${b.code} ${b.err}`);
});

test('nessun file scritto nel repo', () => {
  assert(git(repo, 'status', '--porcelain', '--untracked-files=all') === '', git(repo, 'status', '--porcelain'));
  assert(existsSync(posta), 'posta');
});

rmSync(tmp, { recursive: true, force: true });
const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} pass`);
process.exit(ok === results.length ? 0 : 1);
