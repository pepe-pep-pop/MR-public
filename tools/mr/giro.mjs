#!/usr/bin/env node
/**
 * giro.mjs — giro settimanale: claim check sui workspace attivi, un solo report per arch
 * (report/0.6-f/regole.md §4, decisione 4 del maintainer).
 *
 *   node tools/mr/giro.mjs [--indice <file>] [--only <slug>]... [--exclude <slug>]... [--fetch] [--locale] [--ignore-dir <dir>] [--senza-pr] [--senza-indice] [--senza-lista] [--senza-verifica] [--lista-precedente <file>] [--write | --out <file>]
 *   node tools/mr/giro.mjs --precisione [--giro-dir <dir> | --file <report>...]
 *   node tools/mr/giro.mjs --precisione-ancore [--giro-dir <dir> | --file <report>...]
 *
 * - Workspace: gli slug ATTIVI di `_arch/segnalazioni/indice.md` (letto, mai scritto): tutti
 *   tranne quelli della riga «**Archivio:**» e del gruppo `archivio`. app-web incluso dalla 0.6-i.
 * - Versione letta (0.6-i): per ogni repo `origin/<default>` con --rev, senza checkout e senza
 *   toccare il working tree; HEAD per i repo senza remote; `--locale` = HEAD per tutti.
 *   `--fetch` aggiorna prima i riferimenti remoti (`git fetch origin`): lo usa arch, NON l'agente
 *   di manutenzione di MR (le sue regole vietano il fetch nei repo degli altri). Il report dice
 *   per ogni repo il ref letto, il commit, quanto è indietro la copia locale e l'ultimo fetch.
 * - Repo di un workspace: il repo che contiene la cartella (se ha .md tracciati sotto di
 *   lei) e i repo git dentro la cartella fino a 3 livelli.
 * - Repo del codice per un doc (0.6-i): `mr.repos.yaml` del repo del doc, se c'è; altrimenti
 *   la mappa per cartella: i doc di un repo che CONTIENE la cartella del workspace (es. GL per
 *   `monorepo/apps/lezioni/go_live.md`) si controllano sui sotto-repo del workspace, mai sul
 *   repo del doc; i doc di un sotto-repo si controllano su tutti i repo del workspace tranne il
 *   contenitore esterno.
 * - Doc storici tolti dal giro (0.6-g, `isGiroHistorical`): non producono nulla. Dalla 0.6-z37 un doc
 *   storico per path con status active o draft (o, se datato, «Stato: aperta» in testa) resta nel giro.
 * - Nomi in altri repo (0.6-z37): prima di dichiarare «causato da», il nome si cerca a origin/<default>
 *   degli altri repo dell'indice (solo file di codice): se c'è, esito external, in appendice.
 * - Nel giro entrano solo affermazioni di tipo path/command/env/endpoint/table/identifier
 *   con **prova di deriva verificata** (cause.mjs: il nome c'era ed è sparito); le altre
 *   not_found vanno in un'appendice non conteggiata.
 * - Eccezioni (0.6-k): oltre al `mr.claims.ignore` del repo, con `--ignore-dir <dir>` si legge
 *   `<dir>/<workspace>.ignore` (stessa sintassi), un'allow-list centrale tenuta da arch
 *   (`_arch/tool/mr-ignore/`) per i workspace in cui non si scrive. Il report dice quali file
 *   d'eccezione ha letto per ogni repo.
 * - PR aperte (0.6-q): una segnalazione su un doc toccato da una PR aperta del suo repo (gh pr
 *   list, sola lettura) va in «Già in correzione» e non conta tra le prodotte. Senza gh, o con
 *   --senza-pr, tutto come prima e il report lo dice.
 * - Uscita: un report markdown con un id per segnalazione e la colonna «esito» vuota; su
 *   stdout, con --write in report/giro/YYYY-MM-DD.md di questo repo, con --out nel file scelto
 *   da chi lancia (arch: la sua cartella; l'agente di manutenzione di MR non scrive in _arch).
 * - --precisione: segnalazioni confermate / segnalazioni prodotte, da report/giro/*.md.
 * - sezione «Ancore in deriva» (0.6-s): ancore e code_refs dei doc del giro valutati alla stessa
 *   versione (missing, moved, drift, unresolvable), conteggio a parte; --precisione-ancore:
 *   doc da correggere / valutate. --precisione non le legge.
 * - indice dei doc (0.6-z17): un giro completo (senza --only/--exclude) con --write o --out riscrive
 *   anche ~/.mr/indice/INDICE_DOC.tsv (MR_INDICE_DIR), come `mr indice --write`; --senza-indice no.
 *
 * - lista mensile (0.6-z44): con --write o --out il giro scrive accanto al report `AAAA-MM-GG-per-workspace.md`
 *   (lib/lista.mjs): una riga per segnalazione, con stato aperta/chiusa/ignorata/non è mio, letto dalla lista
 *   precedente (`--lista-precedente <f>`, di default la più recente della cartella con data minore). Senza
 *   --write/--out non scrive niente; `--senza-lista` la salta.
 *
 * Exit: 0 eseguito, 2 errore d'uso (indice mancante).
 */

import { gitSicuro } from '../lib/git-sicuro.mjs';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname, relative, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MR_VERSION, refsOfDoc } from './mr.mjs';
import { NON_BLOCCA } from './lib/report.mjs';
import { claimMostrabile } from './lib/drift.mjs';
import { parseIndice, defaultIndice, workspaceRepos } from './lib/indice.mjs';

// indice di arch: in lib/indice.mjs (0.6-z11), condiviso con `mr stato`
export { parseIndice, defaultIndice, workspaceRepos };
import { saluteDocs } from './lib/salute.mjs';
import { readFrontmatter } from './lib/frontmatter.mjs';
import { leggiBlob } from './lib/date.mjs';
import { isGiroHistorical, isFixture, esclusoDaRegola, vivoDichiarato, hofSuperati, generatoDa, dataUltimoCommit } from './lib/vivi.mjs';
import { toSegnalazioni } from './lib/segnalazione.mjs';
import { RepoView, isSecretPath, saltatiOltreLimite, limiteFile } from './lib/repo.mjs';
import { checkDocs, loadIgnore, parseIgnore, IGNORE_FILE, codeExcludes } from './lib/claims.mjs';
import { RepoMap } from './lib/repomap.mjs';
import { AltriRepo, reposPerCausa } from './lib/altri.mjs';
import { ghEsegui, nomeCanonico } from './lib/remote.mjs';
import { costruisciIndice, scriviIndice } from './lib/indicedoc.mjs';
import { contaUso } from './lib/registro-uso.mjs';
import { chiaveSegnalazione, riassunto, parseLista, avanza, scriviLista, dataDaNome, totali } from './lib/lista.mjs';
import { verificaSegnalazione, rigaVerifica, contaEsiti } from './lib/verifica.mjs';
import { nomiLetti, nomiEsempi, nomiNeiDoc, confrontoEnv, loadEnvConfig, envFileEsterni } from './lib/env.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const MR_ROOT = resolve(here, '../..');

const GIRO_DIR = join(MR_ROOT, 'report/giro');
const ESITI = ['confermata', 'scartata', 'non valutata'];

// doc storici per path e regole dell'allow-list: in lib/vivi.mjs (0.6-z4), condivisi con `mr vivi`
export { isGiroHistorical, isFixture } from './lib/vivi.mjs';

function parseArgs(argv) {
  const o = { indice: null, only: [], exclude: [], write: false, precisione: false, fetch: false, locale: false, files: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--indice') o.indice = argv[++i];
    else if (a === '--only') o.only.push(argv[++i]);
    else if (a === '--exclude') o.exclude.push(argv[++i]);
    else if (a === '--fetch') o.fetch = true;
    else if (a === '--locale') o.locale = true;
    else if (a === '--out') o.out = argv[++i];
    else if (a === '--file') o.files.push(argv[++i]);
    else if (a === '--ignore-dir') o.ignoreDir = argv[++i];
    else if (a === '--senza-pr') o.senzaPr = true;
    else if (a === '--senza-indice') o.senzaIndice = true;
    else if (a === '--senza-lista') o.senzaLista = true;
    else if (a === '--senza-verifica') o.senzaVerifica = true;
    else if (a === '--lista-precedente') o.listaPrecedente = argv[++i];
    else if (a === '--write') o.write = true;
    else if (a === '--precisione') o.precisione = true;
    else if (a === '--precisione-ancore') o.precisioneAncore = true;
    else if (a === '--giro-dir') o.giroDir = argv[++i];
    else o.error = `argomento sconosciuto: ${a}`;
  }
  return o;
}

function git(dir, args) {
  return gitSicuro(dir, [...args], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] });
}

/**
 * Versione da leggere per un repo (0.6-i): origin/<default>, oppure HEAD se non c'è un remote
 * origin o con --locale. Con fetch=true aggiorna prima i riferimenti remoti.
 * @returns {{rev: string, label: string, commit: string, behind: number|null, lastFetch: string|null, note?: string}}
 */
