/**
 * cause.mjs — prova di deriva per un claim not_found (0.6-g, nota A20 rivista).
 *
 * «Causato da <commit>» vale solo se è verificato: al commit precedente il nome c'era nel
 * codice e al commit non c'è più. Prima (0.6-d) bastava l'ultimo `git log -S`, che trova
 * anche i commit che AGGIUNGONO il nome (es. una migration che lo cita in un commento).
 *
 *   path con /     ultimo commit che cancella o rinomina quel file (o un file che finisce
 *                  così); al padre il file c'era
 *   nome di file   ultimo commit che cancella o rinomina un file con quel nome
 *   altri nomi     tra i commit di `git log -S <nome>` (esclusi i .md), dal più recente; per i nomi
 *                  (0.6-z37) fino a 20 candidate, tenute solo se il diff tocca il nome come parola intera
 *                  (`<nome>_altro` non conta, prima consumava le 6 candidate); il
 *                  primo in cui il nome come parola intera c'era al padre e non c'è più
 *                  (env, identifier, symbol: parola; table: ultima parte nei file di schema;
 *                  endpoint: prefisso fisso come stringa; command: script nei package.json)
 * Dalla 0.6-z37 la presenza al padre non conta nei file di test e fixture (TEST_FILE).
 * Si guardano al massimo MAX_CANDIDATES commit per claim. Nessun contenuto esce: solo hash e data.
 *
 * 0.6-z39 (fix 3 del giro 8): un nome conta «nel codice» solo in una riga di codice di un file che non è
 * test né fixture: le righe di commento (`// … otp_expired di GoTrue …`) non contano. Se nessun commit di
 * `git log -S` tocca il nome in una riga di codice, il nome non è mai stato nel codice del repo (vive in un
 * sistema esterno, in un payload, nel frontmatter): `maiNelCodice` lo dice, e il giro lo mette in
 * appendice con questo motivo invece di «nessuna prova che sia esistito».
 * 0.6-z39 (fix 5): per un path cancellato o rinominato, `destinazione` dà il path nuovo se il commit lo
 * ha rinominato e il path nuovo c'è alla versione letta.
 *
 * Tempi (0.6-z4): nel giro questa prova è l'80% del tempo (239 s su 338). Due correzioni:
 *   - `git log` si ferma alle prime MAX_CANDIDATES candidate (--max-count): le altre non si guardano;
 *   - la prova si ricorda per repo, commit, tipo e nome: lo stesso nome citato da più doc si prova una volta.
 */

import { RepoView } from './repo.mjs';
import { classifySpan } from './extract.mjs';
import { endpointPrefixes, isSchemaFile } from './check.mjs';

const MAX_CANDIDATES = 6;
const MAX_CANDIDATES_S = 20; // candidate di -S per i nomi, prima del filtro a parola intera (0.6-z37)
const NOT_DOCS = ['.', ':(exclude,glob)**/*.md', ':(exclude,glob)**/*.mdx'];

function log(repo, args, max = MAX_CANDIDATES) {
  return logONull(repo, args, max) || [];
}

/** come log, ma null se git non risponde (per distinguere «nessun commit» da «non so») */
function logONull(repo, args, max = MAX_CANDIDATES) {
  try {
    return repo.git(['log', `--max-count=${max}`, '--format=%h|%as', ...args]).split('\n').filter(Boolean).map((l) => {
      const [hash, date] = l.split('|');
      return { hash, date };
    });
  } catch {
    return null;
  }
}

/**
 * la riga cita il nome solo in un commento? (0.6-z39) Riga di commento intera (`//`, `#`, `/*`, `*`, `-- `,
 * `<!--`, docstring) o commento in coda (` // …`, ` # …`, ` -- …`) con il nome solo dopo il segno.
 */
