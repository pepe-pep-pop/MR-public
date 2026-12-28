/**
 * riga.mjs — `mr impact --riga` (0.6-z49): al massimo una riga, per l'hook automatico (rimedio 1).
 *
 * Un doc entra nella riga solo se:
 *   1. è vivo (stesse regole di `mr vivi` e del giro, più gli status di fine vita e le cartelle
 *      d'archivio di impact) e non è cambiato nello stesso commit;
 *   2. sta nel repo del commit, o in un repo contenitore (con il nome del repo davanti al path);
 *   3. ha un legame forte con un file toccato:
 *      - un'ancora o un code_refs sul file preciso (niente glob né cartelle), oppure
 *      - il path del file scritto per intero, relativo alla radice o alla cartella del doc (o di una
 *        sua cartella madre), risolto verso la cartella più vicina in cui esiste: `src/index.ts` nel
 *        CLAUDE.md di packages/a è packages/a/src/index.ts, mai quello di packages/b, oppure
 *      - un link markdown che risolve al file;
 *      un nome di file da solo vale solo per un doc nella stessa cartella e mai per i nomi comuni
 *      (index.ts, README.md, utils.ts, package.json…); una cartella non vale mai;
 *   4. il legame è specifico: il diff cambia qualcosa che il doc nomina.
 *      - Ancora con simbolo: le righe cambiate cadono nel simbolo, o il simbolo non c'è più.
 *      - Ogni altro legame: nella sezione del doc che cita il file, un nome tra backtick o in un
 *        blocco di codice (funzione, variabile d'ambiente, flag di un comando, rotta) compare un
 *        numero diverso di volte tra righe tolte e aggiunte di quel file.
 *
 * Il commit non conta (riga vuota) se, tolti doc, test, lock, numeri di versione, file di sola
 * formattazione o di soli commenti e codice escluso, non resta nessun file; oppure se restano più di
 * MAX_FILE file (commit grande: si tace, vedi report/0.6-z49/README.md).
 *
 * Mai il testo dei doc nell'output: solo path relativi.
 */

import { readCodeRefs } from './coderefs.mjs';
import { findSymbol } from './symbols.mjs';
import { readFrontmatter, historicalReason } from './frontmatter.mjs';
import { nonVivo, hofSuperati, dataUltimoCommit } from './vivi.mjs';

export const MAX_FILE = 50;
export const MAX_NOMINATI = 3;
export const MAX_CARATTERI = 300;

// nomi di file che da soli non dicono quale file (basename ambigui)
export const NOME_AMBIGUO = /^(index|main|mod|lib|utils?|helpers?|types?|config|constants?|readme|package|package-lock|tsconfig|setup|init|__init__|app|server|client|styles?|globals?|common|shared|api|route|page|layout|schema|middleware|handler|deno|vite\.config|next\.config)\.[a-z0-9.]+$/i;