export function repoRef(root, { fetch = false, locale = false } = {}) {
  const short = (ref) => git(root, ['rev-parse', '--short', ref]).trim();
  let hasOrigin = false;
  try {
    hasOrigin = git(root, ['remote']).split('\n').includes('origin');
  } catch {
    hasOrigin = false;
  }
  let note;
  if (hasOrigin && fetch && !locale) {
    try {
      git(root, ['fetch', '--quiet', '--no-tags', 'origin']);
    } catch (err) {
      note = `fetch fallito: ${String(err.message).split('\n')[0]}`;
    }
  }
  let lastFetch = null;
  try {
    const fh = resolve(root, git(root, ['rev-parse', '--git-path', 'FETCH_HEAD']).trim());
    if (existsSync(fh)) lastFetch = statSync(fh).mtime.toISOString().slice(0, 16).replace('T', ' ');
  } catch {
    lastFetch = null;
  }
  if (hasOrigin && !locale) {
    let ref = null;
    try {
      ref = git(root, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']).trim().replace('refs/remotes/', '');
    } catch {
      for (const c of ['origin/main', 'origin/master']) {
        try {
          git(root, ['rev-parse', '--verify', '--quiet', c]);
          ref = c;
          break;
        } catch {
          // non c'è
        }
      }
    }
    if (ref) {
      let behind = null;
      try {
        behind = Number(git(root, ['rev-list', '--count', `HEAD..${ref}`]).trim());
      } catch {
        behind = null;
      }
      const commit = short(ref);
      return { rev: commit, label: ref, commit, behind, lastFetch, ...(note ? { note } : {}) };
    }
    note = note || 'origin senza ramo di default noto: letto HEAD';
  }
  const commit = short('HEAD');
  return { rev: commit, label: hasOrigin ? 'HEAD' : 'HEAD (senza remote)', commit, behind: null, lastFetch, ...(note ? { note } : {}) };
}

/**
 * File toccati dalle PR aperte del repo su GitHub (0.6-q): una segnalazione su un doc che una PR
 * aperta sta già correggendo non è nuova. Sola lettura (`gh pr list`). `MR_GH_BIN` sostituisce
 * `gh` nei test; con `MR_GH_TOKEN`, `gh` usa il token in sola lettura di MR (`ghEsegui`).
 * @returns {{ ok: boolean, slug?: string, files: Map<string, number[]>, note?: string }}
 */
/**
 * righe del paragrafo della riga n (1-based): stessi confini del contesto del giro, fino a 5 righe
 * prima e 3 dopo, fermandosi a righe vuote, titoli e righe di tabella (0.6-r, verbo legato al nome)
 * @returns {{ lines: string[], at: number }}
 */
export function paragraphOf(ls, n) {
  const row = ls[n - 1] || '';
  if (/^\s*\|/.test(row)) return { lines: [row], at: 0 };
  const acc = [row];
  for (let i = n - 2; i >= 0 && i >= n - 6 && ls[i].trim() && !/^#{1,6}\s/.test(ls[i]) && !/^\s*\|/.test(ls[i]); i--) acc.unshift(ls[i]);
  const at = acc.length - 1;
  for (let i = n; i < ls.length && i < n + 3 && ls[i].trim() && !/^#{1,6}\s/.test(ls[i]) && !/^\s*\|/.test(ls[i]); i++) acc.push(ls[i]);
  return { lines: acc, at };
}

export function openPrFiles(root) {
  const files = new Map();
  let url = '';
  try {
    url = git(root, ['remote', 'get-url', 'origin']).trim();
  } catch {
    return { ok: false, files, note: 'nessun remote origin' };
  }
  const m = url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/);
  if (!m) return { ok: false, files, note: 'origin non è su GitHub' };
  let slug = m[1];
  let rediretto = null;
  const elenco = (s) => ghEsegui(['pr', 'list', '--repo', s, '--state', 'open', '--json', 'number,files,headRefOid', '--limit', '100'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out;
  try {
    out = elenco(slug);
  } catch (err) {
    // 0.6-z16: repo trasferito o rinominato, con origin ancora sul nome vecchio. Si rilegge con il
    // nome attuale (e il token del suo owner), e il report chiede di aggiornare il remote.
    const canon = /Could not resolve to a Repository/i.test(String(err.stderr || '') + String(err.message || '')) ? nomeCanonico(slug) : null;
    if (!canon || canon.toLowerCase() === slug.toLowerCase()) {
      return { ok: false, slug, files, note: `gh non disponibile o errore (${String(err.message).split('\n')[0].slice(0, 80)})` };
    }
    rediretto = { da: slug, a: canon };
    slug = canon;
    try {
      out = elenco(slug);
    } catch (err2) {
      return { ok: false, slug, files, rediretto, note: `repo spostato in ${canon}, PR non lette (${String(err2.message).split('\n')[0].slice(0, 80)})` };
    }
  }
  const heads = new Map(); // numero → commit di testa della PR (0.6-z4: frontmatter in PR)
  try {
    for (const pr of JSON.parse(out || '[]')) {
      if (pr.headRefOid) heads.set(pr.number, pr.headRefOid);
      for (const f of pr.files || []) {
        if (!files.has(f.path)) files.set(f.path, []);
        files.get(f.path).push(pr.number);
      }
    }
  } catch {
    return { ok: false, slug, files, rediretto, note: 'risposta di gh non leggibile' };
  }
  return { ok: true, slug, files, heads, ...(rediretto ? { rediretto } : {}) };
}

/**
 * doc vivi senza frontmatter su origin/<default> che lo hanno in una PR aperta (0.6-z4), senza
 * checkout né fetch: il commit di testa della PR si legge dal repo locale se c'è (l'agente lavora
 * in un worktree dello stesso repo), altrimenti con `gh pr diff` (una chiamata per PR), cercando un
 * `+mr_version:` aggiunto in testa al file.
 * @returns {Array<{doc: string, pr: number}>}
 */
export function frontmatterInPr(root, prs, senza) {
  const out = [];
  if (!prs?.ok || !senza.length) return out;
  const diffs = new Map();
  const diffDi = (n) => {
    if (!diffs.has(n)) {
      try {
        diffs.set(n, ghEsegui(['pr', 'diff', String(n), '--repo', prs.slug], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 }));
      } catch {
        diffs.set(n, '');
      }
    }
    return diffs.get(n);
  };
  const daLeggere = senza.filter((d) => prs.files.has(d));
  const locali = [];
  for (const doc of daLeggere) {
    for (const n of prs.files.get(doc)) {
      const oid = prs.heads?.get(n);
      if (oid) locali.push({ doc, n, ref: `${oid}:${doc}` });
    }
  }
  const blob = leggiBlob(root, locali.map((x) => x.ref));
  const trovati = new Set();
  locali.forEach((x, i) => {
    const fm = blob[i] === null ? null : readFrontmatter(blob[i]);
    if (blob[i] !== null) x.letto = true;
    if (fm && fm.id && !trovati.has(x.doc)) { trovati.add(x.doc); out.push({ doc: x.doc, pr: x.n }); }
  });
  for (const doc of daLeggere) {
    if (trovati.has(doc)) continue;
    for (const n of prs.files.get(doc)) {
      if (locali.some((x) => x.doc === doc && x.n === n && x.letto)) continue;
      const d = diffDi(n);
      const i = d.indexOf(`diff --git a/${doc} b/${doc}\n`);
      if (i < 0) continue;
      const fine = d.indexOf('\ndiff --git ', i + 1);
      const parte = d.slice(i, fine < 0 ? undefined : fine);
      // primo hunk dall'inizio del file con l'apertura del frontmatter e mr_version aggiunti
      if (/^@@ -[01](,\d+)? \+1(,\d+)? @@/m.test(parte) && /^\+---$/m.test(parte) && /^\+mr_version\s*:/m.test(parte)) { out.push({ doc, pr: n }); break; }
    }
  }
  return out;
}

/** una segnalazione per blocco: {doc, affermazioni, severita (il peso), testo} */
/**
 * nomi dei file dell'archivio dei workspace (0.6-z39): base → [path relativi alla cartella che contiene
 * `_code`]. Cammino del filesystem una volta sola, senza cartelle nascoste né node_modules.
 */
function nomiInArchivio(dir) {
  let mappa = null;
  return (base) => {
    if (!mappa) {
      mappa = new Map();
      if (existsSync(dir)) {
        const radice = resolve(dir, '../../..');
        let n = 0;
        const walk = (d, depth) => {
          if (depth > 10 || n > 200000) return;
          let es = [];
          try { es = readdirSync(d, { withFileTypes: true }); } catch { return; }
          for (const e of es) {
            if (e.name.startsWith('.') || e.name === 'node_modules') continue;
            const p = join(d, e.name);
            if (e.isDirectory()) walk(p, depth + 1);
            else if (e.isFile()) {
              n++;
              if (!mappa.has(e.name)) mappa.set(e.name, []);
              mappa.get(e.name).push(relative(radice, p));
            }
          }
        };
        walk(dir, 0);
      }
    }
    return mappa.get(base) || [];
  };
}

function splitSegnalazioni(text) {
  if (!text.trim() || text.trim() === 'Nessuna segnalazione.') return [];
  return text.split('\n\n---\n\n').map((b) => {
    const h = b.match(/^# Segnalazione — (.+): (\d+) affermazioni/m);
    const sev = b.match(/^\*\*(?:Peso|Severita):\*\* (\S+)/m);
    return { doc: h ? h[1] : '?', affermazioni: h ? Number(h[2]) : 0, severita: sev ? sev[1] : '?', testo: b.trim() };
  });
}

function cell(s) {
  return String(s).replace(/\|/g, '\\|');
}

function runGiro(o) {
  o.indice ??= defaultIndice();
  if (!existsSync(o.indice)) {
    console.error(`indice non trovato: ${o.indice}`);
    return 2;
  }
  const all = parseIndice(readFileSync(o.indice, 'utf-8'));
  const excluded = [];
  const chosen = [];
  for (const w of all) {
    if (o.only.length && !o.only.includes(w.slug)) continue;
    if (!w.attivo) excluded.push([w.slug, w.motivo]);
    else if (o.exclude.includes(w.slug)) excluded.push([w.slug, 'escluso con --exclude']);
    else chosen.push(w);
  }

  const today = new Date().toISOString().slice(0, 10);
  let rows = [];
  const notes = [];
  saltatiOltreLimite.clear(); // R13: i file saltati si contano per giro
  const escludi = []; // R12: righe escluse per elenco {slug, repo, fonte, tipi, righe}
  let reposRead = 0;
  const appendix = [];
  const historicalCount = new Map();
  let hofSuperatiN = 0; // hof active ma non gli ultimi del loro agente (0.6-z38)
  let generatiN = 0; // doc con generato_da: fuori dal giro (0.6-z38)
  let affermazioni = 0;
  const refs = []; // [{slug, repo, ...repoRef}]
  const radici = new Map(); // `slug/repo` → {root, rev}: per la lista (0.6-z44)
  const letti = new Set(); // `slug/repo` letti senza errori
  const inCorrezione = []; // [{id, prs}] segnalazioni su doc toccati da una PR aperta (0.6-q)
  // ancore e code_refs (0.6-s): conteggio a parte, mai sommato alle segnalazioni
  const ancore = []; // righe in deriva, spostate, mancanti, non risolvibili
  const ancoreInPr = []; // stesse righe, su doc toccati da una PR aperta
  const ancoreStat = { lette: 0, ok: 0, senzaVerified: 0, docs: new Set(), repos: new Set() };
  // salute dei doc (0.6-x): frontmatter MR dei doc vivi, conteggio a parte
  const salute = []; // [{slug, repo, ...saluteDocs}]
  const prNotes = new Map(); // repo → nota se le PR non si sono potute leggere
  const redirect = new Map(); // repo → { da, a }: origin sul nome vecchio di un repo spostato (0.6-z16)
  // elenchi env (0.6-z9): variabili lette dal codice contro gli elenchi, conteggio a parte
  const elenchiEnv = []; // [{slug, repo, ...confrontoEnv}]
  // altri repo dell'indice (0.6-z37): tutti i repo dei workspace attivi, anche fuori da --only, letti
  // alla loro versione GitHub; per i nomi citati da un doc e che vivono altrove
  const revAltri = new Map();
  const altri = new AltriRepo(all.filter((w) => w.attivo).flatMap((w) => workspaceRepos(w.path).map((x) => x.root)), (root) => {
    if (!revAltri.has(root)) revAltri.set(root, repoRef(root, { locale: o.locale }).rev);
    return revAltri.get(root);
  });
  // 0.6-z39 (fix 5): file con lo stesso nome nell'archivio dei workspace (cartella `_archivio` dei workspace, accanto
  // all'indice di arch), per dire «spostato in» di un path tolto da un repo e finito lì
  const archivio = resolve(dirname(o.indice), '../../_soft/_archivio');
  const nomiArchivio = nomiInArchivio(archivio);
  const spostatoAltrove = (r, escludi) => {
    const k = r.key.replace(/^\.\//, '').replace(/\/+$/, '');
    const base = k.split('/').pop();
    if (!base.includes('.')) return null;
    const trovati = [...altri.conNome(base, escludi), ...nomiArchivio(base)];
    // con le cartelle del path citato, se ce ne sono: «progetto-x/_out/mappa.md»
    const conCartelle = k.includes('/') ? trovati.filter((p) => p.endsWith('/' + k)) : [];
    const scelti = conCartelle.length ? conCartelle : trovati;
    return scelti.length === 1 ? scelti[0] : null;
  };
  for (const w of chosen) {
    const repos = workspaceRepos(w.path);
    if (!repos.length) {
      notes.push(`\`${w.slug}\`: ${existsSync(w.path) ? 'nessun repo git' : 'cartella non trovata'}, saltato`);
      continue;
    }
    // una vista per repo alla versione scelta (origin/<default> di default)
    const views = new Map();
    for (const r of repos) {
      if (views.has(r.root)) continue;
      try {
        const ref = repoRef(r.root, { fetch: o.fetch, locale: o.locale });
        views.set(r.root, new RepoView(r.root, ref.rev));
        refs.push({ slug: w.slug, repo: r.root.split('/').pop(), ...ref });
      } catch (err) {
        notes.push(`\`${w.slug}\` / ${r.root.split('/').pop()}: versione non leggibile (${err.message.split('\n')[0]})`);
      }
    }
    // allow-list centrale del workspace (0.6-k)
    let central = [];
    let centralFile = null;
    if (o.ignoreDir) {
      const f = join(o.ignoreDir, `${w.slug}.ignore`);
      if (existsSync(f)) {
        central = parseIgnore(readFileSync(f, 'utf-8'));
        centralFile = f;
        escludi.push({ slug: w.slug, repo: '(centrale)', fonte: `${basename(f)} (allow-list centrale)`, ...contaRighe(central) });
      }
    }
    const outerRoot = repos.find((x) => x.outer)?.root;
    const testiVivi = []; // testo dei doc vivi del workspace, per «citato in un doc» (0.6-z9)
    const inner = [...views.keys()].filter((root) => root !== outerRoot);
    for (const r of repos) {
      const view = views.get(r.root);
      if (!view) continue;
      const repoName = r.root.split('/').pop();
      const prefix = relative(r.root, r.dir) || '.';
      const docs = [];
      // doc storici per path (hof-*, piani, …): fuori dai claim, ma le loro ancore si leggono (0.6-s:
      // un'ancora è un legame verificato da qualcuno, le trappole di un HOF comprese); le fixture no
      const ancoraOnly = [];
      // doc dentro cartelle codice:<glob> (repo o allow-list centrale): sono della copia esclusa (0.6-m)
      const exDocs = codeExcludes([...(view.hasFile(IGNORE_FILE) ? loadIgnore(view) : []), ...central]);
      const storiciPerPath = []; // [rel, motivo]
      for (const rel of view.listMarkdownUnder(prefix)) {
        if (isSecretPath(rel)) continue;
        if (exDocs.some((r) => r.test(rel))) continue;
        const hist = isGiroHistorical(rel);
        if (hist) {
          storiciPerPath.push([rel, hist]);
          continue;
        }
        docs.push(rel);
      }
      // 0.6-z37 (D, C): status active/draft (o «Stato: aperta» in testa a un doc datato) prevale sul path,
      // come nell'indice dei doc: il doc torna nel giro. Testi letti in blocco
      const testiStorici = view.readFiles(storiciPerPath.filter(([, h]) => !isFixture(h)).map(([rel]) => rel));
      // 0.6-z38: dell'hof di ogni agente si controlla solo l'ultimo; gli altri, anche con status active, sono superati
      const superati = hofSuperati(view.listMarkdownUnder(prefix).filter((rel) => !isSecretPath(rel)), (rel) => dataUltimoCommit(view, rel));
      for (const [rel, hist] of storiciPerPath) {
        if (testiStorici.has(rel) && vivoDichiarato(hist, testiStorici.get(rel))) {
          if (!superati.has(rel)) {
            docs.push(rel);
            continue;
          }
          hofSuperatiN++;
        }
        historicalCount.set(w.slug, (historicalCount.get(w.slug) || 0) + 1);
        if (!isFixture(hist)) ancoraOnly.push(rel);
      }
      // 0.6-z38: log automatici (`generato_da:` nel frontmatter): restano nell'indice, fuori dal giro e dalla salute
      {
        const testiDocs = view.readFiles(docs);
        const generati = new Set(docs.filter((d) => testiDocs.has(d) && generatoDa(testiDocs.get(d))));
        if (generati.size) {
          generatiN += generati.size;
          for (let i = docs.length - 1; i >= 0; i--) if (generati.has(docs[i])) docs.splice(i, 1);
        }
      }
      if (!docs.length && !ancoraOnly.length) continue;
      // repo del codice: mr.repos.yaml del repo del doc, altrimenti mappa per cartella
      let codeFor;
      let map = null;
      try {
        map = RepoMap.load(view, null, null);
      } catch (err) {
        notes.push(`\`${w.slug}\` / ${repoName}: mr.repos.yaml non valido (${err.message.split('\n')[0]}), uso la mappa per cartella`);
      }
      if (map) {
        codeFor = (d) => map.reposFor(d).map((x) => views.get(x.root) || new RepoView(x.root, repoRef(x.root, { locale: o.locale }).rev));
      } else if (r.outer) {
        const code = inner.length ? inner.map((x) => views.get(x)) : [view];
        codeFor = () => code;
      } else {
        const code = [view, ...inner.filter((x) => x !== r.root).map((x) => views.get(x))];
        codeFor = () => code;
      }
      let out;
      const pendingAncore = [];
      try {
        const own = loadIgnore(view);
        const ignore = [...own, ...central];
        if (view.hasFile(IGNORE_FILE)) escludi.push({ slug: w.slug, repo: repoName, fonte: IGNORE_FILE, ...contaRighe(own) });
        const refRow = refs.find((x) => x.slug === w.slug && x.repo === repoName);
        if (refRow) refRow.ignore = [view.hasFile(IGNORE_FILE) ? IGNORE_FILE : null, centralFile].filter(Boolean).join(' + ') || 'nessuno';
        const records = checkDocs(view, docs, { ignore, codeReposFor: codeFor });
        const lines = new Map();
        // testo della riga più le righe precedenti dello stesso paragrafo (un elenco che
        // comincia con «Rimossi:» e va a capo)
        const lineText = (doc, n) => {
          if (!lines.has(doc)) lines.set(doc, view.readFile(doc).split('\n'));
          const ls = lines.get(doc);
          const acc = [ls[n - 1] || ''];
          // riga di tabella: conta solo la riga (le righe sopra sono altre voci, 0.6-j)
          if (/^\s*\|/.test(acc[0])) return acc[0];
          for (let i = n - 2; i >= 0 && i >= n - 6 && ls[i].trim() && !/^#{1,6}\s/.test(ls[i]); i--) acc.unshift(ls[i]);
          // anche le righe dopo, fino a 3, nello stesso paragrafo (0.6-q: «… \`x\` e \`y\` / sono stati
          // tolti il 20/08» va a capo)
          if (!/^#{1,6}\s/.test(acc[acc.length - 1])) {
            for (let i = n; i < ls.length && i < n + 3 && ls[i].trim() && !/^#{1,6}\s/.test(ls[i]) && !/^\s*\|/.test(ls[i]); i++) acc.push(ls[i]);
          }
          return acc.join(' ');
        };
        // intestazione della tabella che contiene la riga (per i registri di lavoro fatto, 0.6-k)
        const tableHeader = (doc, n) => {
          if (!lines.has(doc)) lines.set(doc, view.readFile(doc).split('\n'));
          const ls = lines.get(doc);
          if (!/^\s*\|/.test(ls[n - 1] || '')) return '';
          for (let i = n - 2; i >= 1; i--) {
            if (!/^\s*\|/.test(ls[i])) return '';
            if (/^\s*\|[\s:|-]+\|\s*$/.test(ls[i])) return ls[i - 1] || '';
          }
          return '';
        };
        const meta = { tool: `mr ${MR_VERSION}`, repo: repoName, rev: view.rev };
        const byDoc = new Map(docs.map((d) => [d, codeFor(d)]));
        // 0.6-z39 (fix 2): la causa si cerca nel repo del doc e nei repo annidati che il doc nomina; prima
        // bastava un repo annidato qualunque (portale-b: `last_updated` «causato da» un commit di un'app
        // Android clonata in una sottocartella). Con mr.repos.yaml o per un repo contenitore resta la mappa
        const perCausa = (d) => reposPerCausa(byDoc.get(d) || [], { docRoot: r.root, testo: view.readFile(d), mappa: !!map, contenitore: !!r.outer });
        // nomi che vivono in un altro repo dell'indice (0.6-z37): per i doc di un repo contenitore (GL) tutti
        // gli altri repo, per gli altri doc quelli che il doc nomina
        const altriPer = (claims) => altri.risolvi(claims.map((c) => ({
          ...c,
          contenitore: !!r.outer,
          roots: altri.perDoc({ escludi: [r.root, ...(byDoc.get(c.doc) || []).map((x) => x.root)], contenitore: !!r.outer, testo: view.readFile(c.doc) }),
        })));
        out = toSegnalazioni(meta, records, [], () => view, {
          workspace: w.slug, onlyCaused: true, today, lineText, tableHeader, reposForDoc: (d) => byDoc.get(d), altri: altriPer,
          reposForCauseDoc: perCausa,
          docLines: (doc) => {
            if (!lines.has(doc)) lines.set(doc, view.readFile(doc).split('\n'));
            return lines.get(doc);
          },
          spostato: (rec) => spostatoAltrove(rec, [r.root, ...(byDoc.get(rec.doc) || []).map((x) => x.root)]),
          rawLine: (doc, n) => {
            if (!lines.has(doc)) lines.set(doc, view.readFile(doc).split('\n'));
            return lines.get(doc)[n - 1] || '';
          },
          paragraph: (doc, n) => {
            if (!lines.has(doc)) lines.set(doc, view.readFile(doc).split('\n'));
            return paragraphOf(lines.get(doc), n);
          },
        });
        // salute dei doc: frontmatter MR dei doc vivi (e degli storici per path, solo id e problemi)
        // 0.6-z4: i doc esclusi da una regola doc:/storico: (repo o centrale) non sono vivi; gli storico:
        // contano come storici (id e problemi), i doc: escono del tutto (descrivono un altro repo)
        const regole = [...(view.hasFile(IGNORE_FILE) ? loadIgnore(view) : []), ...central];
        const vivi = docs.filter((d) => !esclusoDaRegola(d, regole));
        const storRegola = docs.filter((d) => esclusoDaRegola(d, regole) === 'regola storico:');
        const sd = saluteDocs(vivi.map((d) => ({ doc: d, text: view.readFile(d) })), today, [...ancoraOnly, ...storRegola].map((d) => ({ doc: d, text: view.readFile(d) })));
        salute.push({ slug: w.slug, repo: repoName, ...sd });
        for (const d of vivi) testiVivi.push(view.readFile(d));
        // ancore e code_refs dei doc che ne hanno, alla stessa versione letta (0.6-s)
        for (const d of [...docs, ...ancoraOnly]) {
          if (!/<!--\s*mr:code\b|^code_refs:/m.test(view.readFile(d))) continue;
          const code = codeFor(d);
          const all = [...new Set([...code, ...views.values()])].filter(Boolean);
          for (const x of refsOfDoc(view, d, code[0], all, ignore).refs) {
            if (x.historical) continue;
            ancoreStat.lette++;
            ancoreStat.docs.add(`${w.slug}/${repoName}/${d}`);
            ancoreStat.repos.add(`${w.slug}/${repoName}`);
            if (x.status === 'ok') ancoreStat.ok++;
            else if (x.status === 'unverified') ancoreStat.senzaVerified++;
            else pendingAncore.push({ ...x, id: `${w.slug}/${repoName}/${d}` });
          }
        }
      } catch (err) {
        notes.push(`\`${w.slug}\` / ${repoName}: errore del tool (${err.message.split('\n')[0]})`);
        continue;
      }
      reposRead++;
      letti.add(`${w.slug}/${repoName}`);
      radici.set(`${w.slug}/${repoName}`, { root: r.root, rev: view.rev });
      for (const a of out.appendix) appendix.push({ ...a, id: `${w.slug}/${repoName}/${a.doc}` });
      const prs = o.senzaPr ? null : openPrFiles(r.root);
      if (prs && !prs.ok) prNotes.set(`${w.slug}/${repoName}`, prs.note);
      if (prs?.rediretto) redirect.set(`${w.slug}/${repoName}`, prs.rediretto);
      // frontmatter che sta in una PR aperta (0.6-z4): il giro legge origin/<default> e non lo vedrebbe
      const sdRepo = salute.find((x) => x.slug === w.slug && x.repo === repoName);
      if (sdRepo) sdRepo.inPr = frontmatterInPr(r.root, prs, sdRepo.senza);
      for (const a of pendingAncore) {
        const inPr = prs?.files.get(a.doc);
        if (inPr) ancoreInPr.push({ ...a, prs: inPr, slug: prs.slug });
        else ancore.push(a);
      }
      for (const s2 of splitSegnalazioni(out.text)) {
        const id = `${w.slug}/${repoName}/${s2.doc}`;
        const inPr = prs?.files.get(s2.doc);
        if (inPr) {
          // già in correzione: fuori dalle prodotte, elencata a parte
          inCorrezione.push({ id, prs: inPr, slug: prs.slug, affermazioni: s2.affermazioni, ws: w.slug, repo: repoName, doc: s2.doc });
          continue;
        }
        affermazioni += s2.affermazioni;
        // titoli interni della segnalazione sotto il titolo del blocco (### id): niente ## nel report
        rows.push({ id, slug: w.slug, repo: repoName, doc: s2.doc, affermazioni: s2.affermazioni, severita: s2.severita, testo: s2.testo, corpo: s2.testo.replace(/^# /m, '#### ').replace(/^## /gm, '##### ') });
      }
    }
    // elenchi env (0.6-z9): per ogni repo del workspace, anche senza doc (cta-backend), contro i suoi
    // file d'esempio o, se non ne ha, contro i doc vivi di tutto il workspace
    const neiDoc = nomiNeiDoc(testiVivi);
    const fatti = new Set();
    for (const r of repos) {
      const root = r.root;
      const v = views.get(root);
      // il workspace è una cartella di un repo più grande (GL): solo quella cartella
      const prefix = v ? relative(root, r.dir) || '.' : '.';
      if (!v || fatti.has(`${root}|${prefix}`)) continue;
      fatti.add(`${root}|${prefix}`);
      try {
        const regole = [...(v.hasFile(IGNORE_FILE) ? loadIgnore(v) : []), ...central];
        const cv = new RepoView(root, v.rev);
        cv.excludeCode(codeExcludes(regole));
        const cfg = loadEnvConfig(cv);
        const letti = nomiLetti(cv, cfg.helpers, prefix);
        const esempi = nomiEsempi(cv, prefix);
        if (!letti.size && !esempi.files.length) continue;
        elenchiEnv.push({ slug: w.slug, repo: root.split('/').pop(), ...confrontoEnv(letti, esempi, neiDoc, { ignore: cfg.ignore, rules: regole, esterni: envFileEsterni(cv, prefix) }) });
      } catch (err) {
        notes.push(`\`${w.slug}\` / ${root.split('/').pop()}: elenchi env non letti (${err.message.split('\n')[0]})`);
      }
    }
  }

  // verifica automatica (0.6-z45): esito e motivo per ogni segnalazione; i probabili falsi positivi escono
  // dalle prodotte e vanno in appendice
  let fpRows = [];
  if (!o.senzaVerifica) {
    for (const r of rows) {
      const rd = radici.get(`${r.slug}/${r.repo}`);
      try {
        r.verifica = rd ? verificaSegnalazione(r, rd) : { esito: 'da verificare', motivo: 'repo non letto' };
      } catch (err) {
        r.verifica = { esito: 'da verificare', motivo: `verifica non riuscita (${String(err.message).split('\n')[0]})` };
      }
    }
    fpRows = rows.filter((r) => r.verifica.esito === 'probabile falso positivo');
    rows = rows.filter((r) => r.verifica.esito !== 'probabile falso positivo');
    affermazioni = rows.reduce((a, r) => a + r.affermazioni, 0);
  }
  const esitiVer = contaEsiti([...rows, ...fpRows]);
  const blocks = rows.map((r) => `### ${r.id}\n\n${r.verifica ? rigaVerifica(r.verifica) + '\n\n' : ''}${r.corpo}`);

  const L = [];
  L.push(`# Giro settimanale MR — ${today}`, '', NON_BLOCCA, '');
  L.push(`Tool: \`mr ${MR_VERSION}\`, \`mr claims --format segnalazione\`, sola lettura. Indice: \`${o.indice}\` (letto, non modificato).`);
  L.push(`Workspace letti: ${chosen.length} · repo letti: ${reposRead} · segnalazioni: ${rows.length} · affermazioni con prova di deriva: ${affermazioni}.`);
  if (o.senzaVerifica) L.push('Verifica automatica: non eseguita (`--senza-verifica`).');
  else L.push(`Verifica automatica: probabile vera ${esitiVer['probabile vera']} · da verificare ${esitiVer['da verificare']} · probabile falso positivo ${esitiVer['probabile falso positivo']} · probabili falsi positivi in appendice: ${fpRows.length}.`);
  L.push(`Ancore (conteggio a parte, sezione «Ancore in deriva»): ${ancoreStat.lette} lette in ${ancoreStat.docs.size} doc · da rileggere: ${ancore.length}.`);
  {
    const v = salute.reduce((a, x) => a + x.vivi, 0);
    const t = salute.reduce((a, x) => a + x.taggati, 0);
    L.push(`Salute dei doc (conteggio a parte, sezione «Salute dei doc»): ${t} doc vivi su ${v} con frontmatter MR (più ${salute.reduce((a, x) => a + (x.inPr || []).length, 0)} in PR aperte), in ${salute.filter((x) => x.taggati).length} repo su ${salute.length}; da aggiornare (review_needed): ${salute.reduce((a, x) => a + (x.daAggiornare || []).length, 0)}.`);
  }
  L.push(`Elenchi env (conteggio a parte, sezione «Elenchi env»): ${elenchiEnv.reduce((a, x) => a + x.non_elencati.length, 0)} variabili lette dal codice e non elencate, ${elenchiEnv.reduce((a, x) => a + x.non_letti.length, 0)} elencate e non lette, in ${elenchiEnv.filter((x) => x.non_elencati.length || x.non_letti.length).length} repo su ${elenchiEnv.length}.`);
  {
    const tot = escludi.reduce((a, x) => a + x.righe, 0);
    const cen = escludi.filter((x) => x.repo === '(centrale)');
    L.push(`Righe escluse per elenco (R12, sezione «Elenchi di esclusione»): ${tot} righe in ${escludi.length} elenchi (allow-list centrale: ${cen.reduce((a, x) => a + x.righe, 0)} righe in ${cen.length} file; \`mr.claims.ignore\` dei repo: ${tot - cen.reduce((a, x) => a + x.righe, 0)} righe in ${escludi.length - cen.length} file).`);
    L.push(`File saltati perché oltre ${+(limiteFile() / 1024 / 1024).toFixed(3)} MB (R13): ${saltatiOltreLimite.size}${saltatiOltreLimite.size ? ' (elenco nella sezione «Elenchi di esclusione»)' : ''}.`);
  }
  L.push(`Regole (0.6-g, 0.6-i): versione GitHub (origin/<default>) di ogni repo; doc storici fuori dal giro (${[...historicalCount.values()].reduce((a, b) => a + b, 0)} doc tolti, di cui ${hofSuperatiN} hof active superati da un hof più recente dello stesso agente: si controlla solo l'ultimo); ${generatiN} log automatici (\`generato_da\`) fuori dal giro e dalla salute; repo del codice dalla mappa (mr.repos.yaml o per cartella); righe che raccontano la rimozione o il passato = storico, righe di esempio fuori; solo affermazioni path/command/env/endpoint/table/identifier con prova di deriva («causato da»: il nome c'era ed è sparito). Le altre ${appendix.length} sono in appendice, non conteggiate.`, '');
  if (excluded.length) L.push(`Esclusi: ${excluded.map(([s, m]) => `\`${s}\` (${m})`).join(', ')}.`, '');
  if (o.senzaPr) L.push('PR aperte: non lette (`--senza-pr`).', '');
  else {
    L.push(`PR aperte: ${inCorrezione.length} segnalazioni su doc già toccati da una PR aperta, elencate in «Già in correzione»: non sono tra le prodotte, e \`--precisione\` le conta come confermate in una riga separata.`);
    if (prNotes.size) L.push(`PR non lette per ${prNotes.size} repo (comportamento come prima, segnalazioni contate): ${[...prNotes].map(([k, v]) => `${k} — ${v}`).join('; ')}.`);
    if (redirect.size) L.push(`Remote origin sul nome vecchio per ${redirect.size} repo (spostati su GitHub; PR lette con il nome attuale): ${[...redirect].map(([k, v]) => `${k} — \`${v.da}\` → \`${v.a}\``).join('; ')}. Da aggiornare nel repo: \`git remote set-url origin https://github.com/<nome attuale>.git\`.`);
    L.push('');
  }
  if (notes.length) L.push('Note:', '', ...notes.map((n) => `- ${n}`), '');
  L.push('## Versioni lette', '');
  L.push(`Ogni repo è letto alla versione indicata con --rev, senza checkout e senza toccare il working tree. Fetch eseguito in questo giro: ${o.fetch && !o.locale ? 'sì' : 'no'}.`, '');
  L.push(`Eccezioni: \`mr.claims.ignore\` del repo${o.ignoreDir ? ` + allow-list centrale \`${o.ignoreDir}/<workspace>.ignore\`` : ' (nessuna allow-list centrale: --ignore-dir non dato)'}.`, '');
  L.push('| workspace | repo | ref | commit | copia locale indietro di | ultimo fetch | eccezioni lette | nota |', '|---|---|---|---|---|---|---|---|');
  for (const r of refs) L.push(`| ${r.slug} | ${cell(r.repo)} | ${r.label} | ${r.commit} | ${r.behind === null ? '—' : r.behind} | ${r.lastFetch || '—'} | ${cell(r.ignore || '— (nessun doc letto)')} | ${r.note ? cell(r.note) : ''} |`);
  L.push('');
  L.push('## Riepilogo', '');
  L.push(`Colonna «esito»: la compila il coordinatore con ${ESITI.map((e) => `\`${e}\``).join(', ')}. \`node tools/mr/giro.mjs --precisione\` dà due numeri: (confermate + già in correzione) / (prodotte + già in correzione), e confermate / prodotte.`, '');
  L.push(`Segnalazioni prodotte: ${rows.length} · già in correzione: ${inCorrezione.length} (contate come confermate).`, '');
  L.push('| id | workspace | repo | doc | affermazioni | peso | esito |', '|---|---|---|---|---|---|---|');
  for (const r of rows) L.push(`| ${cell(r.id)} | ${r.slug} | ${cell(r.repo)} | ${cell(r.doc)} | ${r.affermazioni} | ${r.severita} |  |`);
  if (inCorrezione.length) {
    L.push('', '## Già in correzione (contate come confermate)', '', 'Il doc è toccato da una PR aperta sul suo repo: la correzione c\'è già, manca la merge. Sono derive vere: `--precisione` le conta come confermate, in una riga separata.', '');
    L.push('| id | affermazioni | PR aperte |', '|---|---|---|');
    for (const x of inCorrezione) L.push(`| ${cell(x.id)} | ${x.affermazioni} | ${x.prs.map((n) => `${x.slug}#${n}`).join(', ')} |`);
  }
  L.push('', '## Segnalazioni', '', ...blocks.flatMap((b) => [b, '']));
  L.push(...sezioneAncore(ancore, ancoreInPr, ancoreStat));
  L.push(...sezioneSalute(salute));
  L.push(...sezioneEnv(elenchiEnv));
  L.push(...sezioneEscluse(escludi, [...saltatiOltreLimite.values()]));
  if (!o.senzaVerifica) {
    L.push('## Appendice: probabili falsi positivi (verifica automatica)', '', 'Segnalazioni che la verifica automatica (`lib/verifica.mjs`, solo git in sola lettura) giudica probabili falsi positivi: non sono tra le prodotte, non hanno esito e non entrano nella lista per workspace. Se una è vera, scrivilo ad arch con il commit: serve a tarare le regole.', '');
    if (fpRows.length) {
      L.push('| id | doc | affermazioni | motivo |', '|---|---|---|---|');
      for (const r of fpRows) L.push(`| ${cell(r.id)} | ${cell(r.doc)} | ${r.affermazioni} | ${cell(r.verifica.motivo)} |`);
    } else L.push('Nessuna.');
    L.push('');
  }
  L.push('## Appendice — non conteggiata', '', 'Affermazioni not_found senza prova di deriva (mai esistite nel codice, o vivono in un altro sistema), scartate da una regola (tra parentesi: storico, verbo «…» legato al nome, planned, negato, esempio, opzione) o di un tipo fuori dal giro (tipo). Non sono segnalazioni e non hanno esito.', '');
  const byDoc = new Map();
  for (const a of appendix) {
    if (!byDoc.has(a.id)) byDoc.set(a.id, []);
    byDoc.get(a.id).push(a);
  }
  for (const [id, list] of byDoc) L.push(`- ${cell(id)}: ${list.map((a) => `${a.line} ${a.kind} \`${claimMostrabile(a.claim, a.doc, a.line).replace(/`/g, "'")}\`${motivoBreve(a)}`).join(' · ')}`);
  L.push('');
  const report = L.join('\n');

  let fileReport = null;
  if (o.out) {
    // file scelto da chi lancia il giro (arch: la sua cartella di valutazioni); non sovrascrive
    if (existsSync(o.out)) {
      console.error(`esiste già: ${o.out} (il giro non sovrascrive)`);
      return 2;
    }
    mkdirSync(dirname(resolve(o.out)), { recursive: true });
    writeFileSync(o.out, report + '\n', 'utf-8');
    fileReport = resolve(o.out);
    console.log(`scritto: ${o.out} (${rows.length} segnalazioni)`);
  } else if (o.write) {
    const dir = o.giroDir || GIRO_DIR;
    mkdirSync(dir, { recursive: true });
    // un giro già scritto oggi non si sovrascrive: secondo giro in YYYY-MM-DD-2.md
    let file = join(dir, `${today}.md`);
    for (let n = 2; existsSync(file); n++) file = join(dir, `${today}-${n}.md`);
    writeFileSync(file, report + '\n', 'utf-8');
    fileReport = file;
    console.log(`scritto: ${relative(process.cwd(), file)} (${rows.length} segnalazioni)`);
  } else {
    console.log(report);
  }
  // lista mensile per workspace (0.6-z44): solo se il giro ha scritto il suo report
  if (fileReport && !o.senzaLista) {
    try {
      const esito = scriviListaGiro({ o, fileReport, today, rows, inCorrezione, radici, letti, all, fpRows });
      if (esito.errore) {
        console.error(esito.errore);
        return 2;
      }
      console.log(`lista per workspace: ${esito.file} (${esito.t.aperte} aperte · ${esito.t.nuove} nuove · ${esito.t.chiuse} chiuse · ${esito.t.ignorate} ignorate · ${esito.t.nonMio} non è mio)`);
    } catch (err) {
      console.error(`lista per workspace non scritta: ${String(err.message).split('\n')[0]}`);
    }
  }
  // indice dei doc (0.6-z17): solo da un giro completo che scrive il suo report, così un giro parziale
  // non lascia un indice con metà dei workspace
  if ((o.out || o.write) && !o.only.length && !o.exclude.length && !o.senzaIndice) {
    try {
      const r = costruisciIndice(all, { ignoreDir: o.ignoreDir || null, workspaceRepos });
      console.log(`indice dei doc: ${scriviIndice(r.voci)} (${r.voci.length} doc; \`mr trova <parole>\`)`);
    } catch (err) {
      console.error(`indice dei doc non scritto: ${String(err.message).split('\n')[0]}`);
    }
  }
  return 0;
}

