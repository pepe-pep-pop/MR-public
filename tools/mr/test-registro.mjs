#!/usr/bin/env node
/**
 * test-registro.mjs — di chi è il repo in `mr trova` e `mr impact`, e CLAUDE.md contro il registro
 * dei repo in `mr stato` (0.6-z54).
 * Invocazione: node tools/mr/test-registro.mjs   (exit 0 = tutti pass)
 * Registro, indice, agenti.tsv e log d'uso finti, in una cartella temporanea; nomi finti.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toTsv } from './lib/indicedoc.mjs';
import { leggiRegistro, normalizzaSlug, slugDaUrl, pubblicaClasse, chiPrincipale, campiIstruzioni, confrontaIstruzioni, notaTrova, notaImpact } from './lib/registro.mjs';
import { testoRiga, MAX_CARATTERI } from './lib/riga.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const MR = join(here, 'mr.mjs');
const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log(`  ✅ ${name}`); } catch (err) { results.push(false); console.log(`  ❌ ${name}\n     ${err.message}`); }
}
function assert(c, m) { if (!c) throw new Error(m); }

console.log('\ntest-registro.mjs\n');

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mr-registro-')));
const git = (root, ...args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf-8' });
const scrivi = (root, rel, testo) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), testo); };
const commit = (root, files, msg = 'x') => {
  for (const [rel, testo] of Object.entries(files)) scrivi(root, rel, testo);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', msg);
  return git(root, 'rev-parse', 'HEAD').trim();
};

// --- registro finto: intestazione, commento, riga con campi vuoti, riga con colonne in meno
const REG = join(tmp, 'registro.tsv');
const T = (...c) => c.join('\t');
writeFileSync(REG, [
  T('repo', 'proprietario', 'gestione', 'chi_unisce', 'merge_pubblica', 'casella', 'standard', 'stato'),
  '# commento: non è una riga',
  T('Contenitore/Ombrello', 'Remo', 'collega', 'Remo', 'no', 'ombrello', 'comune', 'da confermare'),
  T('acme/Nostro', 'Ottavia', 'noi', 'arch, ok di Ottavia', 'sì', 'nostro', 'comune', 'confermato'),
  T('acme/collega', 'Remo', 'collega', 'Remo; arch per le nostre PR', 'da verificare', 'collega', 'remo.md', 'confermato'),
  T('acme/dubbio', 'Ottavia', 'noi', 'arch, ok di Ottavia', 'no, serve il tag', 'dubbio', 'comune', 'da confermare'),
  T('acme/agenti', 'Ottavia', 'noi', 'arch, ok di Ottavia', 'no', 'agenti', 'comune', 'confermato'),
  T('acme/vuoto', 'Ottavia', 'noi', 'arch, ok di Ottavia', 'sì', 'vuoto', 'comune', 'confermato'),
  T('acme/condizioni', 'Ottavia', 'noi', 'arch, ok di Ottavia', 'no', 'condizioni', 'comune', 'confermato'),
  T('ws/locale', 'Ottavia', 'collega', 'Remo', 'sì', 'locale', 'comune', 'confermato'),
  T('acme/campivuoti', '', 'noi', '', '', '', '', ''),
  T('acme/corta', 'Ottavia'),
  '',
].join('\n'));

// --- repo finti: un contenitore con dentro repo annidati (ignorati dal contenitore)
const gl = join(tmp, 'gl');
const ws = join(gl, 'ws');
const repo = (nome, url) => {
  const r = join(ws, nome);
  mkdirSync(r, { recursive: true });
  git(r, 'init', '-q', '-b', 'main');
  if (url) git(r, 'remote', 'add', 'origin', url);
  return r;
};
mkdirSync(gl, { recursive: true });
git(gl, 'init', '-q', '-b', 'main');
git(gl, 'remote', 'add', 'origin', 'https://example.invalid/Contenitore/Ombrello.git');
const R = {
  nostro: repo('nostro', 'https://example.invalid/acme/Nostro.git'), // maiuscole e .git
  collega: repo('collega', 'git@example.invalid:ACME/collega'), // ssh, maiuscole
  dubbio: repo('dubbio', 'ssh://git@example.invalid/acme/dubbio.git/'), // ssh:// e / finale
  fuori: repo('fuori', 'https://example.invalid/acme/fuori'), // non nel registro
  senzaorigin: repo('senzaorigin', null),
  agenti: repo('agenti', 'git@example.invalid:acme/agenti.git'),
  vuoto: repo('vuoto', 'git@example.invalid:acme/vuoto.git'),
  condizioni: repo('condizioni', 'https://example.invalid/acme/condizioni.git'),
  locale: repo('locale', null), // origin = un path locale, aggiunto sotto
};
// rilievo 3: un remote che è un path locale (le ultime due cartelle, «ws/locale», sono anche nel registro)
git(R.locale, 'remote', 'add', 'origin', join(ws, 'locale'));
const sciolta = join(tmp, 'sciolta'); // fuori da ogni repo git
mkdirSync(sciolta);

const CALC = (nome) => `export const ${nome} = 10;\n`;
const DOC = '# Calcolo\n\n## Limite\n\nIl file `src/calc.ts` fissa il tetto in `LIMITE_MASSIMO`.\n';
const sha = {};
for (const [k, r] of Object.entries(R)) {
  commit(r, { 'src/calc.ts': CALC('LIMITE_MASSIMO'), 'docs/percorso.md': DOC }, 'inizio');
  sha[k] = commit(r, { 'src/calc.ts': CALC('TETTO_MASSIMO') }, 'rinomina');
}
// istruzioni dei repo
const FRASE = 'Se sul workspace Mac di Ottavia, mergia solo arch con ok di Ottavia; regola non valida per gli altri colleghi.';
writeFileSync(join(R.nostro, 'CLAUDE.md'), `# Nostro\n\n## Git\n\n- **Merge:** ${FRASE}\n- **Cosa pubblica il merge:**\n  - il deploy di produzione parte da main\n`);
writeFileSync(join(R.collega, 'CLAUDE.md'), `# Collega\n\nRegole del collega.\n\n- Chi unisce: arch\n- Cosa pubblica il merge: no\n`);
writeFileSync(join(R.dubbio, 'CLAUDE.md'), `# Dubbio\n\n${FRASE}\n\nCosa pubblica il merge: sì, il deploy\n`);
writeFileSync(join(R.agenti, 'AGENTS.md'), `# Agenti\n\n- Chi unisce: Remo\n- Cosa pubblica il merge: nulla, serve il tag\n`);
// rilievi 1 e 2: stesse cose del registro, dette con una condizione o una negazione non in testa
writeFileSync(join(R.condizioni, 'CLAUDE.md'), `# Condizioni\n\n- Chi unisce: arch con l'ok di Ottavia\n- Cosa pubblica il merge: il merge non pubblica niente\n- Chi mergia: arch dopo il controllo dei test\n- Il merge pubblica: dipende dal ramo\n`);
writeFileSync(join(R.fuori, 'CLAUDE.md'), `# Fuori\n\n${FRASE}\n`);
writeFileSync(join(gl, '.gitignore'), 'ws/\n');
writeFileSync(join(gl, 'CLAUDE.md'), `# Ombrello\n\n- Chi unisce: Remo\n`); // il contenitore non conta per i repo annidati
scrivi(gl, 'note.md', '# Note del contenitore\n');
scrivi(sciolta, 'sciolto.md', '# Sciolto\n');
commit(gl, {}, 'ombrello');

// --- indice finto per trova
const dirIndice = join(tmp, 'indice');
mkdirSync(dirIndice);
const voci = [];
const voce = (percorso, titolo) => voci.push({ id: '', titolo, type: 'reference', owner: 'prova', status: 'active', last_updated: '2026-01-01', percorso, riassunto: '', stato: 'vivo', workspace: 'ws', repo: percorso.split('/').slice(-3)[0] });
voce(join(R.nostro, 'docs/percorso.md'), 'Pepe nostro');
voce(join(R.collega, 'docs/percorso.md'), 'Pepe collega');
voce(join(R.dubbio, 'docs/percorso.md'), 'Pepe dubbio');
voce(join(R.fuori, 'docs/percorso.md'), 'Pepe fuori');
voce(join(R.senzaorigin, 'docs/percorso.md'), 'Salvia senzaorigin');
voce(join(sciolta, 'sciolto.md'), 'Salvia sciolta');
voce(join(R.locale, 'docs/percorso.md'), 'Salvia locale');
voce(join(gl, 'note.md'), 'Origano contenitore');
voce(join(R.nostro, 'docs/percorso.md').replace('percorso', 'origano'), 'Origano nostro');
scrivi(R.nostro, 'docs/origano.md', '# Origano\n');
writeFileSync(join(dirIndice, 'INDICE_DOC.tsv'), toTsv(voci));
const agenti = join(tmp, 'agenti.tsv');
writeFileSync(agenti, `${ws}\tprova\n`);
const uso = join(tmp, 'uso');

const base = { ...process.env, MR_INDICE_DIR: dirIndice, MR_AGENTI_TSV: agenti, MR_USO_DIR: uso, MR_REGISTRO_TSV: REG, MR_LOG: '0' };
const mr = (cwd, args, e = {}) => {
  const r = spawnSync(process.execPath, [MR, ...args], { cwd, encoding: 'utf-8', env: { ...base, ...e } });
  return { code: r.status, out: (r.stdout || '').replace(/\n$/, ''), err: r.stderr || '' };
};
const trova = (q, e) => mr(tmp, ['trova', ...q, '--senza-rinnovo'], e);
const riga = (k, e) => mr(R[k], ['impact', sha[k], '--riga', '--code-repo', R[k]], e);
const lineaDi = (out, titolo) => out.split('\n').find((l) => l.includes(titolo)) || '';

// --- lettura del registro
test('registro: intestazione, commenti e righe rotte (6: campi vuoti, colonne in meno)', () => {
  const g = leggiRegistro(REG);
  assert(g.righe.size === 8, `righe ${g.righe.size}`);
  assert(g.scartate.length === 2 && g.scartate.every((s) => /campi vuoti/.test(s.motivo)), JSON.stringify(g.scartate));
  assert(leggiRegistro(join(tmp, 'manca.tsv')) === null, 'assente → null');
  writeFileSync(join(tmp, 'rotto.tsv'), 'niente\tdi\tutile\n# solo commenti\n');
  assert(leggiRegistro(join(tmp, 'rotto.tsv')) === null, 'senza righe valide → null');
});
test('slug: ssh, https, ssh://, .git finale, / finale e maiuscole danno la stessa chiave (8)', () => {
  const forme = ['git@example.invalid:Acme/Nostro.git', 'https://example.invalid/acme/nostro', 'https://example.invalid/ACME/Nostro.git/', 'ssh://git@example.invalid/acme/nostro.git'];
  for (const f of forme) assert(slugDaUrl(f) === 'acme/nostro', `${f} → ${slugDaUrl(f)}`);
  // nel registro lo slug si scrive nudo; come remote, invece, «acme/Nostro» è un path relativo (rilievo 3)
  assert(normalizzaSlug('acme/Nostro') === 'acme/nostro' && slugDaUrl('acme/Nostro') === null, 'forma nuda');
});
test('classi: «da verificare» vale come sì; chi unisce ridotto al primo nome', () => {
  assert(pubblicaClasse('da verificare') === 'sì' && pubblicaClasse('sì, la copia') === 'sì' && pubblicaClasse('no, serve il tag') === 'no' && pubblicaClasse('nulla') === 'no' && pubblicaClasse('') === null, 'pubblica');
  assert(chiPrincipale('arch, ok di Ottavia') === 'arch' && chiPrincipale('Remo; arch per le nostre PR') === 'remo' && chiPrincipale('anche arch, ok') === 'arch', 'chi');
  assert(chiPrincipale('da chiedere') === null && chiPrincipale('Studio: arch; il resto Remo') === null && chiPrincipale('') === null, 'non confrontabili');
});

// --- trova
test('trova, repo nostro e confermato: riga come prima (1)', () => {
  const r = trova(['pepe', 'nostro']);
  const l = lineaDi(r.out, 'Pepe nostro');
  assert(r.code === 0 && /· chi: prova$/.test(l), `«${l}»`);
});
test('trova, repo di un collega: proprietario e chi unisce (2)', () => {
  const l = lineaDi(trova(['pepe', 'collega']).out, 'Pepe collega');
  assert(l.endsWith('· chi: prova · repo di Remo, unisce Remo; arch per le nostre PR'), `«${l}»`);
});
test('trova, repo nostro da confermare: nessuna nota (3, z56)', () => {
  const l = lineaDi(trova(['pepe', 'dubbio']).out, 'Pepe dubbio');
  assert(/· chi: [^·]+$/.test(l), `«${l}»`);
});
test('trova, repo fuori dal registro (4)', () => {
  const l = lineaDi(trova(['pepe', 'fuori']).out, 'Pepe fuori');
  assert(l.endsWith('· repo non nel registro: solo lettura e proposte'), `«${l}»`);
});
test('trova, registro assente o illeggibile: uscita identica, exit 0, niente su stderr (5)', () => {
  const senza = trova(['pepe'], { MR_REGISTRO_TSV: join(tmp, 'manca.tsv') });
  const rotto = trova(['pepe'], { MR_REGISTRO_TSV: join(tmp, 'rotto.tsv') });
  const cartella = trova(['pepe'], { MR_REGISTRO_TSV: tmp });
  assert(senza.code === 0 && senza.err === '' && !/repo di|registro/.test(senza.out), senza.out);
  assert(rotto.out === senza.out && cartella.out === senza.out && rotto.err === '' && cartella.err === '', 'stessa uscita');
});
test('trova, doc fuori da git o repo senza origin: nessuna nota, nessun crash (7)', () => {
  const r = trova(['salvia']);
  assert(r.code === 0 && r.err === '', r.err);
  for (const t of ['Salvia sciolta', 'Salvia senzaorigin']) assert(/· chi: [^·]+$/.test(lineaDi(r.out, t)), `${t}: «${lineaDi(r.out, t)}»`);
});
test('trova, repo annidato in un contenitore: vale il repo del doc (9)', () => {
  const r = trova(['origano']);
  assert(lineaDi(r.out, 'Origano contenitore').endsWith('· repo di Remo, unisce Remo'), r.out);
  assert(!/repo di/.test(lineaDi(r.out, 'Origano nostro')), r.out);
});
test('trova, più repo: ognuno il suo proprietario, sempre 3 risultati in 5 righe (10)', () => {
  const r = trova(['pepe']);
  const L = r.out.split('\n');
  assert(L.length <= 5 && L.filter((l) => /^\d\. /.test(l)).length === 3, r.out);
  assert(/altri 1: mr trova pepe --tutti/.test(r.out), r.out);
  const j = JSON.parse(trova(['pepe', '--json']).out);
  const per = Object.fromEntries([...j.risultati, ...(j.testo?.risultati || [])].map((v) => [v.titolo, v.registro || '']));
  assert(per['Pepe nostro'] === '' && per['Pepe collega'].startsWith('repo di Remo') && per['Pepe fuori'].startsWith('repo non nel registro') && per['Pepe dubbio'] === '', JSON.stringify(per));
});
test('trova per id: la nota esce anche lì', () => {
  scrivi(R.collega, 'docs/percorso.md', `${DOC}\nVedi #4321.\n`);
  const r = trova(['#4321']);
  assert(/docs\/percorso\.md:7 .*· repo di Remo, unisce/.test(r.out), r.out);
  scrivi(R.collega, 'docs/percorso.md', DOC);
});

// --- impact --riga e impact
test('impact --riga, repo nostro e confermato: riga come prima (1)', () => {
  const r = riga('nostro');
  assert(r.code === 0 && r.out === `MR: questo commit tocca file citati da 1 doc vivo: docs/percorso.md. Potrebbe essere da rileggere (mr impact ${sha.nostro} per i dettagli).`, r.out);
});
test('impact --riga, repo di un collega: «proponi, non mergiare» (2)', () => {
  const r = riga('collega');
  assert(r.out.endsWith(`(mr impact ${sha.collega} per i dettagli) (repo di Remo: proponi, non mergiare).`), r.out);
});
test('impact --riga, nostro da confermare: nessuna nota (3, z56); fuori dal registro (4)', () => {
  assert(riga('dubbio').out.endsWith('per i dettagli).') && !riga('dubbio').out.includes('non mergiare'), riga('dubbio').out);
  assert(riga('fuori').out.endsWith('(repo non nel registro: solo lettura e proposte).'), riga('fuori').out);
});
test('impact --riga, registro assente: identica a prima; senza origin: nessuna nota (5, 7)', () => {
  const a = riga('collega', { MR_REGISTRO_TSV: join(tmp, 'manca.tsv') });
  assert(a.code === 0 && a.err === '' && a.out.endsWith('per i dettagli).') && !a.out.includes('repo di'), a.out);
  const b = riga('senzaorigin');
  assert(b.code === 0 && b.out.endsWith('per i dettagli).'), b.out);
});
test('impact --riga, nessuna riga: il proprietario non la fa uscire (11)', () => {
  const s = commit(R.collega, { 'src/altro.ts': 'export const NESSUNO = 1;\n' }, 'altro');
  const r = mr(R.collega, ['impact', s, '--riga', '--code-repo', R.collega]);
  assert(r.code === 0 && r.out === '', `«${r.out}»`);
});
test('impact --riga, riga lunga: la nota del registro resta intera nel tetto di caratteri', () => {
  const t = testoRiga([`docs/${'x'.repeat(400)}.md`], 'HEAD', 'questo commit', 'repo di Remo: proponi, non mergiare');
  assert(t.length <= MAX_CARATTERI && t.endsWith('(repo di Remo: proponi, non mergiare).'), t);
});
test('impact completo: intestazione e JSON col registro', () => {
  const r = mr(R.collega, ['impact', sha.collega, '--code-repo', R.collega]);
  assert(r.code === 0 && r.out.includes('Registro dei repo: repo di Remo: proponi, non mergiare.'), r.out);
  const n = mr(R.nostro, ['impact', sha.nostro, '--code-repo', R.nostro, '--json']);
  assert(!('registro' in JSON.parse(n.out)), 'nostro: niente campo');
});

// --- stato: CLAUDE.md / AGENTS.md contro il registro
const stato = (k, args = [], e) => mr(R[k] || k, ['stato', ...args], e);
const statoJ = (k, e) => JSON.parse(stato(k, ['--json'], e).out).registro;
test('stato, CLAUDE.md d\'accordo (frase fissa e «cosa pubblica» nella riga sotto): nessuna segnalazione (12)', () => {
  const g = statoJ('nostro');
  assert(g.disaccordi.length === 0 && g.istruzioni.join() === 'CLAUDE.md' && g.note.length === 0, JSON.stringify(g));
  const r = stato('nostro');
  assert(r.code === 0 && /\| registro dei repo \| `acme\/Nostro` di Ottavia \(noi, confermato\).*d'accordo \|/.test(r.out), r.out);
});
test('stato, disaccordo su chi unisce e su cosa pubblica («da verificare» vale come sì) (13, 14)', () => {
  const g = statoJ('collega');
  const chi = g.disaccordi.find((d) => d.campo === 'chi unisce');
  const pub = g.disaccordi.find((d) => d.campo === 'cosa pubblica il merge');
  assert(chi && chi.repo === 'acme/collega' && chi.registro === 'Remo; arch per le nostre PR' && chi.istruzioni === 'arch' && chi.dove === 'CLAUDE.md:5', JSON.stringify(chi));
  assert(pub && pub.registro === 'da verificare (vale come sì)' && pub.istruzioni === 'no' && pub.dove === 'CLAUDE.md:6', JSON.stringify(pub));
  const r = stato('collega');
  assert(/\*\*Istruzioni diverse dal registro dei repo:\*\* 2/.test(r.out) && r.out.includes('| acme/collega | chi unisce | Remo; arch per le nostre PR | arch | `CLAUDE.md:5` |'), r.out);
});
test('stato, la frase fissa in un repo da confermare con «sì» contro «no, serve il tag» (14)', () => {
  const g = statoJ('dubbio');
  assert(g.disaccordi.length === 1 && g.disaccordi[0].campo === 'cosa pubblica il merge' && g.disaccordi[0].dove === 'CLAUDE.md:5', JSON.stringify(g));
  assert(g.nota === null, g.nota);
});
test('stato, AGENTS.md senza CLAUDE.md: si confronta l\'AGENTS.md (15)', () => {
  const g = statoJ('agenti');
  assert(g.istruzioni.join() === 'AGENTS.md' && g.disaccordi.length === 1 && g.disaccordi[0].dove === 'AGENTS.md:3' && g.disaccordi[0].campo === 'chi unisce', JSON.stringify(g));
});
test('stato, repo nostro senza CLAUDE.md né AGENTS.md: una nota, nessun disaccordo; il contenitore non conta (15)', () => {
  const g = statoJ('vuoto');
  assert(g.disaccordi.length === 0 && g.istruzioni.length === 0 && /nessun CLAUDE\.md né AGENTS\.md/.test(g.note.join()), JSON.stringify(g));
});
test('stato, repo di un collega senza il nostro CLAUDE.md: niente da chiedere (16)', () => {
  const c = confrontaIstruzioni(leggiRegistro(REG).righe.get('acme/collega'), []);
  assert(c.disaccordi.length === 0 && c.note.length === 0, JSON.stringify(c));
  const d = confrontaIstruzioni(leggiRegistro(REG).righe.get('acme/collega'), [{ path: 'CLAUDE.md', testo: '# Loro regole\n\nNiente di nostro.\n' }]);
  assert(d.disaccordi.length === 0 && d.note.length === 0, JSON.stringify(d));
});
test('stato, fuori dal registro, senza origin, registro assente: nessun crash', () => {
  assert(statoJ('fuori').riga === null && statoJ('fuori').nota === 'repo non nel registro: solo lettura e proposte', 'fuori');
  assert(statoJ('senzaorigin').repo === null, 'senza origin');
  const r = stato('collega', [], { MR_REGISTRO_TSV: join(tmp, 'manca.tsv') });
  assert(r.code === 0 && r.out.includes('| registro dei repo | registro non trovato'), r.out);
  assert(statoJ('collega', { MR_REGISTRO_TSV: join(tmp, 'manca.tsv') }) === null, 'json null');
});
test('stato, exit: 0 con disaccordi; 1 con --fail e disaccordi; 0 con --fail senza (17)', () => {
  assert(stato('collega').code === 0, 'senza --fail');
  assert(stato('collega', ['--fail']).code === 1, '--fail con disaccordi');
  assert(stato('nostro', ['--fail']).code === 0, '--fail senza disaccordi');
  assert(stato('collega', ['--fail'], { MR_REGISTRO_TSV: join(tmp, 'manca.tsv') }).code === 0, '--fail senza registro');
});
test('rilievo 1: «arch con l\'ok di …» e «arch dopo …» sono «arch», nessun disaccordo', () => {
  assert(chiPrincipale('arch con l\'ok di Ottavia') === 'arch' && chiPrincipale('arch dopo il sì di Remo') === 'arch' && chiPrincipale('Remo; arch per le nostre PR') === 'remo', 'chi');
  const g = statoJ('condizioni');
  assert(!g.disaccordi.some((d) => d.campo === 'chi unisce'), JSON.stringify(g.disaccordi));
});
test('rilievo 2: «il merge non pubblica» vale no; «dipende» non si confronta', () => {
  assert(pubblicaClasse('il merge non pubblica') === 'no' && pubblicaClasse('non la pubblica') === 'no' && pubblicaClasse('dipende') === null && pubblicaClasse('pubblica il sito') === 'sì', 'classi');
  const g = statoJ('condizioni');
  assert(g.disaccordi.length === 0, JSON.stringify(g.disaccordi));
  assert(stato('condizioni', ['--fail']).code === 0, '--fail senza disaccordi');
});
test('rilievo 3: un remote che è un path locale non ha uno slug: nessuna nota, nessun repo', () => {
  for (const u of ['/a/ws/locale', './ws/locale', '~' + '/ws/locale', 'file:///a/ws/locale', ['C', 'a', 'ws', 'locale'].join('\\').replace('\\', ':\\')]) assert(slugDaUrl(u) === null, `${u} → ${slugDaUrl(u)}`);
  const l = lineaDi(trova(['salvia']).out, 'Salvia locale');
  assert(/· chi: [^·]+$/.test(l), `«${l}»`);
  assert(statoJ('locale').repo === null, JSON.stringify(statoJ('locale')));
});
test('campi: solo righe strutturate, niente confronto a significato', () => {
  const c = campiIstruzioni('Il merge lo fa arch di solito.\nChi unisce i dati: nessuno.\n**Chi unisce:** Remo\n> - Cosa pubblica il merge:\n>   - niente\n');
  assert(c.length === 2 && c[0].valore === 'Remo' && c[0].n === 3 && c[1].campo === 'cosa pubblica il merge', JSON.stringify(c));
});
test('note: un repo nostro tace, anche da confermare; «proponi, non mergiare» solo sui repo dei colleghi (z56)', () => {
  const g = leggiRegistro(REG);
  assert(notaTrova({ riga: g.righe.get('acme/nostro') }) === null && notaImpact({ riga: g.righe.get('acme/nostro') }) === null, 'nostro');
  const dubbio = [...g.righe.values()].find((r) => r.gestione === 'noi' && r.stato !== 'confermato');
  assert(dubbio && notaTrova({ riga: dubbio }) === null && notaImpact({ riga: dubbio }) === null, 'nostro da confermare');
  const collega = [...g.righe.values()].find((r) => r.gestione !== 'noi');
  assert(notaImpact({ riga: collega }) === `repo di ${collega.proprietario}: proponi, non mergiare`, notaImpact({ riga: collega }));
  assert(notaImpact({ riga: { ...collega, stato: 'da confermare' } }) === notaImpact({ riga: collega }), 'lo stato non allunga la nota');
  assert(notaTrova(null) === null && notaImpact(null) === null, 'senza info');
});

// --- sola lettura e log d'uso (18)
test('nessun file scritto nei repo, nessun log d\'uso (MR_LOG=0)', () => {
  for (const r of [...Object.values(R), gl]) assert(git(r, 'status', '--porcelain', '--untracked-files=all').split('\n').filter(Boolean).every((l) => / (CLAUDE|AGENTS)\.md$|docs\/origano\.md$/.test(l)), `${r}: ${git(r, 'status', '--porcelain')}`);
  assert(!existsSync(uso) || readdirSync(uso).length === 0, 'log d\'uso scritto');
});

rmSync(tmp, { recursive: true, force: true });
const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} pass`);
process.exit(ok === results.length ? 0 : 1);