const LOCK = new Set(['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'bun.lock', 'deno.lock', 'cargo.lock', 'poetry.lock', 'gemfile.lock', 'composer.lock', 'pipfile.lock', 'uv.lock', 'go.sum', 'npm-shrinkwrap.json']);

/** perché un file toccato non conta per la riga, o null: doc, lock, test */
export function motivoFuori(path) {
  const low = path.toLowerCase();
  const base = low.split('/').pop();
  if (/\.mdx?$/.test(base)) return 'doc';
  if (LOCK.has(base) || /\.lock$/.test(base)) return 'lock';
  // dati (registri, elenchi): un valore cambiato in una riga di dati non rende falso un doc
  if (/\.(tsv|csv)$/.test(base)) return 'dati';
  if (/(^|\/)(tests?|__tests__|spec|specs|e2e|fixtures?|__mocks__|__snapshots__|test-files|testdata)\//.test(low)) return 'test';
  if (/\.(test|spec)\.[a-z0-9]+$/.test(base) || /^test[-_]/.test(base) || /_test\.(go|py|rb|exs?)$/.test(base) || /\.snap$/.test(base)) return 'test';
  return null;
}

// righe di commento (o vuote): `#` sì, ma non le direttive del preprocessore C
const COMMENTO = /^\s*(?:$|\/\/|\/\*|\*|--\s|--$|<!--|-->|#(?!include|define|if|ifdef|ifndef|endif|else|elif|pragma|import|undef|!))/;

/** il diff del file cambia solo spazi, a capo e righe di commento? */
export function soloForma(f) {
  if (!f.hunks?.length) return false;
  // senza le righe di commento, quello che resta cambia solo negli spazi?
  const codice = (lato) => f.hunks.flatMap((h) => h[lato]).filter((l) => !COMMENTO.test(l)).join('').replace(/\s+/g, '');
  return codice('minus') === codice('plus');
}

// parole da non considerare «nomi» nel doc: parole chiave e nomi troppo comuni
const PAROLE_COMUNI = new Set(`
const function return import export from default async await class interface type enum extends implements
true false null undefined this self none else elif then while for each with when case break continue
string number boolean object array promise void any unknown never record partial readonly
public private protected static abstract final override yield delete typeof instanceof
select insert update delete where join left right inner outer order group having limit offset values into
table create alter drop index view primary foreign references constraint unique check begin commit
echo exit node deno python python3 bash source export sudo curl npm npx pnpm yarn run test tests build start
lint format install main master origin head push pull fetch merge rebase branch status diff show
true false todo fixme note info warn error debug log logs data value values result results item items
name names path paths file files line lines text json yaml html http https localhost http www
user users list lists index handler config utils helpers types props state router server client app
docs readme doc test spec mock fixture example examples sample tmp temp cache
`.split(/\s+/).filter(Boolean));

const IDENT = /[A-Za-z_$][\w$]*/g;

/** sezione (intervallo di righe 0-based [a, b)) che contiene la riga k: dal titolo sopra al prossimo di livello ≤ */
function sezioneDi(lines, k) {
  let a = 0;
  let livello = 7;
  let fence = false;
  const titoli = [];
  lines.forEach((l, i) => {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    const h = !fence && l.match(/^(#{1,6})\s/);
    if (h) titoli.push([i, h[1].length]);
  });
  for (const [i, lv] of titoli) if (i <= k) { a = i; livello = lv; }
  // sotto il titolo del doc (`# …`) la sezione finisce al primo sottotitolo: altrimenti sarebbe il doc intero
  if (livello === 1) livello = 6;
  let b = lines.length;
  for (const [i, lv] of titoli) if (i > k && lv <= livello) { b = i; break; }
  if (!titoli.some(([i]) => i <= k)) {
    // preambolo: fino al primo titolo
    const primo = titoli.find(([i]) => i > k);
    b = primo ? primo[0] : lines.length;
  }
  return [a, b];
}

/**
 * nomi del doc nelle righe [a, b): token dei code span e dei blocchi di codice, senza parole comuni,
 * senza i pezzi dei path citati (il legame è già il path) e senza i token di `escludi`.
 * Ritorna { identificatori: Set, stringhe: Set } (stringhe: rotte `/a/b`).
 */
export function nomiDellaSezione(lines, a, b, escludi = new Set()) {
  const identificatori = new Set();
  const stringhe = new Set();
  let fence = false;
  // lo stato del blocco all'inizio della sezione
  for (let i = 0; i < a; i++) if (/^\s*(```|~~~)/.test(lines[i])) fence = !fence;
  const aggiungi = (frammento) => {
    for (const tok of frammento.split(/[\s|,;=<>[\]{}"']+/)) {
      if (/^\/[\w-]+\/[\w/:[\]-]+$/.test(tok)) stringhe.add(tok.replace(/\/+$/, ''));
      // flag di un comando (`--da-confermare`): conta la stringa intera
      const flag = tok.match(/^(--[a-z][a-z0-9-]{2,})/i);
      if (flag) { stringhe.add(flag[1]); continue; }
      // i path (con / o con estensione) sono il legame, non un nome
      if (tok.includes('/') || /^[\w.-]+\.[A-Za-z]{1,5}$/.test(tok)) continue;
      for (const m of tok.matchAll(/([A-Za-z_$][\w$]*)(\()?/g)) {
        const id = m[1];
        if (id.length < 4 || PAROLE_COMUNI.has(id.toLowerCase()) || escludi.has(id.toLowerCase())) continue;
        // solo nomi con forma di codice: camelCase, snake_case, MAIUSCOLE, con cifre, o chiamati `nome()`.
        // Le parole semplici (`admin`, `casella`, `staging`) compaiono in troppi diff
        if (formaDiCodice(id) || m[2]) identificatori.add(id);
      }
    }
  };
  for (let i = a; i < b; i++) {
    const l = lines[i];
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; continue; }
    if (fence) { aggiungi(l); continue; }
    for (const m of l.matchAll(/`([^`]+)`/g)) aggiungi(m[1]);
  }
  return { identificatori, stringhe };
}

/** il nome ha forma di codice? camelCase, snake_case, MAIUSCOLE (almeno 4), lettere e cifre, `$` */
export function formaDiCodice(id) {
  return /[a-z][A-Z]/.test(id) || /[A-Za-z]_[A-Za-z0-9]/.test(id) || /^[A-Z][A-Z0-9_]{3,}$/.test(id) || /[A-Za-z]\d|\d[A-Za-z]/.test(id) || id.includes('$');
}

function conta(righe, nome, ident) {
  const re = ident
    ? new RegExp(`(?<![\\w$])${nome.replace(/[$]/g, '\\$')}(?![\\w$])`, 'g')
    : new RegExp(nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
  let n = 0;
  for (const l of righe) n += (l.match(re) || []).length;
  return n;
}

/** il nome compare un numero diverso di volte tra le righe tolte e quelle aggiunte del file (senza i commenti)? */
export function nomeCambiato(f, nome, ident = true) {
  if (ident && !f.tokens.has(nome)) return false;
  // le righe di solo commento non contano: un nome nel testo di un commento non è un cambio del codice.
  // Si confrontano i totali del file: una riga spostata (tolta in un punto, uguale in un altro) non conta
  const codice = (lato) => (f.hunks || []).flatMap((h) => h[lato]).filter((l) => !COMMENTO.test(l));
  return conta(codice('plus'), nome, ident) !== conta(codice('minus'), nome, ident);
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function normalizza(parti) {
  const out = [];
  for (const sg of parti) {
    if (sg === '..') out.pop();
    else if (sg && sg !== '.') out.push(sg);
  }
  return out.join('/');
}

/**
 * modi in cui il doc può scrivere il path del file toccato, per un doc nello stesso repo.
 * Ogni cartella madre del doc (dalla sua alla radice) dà un candidato: la parte del path sotto quella
 * cartella. Il candidato vale solo se nessuna cartella più vicina al doc ha un file con lo stesso
 * path relativo (lì risolverebbe a un altro file).
 */
export function formeDelPath(p, docDir, esiste) {
  const madri = [];
  if (docDir) {
    const sg = docDir.split('/');
    for (let i = sg.length; i >= 1; i--) madri.push(sg.slice(0, i).join('/'));
  }
  madri.push('');
  const forme = [];
  madri.forEach((m, idx) => {
    if (m && !p.startsWith(m + '/')) return;
    const s = m ? p.slice(m.length + 1) : p;
    if (!s.includes('/')) {
      // nome da solo: solo dalla cartella del doc, e mai un nome comune
      if (m !== docDir || NOME_AMBIGUO.test(s)) return;
    }
    if (madri.slice(0, idx).some((piuVicina) => esiste(`${piuVicina ? piuVicina + '/' : ''}${s}`))) return;
    forme.push(s);
  });
  return forme;
}

/**
 * righe (1-based) in cui il doc cita il file toccato in modo forte (path completo o link markdown).
 * @param {string[]} lines
 * @param {string} docDir
 * @param {string} p - path del file toccato, relativo al repo del codice
 * @param {{ stessoRepo: boolean, nomeRepo: string, esiste: Function }} ctx
 */
export function righeCheCitano(lines, docDir, p, ctx) {
  const forme = ctx.stessoRepo ? formeDelPath(p, docDir, ctx.esiste) : [];
  const res = forme.map((s) => new RegExp(`(?<![\\w.\\/@~-])(?:\\.\\/)?${esc(s)}(?![\\w\\/-]|\\.[A-Za-z0-9])`));
  // da un repo contenitore il path deve avere il nome del repo davanti (`app-web/src/x.ts`, anche dentro un path più lungo)
  if (!ctx.stessoRepo) res.push(new RegExp(`(?<![\\w.@~-])${esc(ctx.nomeRepo)}\\/${esc(p)}(?![\\w\\/-]|\\.[A-Za-z0-9])`, 'i'));
  const out = [];
  lines.forEach((l, k) => {
    if (/<!--\s*mr:ignore-claim\s*-->/.test(l)) return;
    let hit = res.some((r) => r.test(l));
    if (!hit && ctx.stessoRepo) {
      for (const m of l.matchAll(/\]\(<?([^)\s#>]+)>?(?:#[^)]*)?\)/g)) {
        const t = m[1];
        if (/^[a-z][a-z0-9+.-]*:/i.test(t)) continue;
        const ris = normalizza((t.startsWith('/') ? t.slice(1) : (docDir ? docDir + '/' : '') + t).split('/'));
        if (ris === p) { hit = true; break; }
      }
    }
    if (hit) out.push(k + 1);
  });
  return out;
}

function sovrapposti(ranges, a, b) {
  return ranges.some(([x, y]) => x <= b && y >= a);
}

/**
 * legami forti e specifici di un doc con i file toccati.
 * @returns {Array<{ file: string, via: string, riga: number }>}
 */
export function legamiDelDoc(testo, docRel, toccati, ctx) {
  const lines = testo.replace(/\r\n?/g, '\n').split('\n');
  const docDir = docRel.includes('/') ? docRel.slice(0, docRel.lastIndexOf('/')) : '';
  const out = [];
  const refs = readCodeRefs(testo).refs;
  for (const f of toccati) {
    const p = f.path;
    const ancore = [];
    for (const ref of refs) {
      if (ref.repo && !ctx.stessoRepo && !ref.repo.toLowerCase().endsWith('/' + ctx.nomeRepo.toLowerCase())) continue;
      if (!ref.path || ref.path.includes('*') || ref.path.endsWith('/')) continue;
      let k = ref.path.replace(/^\.\//, '');
      const sg = k.split('/');
      const at = sg.lastIndexOf(ctx.nomeRepo);
      if (at >= 0 && at < sg.length - 1) k = sg.slice(at + 1).join('/');
      if (k !== p) continue;
      ancore.push(ref);
    }
    let legame = null;
    for (const ref of ancore) {
      if (ref.symbol) {
        if (f.deleted || f.whole) { legame = { file: p, via: 'ancora', riga: ref.line }; break; }
        const c = ctx.contenuto(p);
        const sym = c === null ? null : findSymbol(c, ref.symbol, p);
        const toccato = !sym || (sym.lines ? sym.lines.some((l) => sovrapposti(f.ranges, l, l)) : sovrapposti(f.ranges, sym.start, sym.end));
        if (toccato) { legame = { file: p, via: 'ancora sul simbolo', riga: ref.line }; break; }
      }
    }
    if (legame) { out.push(legame); continue; }
    // ancore sul file intero, path e link: serve un nome cambiato nella sezione che cita il file.
    // Un code_refs del frontmatter senza simbolo vale per la sua `section`, o per il doc intero
    const zone = [];
    for (const r of ancore.filter((x) => !x.symbol)) {
      if (r.source !== 'frontmatter') { zone.push([r.line, sezioneDi(lines, r.line - 1)]); continue; }
      const titolo = r.section ? lines.findIndex((l) => l.trim().replace(/\s+#*$/, '') === r.section) : -1;
      zone.push([r.line, titolo >= 0 ? sezioneDi(lines, titolo) : [0, lines.length]]);
    }
    for (const r of righeCheCitano(lines, docDir, p, ctx)) zone.push([r, sezioneDi(lines, r - 1)]);
    if (!zone.length) continue;
    if (f.deleted || f.whole || ctx.soloLegame) { out.push({ file: p, via: f.deleted ? 'file cancellato' : 'file citato', riga: zone[0][0] }); continue; }
    const escludi = new Set(p.toLowerCase().split(/[/._-]+/));
    for (const [r, [da, a]] of zone) {
      const { identificatori, stringhe } = nomiDellaSezione(lines, da, a, escludi);
      const nome = [...identificatori].find((n) => nomeCambiato(f, n, true)) || [...stringhe].find((x) => nomeCambiato(f, x, false));
      if (nome) { legame = { file: p, via: 'file citato, nome cambiato', riga: r, nome }; break; }
    }
    if (legame) out.push(legame);
  }
  return out;
}

/**
 * file del diff che contano per la riga, e perché gli altri no.
 * @param {Map} touched - da parseDiff (già senza i numeri di versione e il codice escluso)
 */
export function fileCheContano(touched) {
  const tenuti = [];
  const tolti = { doc: 0, test: 0, lock: 0, dati: 0, forma: 0 };
  for (const f of touched.values()) {
    const m = motivoFuori(f.path);
    if (m) { tolti[m]++; continue; }
    if (!f.whole && !f.deleted && soloForma(f)) { tolti.forma++; continue; }
    tenuti.push(f);
  }
  return { tenuti, tolti };
}

/**
 * doc candidati di un repo: .md che contengono il nome di almeno un file toccato (git grep -F, veloce),
 * poi vivi. Con rev letti a quel commit, senza rev dal working tree.
 * @param {import('./repo.mjs').RepoView} view
 */
export function candidati(view, nomi, rules) {
  if (!nomi.length) return [];
  const args = ['grep', '-l', '-F', '-I', ...nomi.flatMap((n) => ['-e', n])];
  if (view.rev) args.push(view.rev);
  args.push('--', '*.md');
  let out = '';
  try {
    out = view.git(args);
  } catch {
    return []; // git grep esce con 1 se non trova niente
  }
  const pre = view.rev ? `${view.rev}:` : '';
  const ammessi = new Set(view.listMarkdownUnder('.'));
  const rels = out.split('\n').filter(Boolean).map((l) => (pre && l.startsWith(pre) ? l.slice(pre.length) : l)).filter((d) => ammessi.has(d));
  if (!rels.length) return [];
  // una lettura sola per tutti i candidati (cat-file --batch al commit): un git show per doc costa troppo
  const testi = view.readFiles(rels);
  const leggi = (d) => (testi.has(d) ? testi.get(d) : view.readFile(d));
  let superati = null;
  const vivi = [];
  for (const rel of rels) {
    if (!testi.has(rel)) continue;
    if (/^hof[-_]/i.test(rel.split('/').pop()) && !superati) superati = hofSuperati([...ammessi], (d) => dataUltimoCommit(view, d));
    if (nonVivo(rel, rules, leggi, superati)) continue;
    const testo = testi.get(rel);
    if (historicalReason(rel, readFrontmatter(testo), rules)) continue;
    vivi.push({ rel, testo });
  }
  return vivi;
}

/**
 * Testo della riga (al più MAX_CARATTERI), o '' se non ci sono doc.
 * @param {string[]} docs - path da mostrare, in ordine
 * @param {string} bersaglio - per «mr impact <bersaglio>»
 * @param {string} soggetto - «questo commit», «queste modifiche»
 */
export function testoRiga(docs, bersaglio, soggetto = 'questo commit', diChi = null) {
  if (!docs.length) return '';
  const n = docs.length;
  // 0.6-z54: di chi è il repo, dal registro di arch, solo quando serve: entra nel tetto di caratteri
  const extra = diChi ? ` (${diChi})` : '';
  // 0.6-z55: la riga informa e non dà ordini (piano 0.7.1, condizione di special)
  const coda = `. Potrebbero essere da rileggere (mr impact ${bersaglio} per i dettagli)${extra}.`;
  const coda1 = `. Potrebbe essere da rileggere (mr impact ${bersaglio} per i dettagli)${extra}.`;
  for (let k = Math.min(MAX_NOMINATI, n); k >= 1; k--) {
    const altri = n - k;
    const riga = `MR: ${soggetto} ${soggetto === 'queste modifiche' ? 'toccano' : 'tocca'} file citati da ${n} doc viv${n === 1 ? 'o' : 'i'}: ${docs.slice(0, k).join(', ')}${altri ? `, altri ${altri}` : ''}${n === 1 ? coda1 : coda}`;
    if (riga.length <= MAX_CARATTERI) return riga;
    if (k === 1) {
      // troppo lunga anche con un doc: si taglia prima della nota del registro, che resta intera
      if (!extra) return `${riga.slice(0, MAX_CARATTERI - 1)}…`;
      const fondo = `${extra}.`;
      return `${riga.slice(0, MAX_CARATTERI - fondo.length - 1)}…${fondo}`;
    }
  }
  return '';
}