export function soloInCommento(line, re) {
  const t = line.trim();
  if (/^(\/\/|#(?!include\b|!)|\/\*|\*|--\s|<!--|"{3}|'{3})/.test(t)) return true;
  const cut = line.search(/\s(\/\/|#\s|--\s|\/\*)/);
  return cut >= 0 && !re.test(line.slice(0, cut));
}

/** il diff del commit tocca il nome in una riga di codice (non commento) di un file che non è test o fixture? */
function diffToccaNelCodice(repo, hash, specs, re) {
  let diff;
  try {
    diff = repo.git(['show', '--format=', '--unified=0', '--no-color', hash, '--', ...specs]);
  } catch {
    return false;
  }
  let file = '';
  for (const l of diff.split('\n')) {
    if (l.startsWith('diff --git ')) { file = (l.match(/ b\/(.+)$/) || [])[1] || ''; continue; }
    if (/^(\+\+\+|---) /.test(l) || !/^[+-]/.test(l)) continue;
    const c = l.slice(1);
    if (TEST_FILE.test(file) || !re.test(c) || soloInCommento(c, re)) continue;
    return true;
  }
  return false;
}

function present(repo, rev, test) {
  try {
    return test(new RepoView(repo.root, rev).excludeCode(repo.codeExcludes));
  } catch {
    return false;
  }
}

// 0.6-z37: file di test e fixture. Un nome che c'era solo lì (il titolo di un test, un dato finto) non è
// prova di deriva: «nome_v2» nel nome di un test tolto non dice che il codice usava nome_v2 (giro 7, fix 6)
export const TEST_FILE = /(^|\/)(tests?|__tests__|fixtures?|__fixtures__|__mocks__|spec)\/|\.(test|spec)\.[^/]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$/i;

// paths: limita la ricerca ai file indicati (al padre bastano i file toccati dal commit)
function wordAt(view, word, schemaOnly = false, paths = null) {
  const hits = view.grepMatches([word], { fixed: true, word: true, ...(paths ? { paths } : {}) }).filter((h) => !TEST_FILE.test(h.path));
  return schemaOnly ? hits.some((h) => isSchemaFile(h.path)) : hits.length > 0;
}

/** regex del nome come parola intera: `nome_v2` non è `nome_v2_10min` (0.6-z37) */
export function parolaIntera(nome) {
  return `(^|[^A-Za-z0-9_$])${nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9_$]|$)`;
}

function literalAt(view, lit, paths = null) {
  return view.grepMatches([lit], { fixed: true, ...(paths ? { paths } : {}) }).length > 0;
}

function touchedFiles(repo, hash) {
  try {
    return repo.git(['show', '--name-only', '--format=', hash]).split('\n').filter((f) => f && !/\.mdx?$/i.test(f));
  } catch {
    return [];
  }
}

function scriptAt(view, name) {
  for (const f of view.listFiles().filter((p) => /(^|\/)package\.json$/.test(p) && !p.includes('node_modules'))) {
    try {
      if (name in (JSON.parse(view.readFile(f)).scripts || {})) return true;
    } catch {
      // package.json non valido
    }
  }
  return false;
}

/**
 * Primo commit (dal più recente) in cui il nome c'era al padre e non c'è più al commit.
 * test(view, paths): paths = file toccati dal commit (ricerca ridotta al padre), null = tutto.
 */
function firstRemoval(repo, candidates, test) {
  for (const c of candidates.slice(0, MAX_CANDIDATES)) {
    const files = touchedFiles(repo, c.hash);
    if (!files.length) continue;
    if (present(repo, `${c.hash}^`, (v) => test(v, files)) && !present(repo, c.hash, (v) => test(v, null))) return c;
  }
  return null;
}

/**
 * @param {RepoView} repo - repo del codice (con rev = commit di riferimento, o HEAD)
 * @param {{kind: string, key: string, claim?: string}} r - record di un claim not_found
 * @returns {{hash: string, date: string}|null}
 */
const CACHE = new Map();
const MAI = new Set(); // chiavi di CACHE dei nomi mai stati in una riga di codice (0.6-z39)

function chiave(repo, r) {
  return [repo.root, repo.rev || 'HEAD', (repo.codeExcludes || []).map(String).join(','), r.kind, r.key, r.kind === 'command' ? r.claim : ''].join('\0');
}

export function verifiedCause(repo, r) {
  const k = chiave(repo, r);
  if (!CACHE.has(k)) CACHE.set(k, verifiedCauseSenzaCache(repo, r, k));
  return CACHE.get(k);
}

/**
 * il nome (env, identifier, symbol, table) non è mai stato in una riga di codice del repo? (0.6-z39)
 * Vero solo se `git log -S` ha risposto e nessun suo commit tocca il nome nel codice (fuori da doc, test,
 * fixture e commenti).
 */
export function maiNelCodice(repo, r) {
  const k = chiave(repo, r);
  if (!CACHE.has(k)) verifiedCause(repo, r);
  return MAI.has(k);
}

/**
 * path nuovo di un file rinominato dal commit della causa, se c'è alla versione letta (0.6-z39, fix 5)
 * @returns {string|null}
 */
export function destinazione(repo, r, causa) {
  if (r.kind !== 'path' || !causa) return null;
  const clean = r.key.replace(/^\.\//, '').replace(/\/+$/, '');
  let out;
  let files;
  try {
    out = repo.git(['show', '-M', '--name-status', '--format=', causa.hash]);
    files = new Set(new RepoView(repo.root, repo.rev || null).listFiles());
  } catch {
    return null;
  }
  for (const l of out.split('\n')) {
    const [st, da, a] = l.split('\t');
    if (!/^R\d*$/.test(st || '') || !a) continue;
    if (da !== clean && !da.endsWith('/' + clean)) continue;
    if (files.has(a)) return a;
  }
  return null;
}

function verifiedCauseSenzaCache(repo, r, k = null) {
  const head = repo.rev || 'HEAD';
  if (r.kind === 'path') {
    const clean = r.key.replace(/^\.\//, '').replace(/\/+$/, '');
    const spec = clean.includes('/') ? [clean, `:(glob)**/${clean}`] : [`:(glob)**/${clean}`];
    const cands = log(repo, ['--diff-filter=DR', head, '--', ...spec]);
    const test = (v) => v.listFiles().some((f) => f === clean || f.endsWith('/' + clean)) || v.hasDir(clean);
    // per i path il commit cancella o rinomina: al padre si guarda l'albero intero
    for (const c of cands.slice(0, MAX_CANDIDATES)) {
      if (present(repo, `${c.hash}^`, test) && !present(repo, c.hash, test)) return c;
    }
    return null;
  }
  let key = r.key;
  let test;
  let specs = NOT_DOCS;
  if (r.kind === 'env' || r.kind === 'identifier' || r.kind === 'symbol') {
    test = (v, paths) => wordAt(v, key, false, paths);
  } else if (r.kind === 'table') {
    key = r.key.split('.').pop();
    test = (v, paths) => wordAt(v, key, true, paths);
  } else if (r.kind === 'endpoint') {
    const pref = endpointPrefixes(r.key).prefixes[0];
    if (!pref) return null;
    key = '/' + pref.join('/');
    test = (v, paths) => literalAt(v, key, paths);
  } else if (r.kind === 'command') {
    const c = classifySpan(r.claim || '');
    if (!c || c.runner !== 'package.json') return null;
    key = c.key;
    specs = [':(glob)**/package.json'];
    test = (v) => scriptAt(v, key);
  } else {
    return null;
  }
  // nomi (env, identifier, symbol, table): candidate di -S filtrate a parola intera (0.6-z37);
  // endpoint e comandi: numero di occorrenze della stringa (-S), come prima
  const parola = r.kind === 'env' || r.kind === 'identifier' || r.kind === 'symbol' || r.kind === 'table';
  if (!parola) return firstRemoval(repo, log(repo, ['-S', key, head, '--', ...specs]), test);
  // -G con il nome come parola costa 3 volte -S su un repo grande (giro 7: 13 minuti invece di 7): si tiene
  // -S, che conta anche le sottostringhe, si prendono più candidate e si tengono solo i commit il cui diff
  // tocca il nome come parola intera
  // 0.6-z39: conta solo un diff che tocca il nome in una riga di codice (non commento) fuori da test e fixture
  const re = new RegExp(parolaIntera(key), 'm');
  const grezze = logONull(repo, ['-S', key, head, '--', ...specs], MAX_CANDIDATES_S);
  if (grezze === null) return null;
  const cands = grezze.filter((c) => diffToccaNelCodice(repo, c.hash, specs, re));
  if (!cands.length) {
    if (k) MAI.add(k);
    return null;
  }
  return firstRemoval(repo, cands, test);
}