/** casella del proprietario di uno slug, se l'indice di arch la dà nella nota (`casella: x`); altrimenti niente */
function caselleDaIndice(testo) {
  const m = new Map();
  for (const l of testo.split('\n')) {
    const r = l.match(/^\|\s*`([^`]+)`\s*\|[^|]*\|[^|]*\|([^|]*)\|/);
    const c = r && r[2].match(/\bcasella\s*[:=]\s*`?([a-z0-9_-]+)`?/i);
    if (c) m.set(r[1], c[1]);
  }
  return m;
}

/**
 * lista mensile (0.6-z44): `<dir>/AAAA-MM-GG.md` → `<dir>/AAAA-MM-GG-per-workspace.md`. La data del giro è
 * quella del nome del file se c'è, altrimenti oggi. Lista precedente: `--lista-precedente`, o la
 * `*-per-workspace.md` più recente della stessa cartella con data minore.
 */
function scriviListaGiro({ o, fileReport, today, rows, inCorrezione, radici, letti, fpRows = [] }) {
  const nome = basename(fileReport);
  const dir = dirname(fileReport);
  const oggi = dataDaNome(nome) || today;
  const file = join(dir, nome.replace(/\.md$/, '') + '-per-workspace.md');
  if (existsSync(file)) return { errore: `esiste già: ${file} (la lista non si sovrascrive)` };
  let prevFile = null;
  if (o.listaPrecedente) {
    if (!existsSync(o.listaPrecedente)) return { errore: `lista precedente non trovata: ${o.listaPrecedente}` };
    prevFile = resolve(o.listaPrecedente);
  } else {
    const cand = readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}(-\d+)?-per-workspace\.md$/.test(f) && dataDaNome(f) < oggi).sort();
    if (cand.length) prevFile = join(dir, cand[cand.length - 1]);
  }
  const prev = prevFile ? parseLista(readFileSync(prevFile, 'utf-8')) : [];
  const dataPrev = prevFile ? dataDaNome(basename(prevFile)) : null;
  const attuali = rows.map((r) => ({ chiave: chiaveSegnalazione(r.repo, r.doc), slug: r.slug, repo: r.repo, doc: r.doc, seg: riassunto(r.testo, r.affermazioni) }));
  const inPr = new Set(inCorrezione.map((x) => chiaveSegnalazione(x.repo, x.doc)));
  const commitDopo = (riga) => {
    const rd = radici.get(`${riga.slug}/${riga.repo}`);
    if (!rd || !dataPrev || !riga.doc) return null;
    try {
      const out = git(rd.root, ['log', '-1', '--format=%h', `--after=${dataPrev}T23:59:59`, rd.rev || 'HEAD', '--', riga.doc]).trim();
      return /^[0-9a-f]{7,}$/.test(out) ? out.slice(0, 7) : null;
    } catch {
      return null;
    }
  };
  // 0.6-z46: una riga aperta che ora è un probabile falso positivo non si chiude come «segnale sparito»
  const falsiPositivi = new Map(fpRows.map((r) => [chiaveSegnalazione(r.repo, r.doc), String(r.verifica?.motivo || '').replace(/\|/g, '/').slice(0, 120)]));
  const { righe } = avanza(prev, attuali, { oggi, inCorrezione: inPr, letto: (s, r) => letti.has(`${s}/${r}`), commitDopo, falsiPositivi });
  // verifica automatica (0.6-z45): l'esito va nel motivo delle righe aperte senza un motivo scritto a mano
  const ver = new Map(rows.filter((r) => r.verifica).map((r) => [chiaveSegnalazione(r.repo, r.doc), r.verifica]));
  for (const r of righe) {
    const v = ver.get(r.chiave);
    if (v && r.stato === 'aperta' && (!r.motivo.trim() || r.motivo.startsWith('auto:'))) r.motivo = `auto: ${v.esito} (${v.motivo})`;
  }
  const caselle = caselleDaIndice(readFileSync(o.indice, 'utf-8'));
  writeFileSync(file, scriviLista(righe, { oggi, precedente: dataPrev, caselle, tool: `mr ${MR_VERSION}` }) + '\n', 'utf-8');
  return { file, t: totali(righe, oggi) };
}

/**
 * sezione «Salute dei doc» (0.6-x): per repo, doc vivi, con frontmatter MR, senza, vecchi, problemi;
 * i riferimenti (superseded_by, depends_on) si risolvono contro gli id di tutti i repo letti
 */
export function sezioneSalute(salute, maxProblemi = 60) {
  const L = ['## Salute dei doc (conteggio a parte)', ''];
  const ids = new Set(salute.flatMap((x) => x.ids));
  for (const x of salute) {
    x.problemiTutti = [...x.problemi, ...x.riferimenti.filter((r) => !ids.has(r.id)).map((r) => ({ doc: r.doc, problema: `\`${r.campo}\` verso un id che non esiste in nessun repo letto: \`${r.id}\`` }))];
  }
  const v = salute.reduce((a, x) => a + x.vivi, 0);
  const t = salute.reduce((a, x) => a + x.taggati, 0);
  const p = salute.reduce((a, x) => a + x.problemiTutti.length, 0);
  const da = salute.reduce((a, x) => a + (x.daAggiornare || []).length, 0);
  const ip = salute.reduce((a, x) => a + (x.inPr || []).length, 0);
  L.push(`Doc vivi (non storici per il giro): ${v} · con frontmatter MR: ${t} · in PR aperte: ${ip} · senza: ${v - t - ip} · da aggiornare (review_needed): ${da} · problemi nei doc con frontmatter: ${p}.`, '');
  L.push('«In PR aperte»: doc senza frontmatter sul branch di default che lo hanno in una PR aperta (letta dal repo locale o con `gh pr diff`, senza checkout). Si contano a parte: diventano «con frontmatter» quando la PR è mergiata. «Sospesi»: doc con `status: paused` (progetto sospeso), con frontmatter ma mai vecchi né da aggiornare.', '');
  L.push('Non sono segnalazioni: dicono quanta documentazione dichiara cosa è e se è ancora valida. Il frontmatter si propone con la skill `mr-tag` (profilo light, matrix.md §1.8), doc per doc, dall\'agente del workspace. Doc vecchio: l\'agente del workspace lo rilegge; se è ancora vero `mr rivisto <doc> --write` (aggiorna solo `last_updated`), altrimenti lo corregge. Doc da aggiornare: valido, ma l\'agente del workspace ha scritto in \`review_needed\` cosa non è più vero; dopo la correzione \`mr rivisto <doc> --write\` toglie il campo.', '');
  L.push('| workspace | repo | doc vivi | con frontmatter | in PR aperte | senza | vecchi | da aggiornare | sospesi | problemi |', '|---|---|---|---|---|---|---|---|---|---|');
  const rows = [...salute].filter((x) => x.vivi || x.taggatiStorici || (x.daAggiornare || []).length).sort((a, b) => b.vivi - a.vivi || a.slug.localeCompare(b.slug));
  for (const x of rows) L.push(`| ${x.slug} | ${cell(x.repo)} | ${x.vivi} | ${x.taggati}${x.taggatiStorici ? ` (+${x.taggatiStorici} storici)` : ''} | ${(x.inPr || []).length} | ${x.vivi - x.taggati - (x.inPr || []).length} | ${x.vecchi} | ${(x.daAggiornare || []).length} | ${x.sospesi || 0} | ${x.problemiTutti.length} |`);
  const daLista = rows.flatMap((x) => (x.daAggiornare || []).map((q) => `- ${cell(`${x.slug}/${x.repo}/${q.doc}`)}: ${cell(q.motivo)}`));
  if (daLista.length) L.push('', 'Da aggiornare (review_needed), per repo:', '', ...daLista);
  const tutti = rows.flatMap((x) => x.problemiTutti.map((q) => `- ${cell(`${x.slug}/${x.repo}/${q.doc}`)}: ${q.problema}`));
  if (tutti.length) {
    L.push('', `Problemi nei doc con frontmatter${tutti.length > maxProblemi ? ` (i primi ${maxProblemi} su ${tutti.length})` : ''}:`, '', ...tutti.slice(0, maxProblemi));
  }
  L.push('');
  return L;
}

/** righe di un elenco di esclusioni, in totale e per tipo (`senza tipo` = riga senza prefisso) */
function contaRighe(regole) {
  const per = new Map();
  for (const r of regole) per.set(r.kind || 'senza tipo', (per.get(r.kind || 'senza tipo') || 0) + 1);
  return { righe: regole.length, tipi: [...per].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `${k} ${n}`).join(', ') };
}

/**
 * sezione «Elenchi di esclusione» (0.6-z40, R12 e R13 del report di sicurezza): quante righe tolgono
 * segnalazioni, per elenco (chi scrive una riga in `mr.claims.ignore` o nell'allow-list centrale può
 * nascondere una segnalazione: il numero che cresce si nota); e i file oltre il limite di dimensione,
 * saltati e non letti. Il confronto col giro precedente («cresciuto da N») non c'è: manca un
 * riferimento salvato; basta confrontare i conteggi dei report.
 */
export function sezioneEscluse(escludi, saltati) {
  const L = ['## Elenchi di esclusione (conteggio a parte)', ''];
  const tot = escludi.reduce((a, x) => a + x.righe, 0);
  L.push(`Righe che escludono doc, nomi o interi tipi di affermazione dal giro, per elenco: ${tot} in ${escludi.length} elenchi. Non sono segnalazioni. Chi le scrive può nascondere una segnalazione (rischio di integrità, non un danno): un elenco che cresce di colpo si guarda.`, '');
  if (escludi.length) {
    L.push('| workspace | repo | elenco | righe | per tipo |', '|---|---|---|---|---|');
    for (const x of [...escludi].sort((a, b) => b.righe - a.righe || a.slug.localeCompare(b.slug) || a.repo.localeCompare(b.repo))) L.push(`| ${x.slug} | ${cell(x.repo)} | ${cell(x.fonte)} | ${x.righe} | ${cell(x.tipi || '—')} |`);
    L.push('');
  }
  L.push(`File saltati perché oltre ${+(limiteFile() / 1024 / 1024).toFixed(3)} MB (non letti da nessun comando): ${saltati.length}.`, '');
  for (const x of [...saltati].sort((a, b) => `${a.repo}/${a.path}`.localeCompare(`${b.repo}/${b.path}`))) L.push(`- ${cell(x.repo)}: \`${x.path.replace(/`/g, "'")}\`${x.bytes ? ` (${Math.round(x.bytes / 1024 / 1024 * 10) / 10} MB)` : ''}`);
  if (saltati.length) L.push('');
  return L;
}

/**
 * sezione «Elenchi env» (0.6-z9): per repo, variabili lette dal codice e non elencate, elencate e non
 * lette (mr env). Non sono segnalazioni e non entrano nella precisione.
 */
export function sezioneEnv(elenchi, maxNomi = 15) {
  const L = ['## Elenchi env (conteggio a parte)', ''];
  const ne = elenchi.reduce((a, x) => a + x.non_elencati.length, 0);
  const nl = elenchi.reduce((a, x) => a + x.non_letti.length, 0);
  L.push(`Repo con codice che legge variabili o con un file d'esempio: ${elenchi.length} · letti e non elencati: ${ne} · elencati e non letti: ${nl}.`, '');
  L.push('Come `mr env <repo>`: i nomi letti dal codice (process.env, Deno.env.get, os.environ, file di configurazione, `${X}` dei compose) contro l\'elenco. L\'elenco sono i file d\'esempio del repo (.env*.example); senza, i doc vivi del workspace. Non sono segnalazioni e `--precisione` non le conta. Chi agisce: l\'agente del workspace, con `mr env` sul suo repo; un nome voluto fuori elenco va in `env_ignore` di mr.coverage.yaml o come `env:` in mr.claims.ignore.', '');
  L.push('| workspace | repo | elenco | letti | letti e non elencati | di cui citati in un doc | elencati e non letti |', '|---|---|---|---|---|---|---|');
  const rows = [...elenchi].sort((a, b) => (b.non_elencati.length + b.non_letti.length) - (a.non_elencati.length + a.non_letti.length) || a.slug.localeCompare(b.slug));
  for (const x of rows) L.push(`| ${x.slug} | ${cell(x.repo)} | ${x.elenco === 'doc' ? 'doc vivi' : cell(x.esempi.join(', '))} | ${x.letti} | ${x.non_elencati.length} | ${x.non_elencati.filter((y) => y.nota).length} | ${x.non_letti.length} |`);
  const righe = rows.filter((x) => x.non_elencati.length || x.non_letti.length).map((x) => {
    const elenca = (xs) => xs.slice(0, maxNomi).map((y) => `\`${y.nome}\``).join(', ') + (xs.length > maxNomi ? ` (+${xs.length - maxNomi})` : '');
    return `- ${cell(`${x.slug}/${x.repo}`)}: ${[x.non_elencati.length ? `non elencati ${elenca(x.non_elencati)}` : '', x.non_letti.length ? `non letti ${elenca(x.non_letti)}` : ''].filter(Boolean).join(' · ')}`;
  });
  if (righe.length) L.push('', 'Nomi, per repo:', '', ...righe);
  L.push('');
  return L;
}

const ESITI_ANCORE = ['doc da correggere', 'doc ancora vero', 'non valutata'];
const ORDINE_STATI = { missing: 0, moved: 1, drift: 2, unresolvable: 3 };

/** sezione «Ancore in deriva» (0.6-s): una riga per ancora, missing e moved prima, poi drift, poi non risolvibili */
export function sezioneAncore(ancore, inPr, stat) {
  const L = ['## Ancore in deriva (conteggio a parte)', ''];
  const by = (st) => ancore.filter((a) => a.status === st).length;
  L.push(`Ancore e code_refs letti: ${stat.lette} in ${stat.docs.size} doc (${stat.repos.size} repo) · ok ${stat.ok} · senza verified ${stat.senzaVerified} · mancanti ${by('missing')} · spostate ${by('moved')} · in deriva ${by('drift')} · non risolvibili ${by('unresolvable')}.`, '');
  L.push(`Non sono segnalazioni e \`--precisione\` non le conta. Colonna «esito»: ${ESITI_ANCORE.map((e) => `\`${e}\``).join(', ')} (\`giro.mjs --precisione-ancore\`). Chi agisce: l'agente del workspace con \`mr-drift-review\` (rilegge la sezione e il diff, corregge o \`mr verify --write\`).`, '');
  const sorted = [...ancore].sort((a, b) => (ORDINE_STATI[a.status] ?? 9) - (ORDINE_STATI[b.status] ?? 9) || a.id.localeCompare(b.id) || a.line - b.line);
  L.push('| id | riga | sezione | ancora | stato | verified | commit dopo verified | esito |', '|---|---|---|---|---|---|---|---|');
  const commits = (a) => {
    const cs = a.commits || [];
    if (!cs.length) return a.note ? cell(a.note) : '—';
    const shown = cs.slice(0, 3).map((c) => `${c.hash} ${c.date}`).join(', ');
    return cs.length > 3 ? `${shown} (+${cs.length - 3})` : shown;
  };
  for (const a of sorted) {
    const anc = `${a.path}${a.symbol ? `#${a.symbol}` : ''}${a.moved_to ? ` → ${a.moved_to}` : ''}`;
    L.push(`| ${cell(a.id)} | ${a.line} | ${cell(a.section || '')} | ${cell(anc)} | ${a.status} | ${a.verified || '—'} | ${commits(a)} |  |`);
  }
  if (!sorted.length) L.push('| — | | | nessuna ancora da rileggere | | | | |');
  if (inPr.length) {
    L.push('', 'Su doc già toccati da una PR aperta (non nella tabella):', '');
    for (const a of inPr) L.push(`- ${cell(a.id)}:${a.line} \`${a.path}${a.symbol ? `#${a.symbol}` : ''}\` ${a.status} — ${a.prs.map((n) => `${a.slug}#${n}`).join(', ')}`);
  }
  L.push('');
  return L;
}

/** precisione delle ancore (0.6-s): doc da correggere / valutate, dalla sola sezione «Ancore in deriva» */
export function precisioneAncore(texts) {
  let righe = 0;
  const per = Object.fromEntries(ESITI_ANCORE.map((e) => [e, 0]));
  for (const t of texts) {
    const start = t.indexOf('## Ancore in deriva');
    if (start < 0) continue;
    const end = t.indexOf('\n## ', start + 1);
    for (const l of t.slice(start, end < 0 ? undefined : end).split('\n')) {
      const cells = l.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim());
      if (cells.length !== 8 || cells[0] === 'id' || cells[0] === '—' || /^-+$/.test(cells[0])) continue;
      righe++;
      const e = cells[7].toLowerCase();
      if (e in per) per[e]++;
    }
  }
  return { righe, ...per, valutate: per['doc da correggere'] + per['doc ancora vero'] };
}

/** motivo dello scarto nell'appendice (0.6-r: per giudicare gli scarti senza rilanciare il giro) */
export function motivoBreve(a) {
  if (a.reason === 'tipo fuori dal giro') return ' (tipo)';
  if (a.verbo) return ` (verbo «${a.verbo}»)`;
  if (a.reason.startsWith('nessuna prova')) return '';
  const est = a.reason.match(/^external: c'è in (.+?) \(/);
  if (est) return ` (external: ${est[1]})`;
  return ` (${a.reason.split(':')[0]})`;
}

/** precisione in uso dai report del giro: righe del riepilogo con un esito */
export function precisione(texts) {
  let prodotte = 0;
  let inCorrezione = 0;
  const per = Object.fromEntries(ESITI.map((e) => [e, 0]));
  for (const t of texts) {
    const start = t.indexOf('## Riepilogo');
    if (start < 0) continue;
    const end = t.indexOf('\n## ', start + 1);
    for (const l of t.slice(start, end < 0 ? undefined : end).split('\n')) {
      const cells = l.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim());
      if (cells.length !== 7 || cells[0] === 'id' || /^-+$/.test(cells[0])) continue;
      prodotte++;
      const e = cells[6].toLowerCase();
      if (e in per) per[e]++;
    }
    // «Già in correzione» (0.6-w): derive vere con una PR aperta, contate come confermate a parte
    const c = t.indexOf('## Già in correzione');
    if (c >= 0) {
      const cEnd = t.indexOf('\n## ', c + 1);
      for (const l of t.slice(c, cEnd < 0 ? undefined : cEnd).split('\n')) {
        const cells = l.split(/(?<!\\)\|/).slice(1, -1).map((x) => x.trim());
        if (cells.length !== 3 || cells[0] === 'id' || /^-+$/.test(cells[0])) continue;
        inCorrezione++;
      }
    }
  }
  return { prodotte, ...per, valutate: per.confermata + per.scartata, inCorrezione };
}

function reportFiles(o) {
  const dir = o.files.length ? '' : o.giroDir || GIRO_DIR;
  const files = o.files.length ? o.files : existsSync(dir) ? readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}(-\d+)?\.md$/.test(f)).sort() : [];
  return { dir, files, texts: () => files.map((f) => readFileSync(o.files.length ? f : join(dir, f), 'utf-8')) };
}

function runPrecisioneAncore(o) {
  const { dir, files, texts } = reportFiles(o);
  if (!files.length) {
    console.log(`Nessun report in ${relative(process.cwd(), dir) || dir}: lancia prima il giro con --write.`);
    return 0;
  }
  const p = precisioneAncore(texts());
  const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : 'n/a');
  console.log(`Report: ${files.join(', ')}`);
  console.log(`Precisione delle ancore = doc da correggere / valutate = ${p['doc da correggere']}/${p.valutate} (${pct(p['doc da correggere'], p.valutate)})`);
  console.log(`Righe: ${p.righe} · doc da correggere ${p['doc da correggere']} · doc ancora vero ${p['doc ancora vero']} · non valutate ${p['non valutata']} · senza esito ${p.righe - p.valutate - p['non valutata']}`);
  return 0;
}

function runPrecisione(o) {
  // --file <report> (ripetibile) per report salvati con --out; altrimenti i YYYY-MM-DD*.md della cartella
  const dir = o.files.length ? '' : o.giroDir || GIRO_DIR;
  const files = o.files.length ? o.files : existsSync(dir) ? readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}(-\d+)?\.md$/.test(f)).sort() : [];
  if (!files.length) {
    console.log(`Nessun report in ${relative(process.cwd(), dir) || dir}: lancia prima il giro con --write.`);
    return 0;
  }
  const p = precisione(files.map((f) => readFileSync(o.files.length ? f : join(dir, f), 'utf-8')));
  const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : 'n/a');
  console.log(`Report: ${files.join(', ')}`);
  // 0.6-w: le «già in correzione» sono derive vere con una PR aperta: contano come confermate
  const conf = p.confermata + p.inCorrezione;
  const tot = p.prodotte + p.inCorrezione;
  console.log(`Precisione in uso = (confermate + già in correzione) / (prodotte + già in correzione) = ${conf}/${tot} (${pct(conf, tot)})`);
  console.log(`  di cui già in correzione: ${p.inCorrezione} (derive vere con una PR aperta, contate come confermate)`);
  console.log(`  solo le segnalazioni prodotte: confermate / prodotte = ${p.confermata}/${p.prodotte} (${pct(p.confermata, p.prodotte)})`);
  console.log(`Valutate: ${p.valutate}/${p.prodotte} · confermate ${p.confermata} · scartate ${p.scartata} · non valutate ${p['non valutata']} · senza esito ${p.prodotte - p.valutate - p['non valutata']}`);
  console.log(`Precisione sulle sole valutate: ${pct(p.confermata, p.valutate)}`);
  return 0;
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  const o = parseArgs(process.argv.slice(2));
  if (o.error) {
    console.error(o.error);
    process.exitCode = 2;
  } else {
    contaUso('giro'); // 0.6-z41: conteggio locale d'uso (seconda eccezione, CLAUDE.md); mai errori, mai output
    try {
      process.exitCode = o.precisioneAncore ? runPrecisioneAncore(o) : o.precisione ? runPrecisione(o) : runGiro(o);
    } catch (err) {
      console.error(`errore: ${err.message}`);
      process.exitCode = 2;
    }
  }
}
