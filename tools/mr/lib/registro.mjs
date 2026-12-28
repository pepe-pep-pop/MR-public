/**
 * registro.mjs — di chi è un repo, dal registro dei repo di arch (0.6-z54).
 *
 * Il registro è un TSV di arch (repo, proprietario, gestione, chi_unisce, merge_pubblica, casella,
 * standard, stato): si legge e basta, una volta per invocazione. File assente, illeggibile o senza
 * righe valide: null, e chi lo usa non stampa niente in più (uscita identica a prima).
 *
 * Usi:
 *   - `mr trova` e `mr impact` aggiungono una nota corta solo quando serve: repo non nostro
 *     (gestione diversa da «noi»), riga non confermata, repo fuori dal registro;
 *   - `mr stato` confronta il CLAUDE.md (o AGENTS.md) alla radice del repo con il registro, solo
 *     sui campi strutturati: chi unisce (anche con la frase fissa del merge dello standard di arch)
 *     e cosa pubblica il merge. Niente confronto a significato.
 *
 * «Da verificare» sotto merge_pubblica vale come sì (regola dello standard di arch del 27/12).
 * Sola lettura: legge il registro, i CLAUDE.md/AGENTS.md e il remote origin (git config).
 */

import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { percorsoIUD } from './iud.mjs';
import { pulito } from './indicedoc.mjs';

/** posizione abituale del registro di arch; MR_REGISTRO_TSV per i test */
export const REGISTRO_TSV = join(homedir(), 'Documents', 'GL', '_code', '_arch', '_protocolli', 'collaborazione', 'registro-repo.tsv');
export const COLONNE_REGISTRO = ['repo', 'proprietario', 'gestione', 'chi_unisce', 'merge_pubblica', 'casella', 'standard', 'stato'];
// senza queste una riga non dice niente di utile: si scarta (e si conta)
const OBBLIGATORIE = ['repo', 'proprietario', 'gestione', 'stato'];
const CORTO = 60;

// ---------------------------------------------------------------------------------------------
// lettura

/**
 * Il registro: { file, righe: Map(slug minuscolo → riga), scartate: [{n, motivo}] }, oppure null
 * se il file manca, non si legge o non ha nessuna riga valida. Le righe che iniziano con # e quelle
 * vuote si saltano; l'intestazione (se c'è) decide l'ordine delle colonne.
 */
export function leggiRegistro(file = process.env.MR_REGISTRO_TSV || REGISTRO_TSV) {
  if (!file || percorsoIUD(file)) return null;
  let testo;
  try { testo = readFileSync(file, 'utf-8'); } catch { return null; }
  let colonne = COLONNE_REGISTRO;
  const righe = new Map();
  const scartate = [];
  testo.split(/\r?\n/).forEach((linea, i) => {
    if (!linea.trim() || linea.trimStart().startsWith('#')) return;
    const celle = linea.split('\t').map((c) => c.trim());
    if (celle[0].toLowerCase() === 'repo' && celle.includes('proprietario')) { colonne = celle.map((c) => c.toLowerCase()); return; }
    const r = {};
    colonne.forEach((c, k) => { r[c] = celle[k] ?? ''; });
    const manca = OBBLIGATORIE.filter((c) => !r[c]);
    if (manca.length) { scartate.push({ n: i + 1, motivo: `campi vuoti o assenti: ${manca.join(', ')}` }); return; }
    const slug = normalizzaSlug(r.repo);
    if (!slug) { scartate.push({ n: i + 1, motivo: 'repo non nella forma proprietario/nome' }); return; }
    if (righe.has(slug)) { scartate.push({ n: i + 1, motivo: `repo ripetuto: ${pulito(r.repo, CORTO)}` }); return; }
    righe.set(slug, { ...r, n: i + 1 });
  });
  return righe.size ? { file, righe, scartate } : null;
}

/** «Owner/Nome» o un URL → «owner/nome» minuscolo, senza .git; null se non è riconoscibile */
export function normalizzaSlug(s) {
  const t = String(s || '').trim().replace(/\/+$/, '').replace(/\.git$/i, '');
  const m = t.match(/(?:^|[:/])([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)$/);
  return m ? m[1].toLowerCase() : null;
}

/**
 * slug dall'URL del remote: ssh (git@host:o/r.git), https, ssh://, con .git e / finali. Un remote
 * che è un path locale (assoluto, relativo, dalla home, file://, con la lettera del disco) non ha uno slug: null (0.6-z54, rilievo 3).
 */
export function slugDaUrl(url) {
  const u = String(url || '').trim();
  const remoto = /^[a-z][a-z0-9+.-]*:\/\/[^/]+\//i.test(u) && !/^file:/i.test(u);
  const scp = /^[^\s/:@]+@[^\s/:]+:(?!\/)/.test(u) || /^[A-Za-z0-9.-]+\.[A-Za-z]{2,}:(?!\/)/.test(u);
  return remoto || scp ? normalizzaSlug(u) : null;
}

// ---------------------------------------------------------------------------------------------
// dal path al repo

const cacheRadici = new Map();
const cacheSlug = new Map();

/** la radice git più vicina sopra il path (cartella con .git, dir o file di un worktree), o null */
export function radiceGit(percorso) {
  let d = percorso;
  try { if (!statSync(d).isDirectory()) d = dirname(d); } catch { d = dirname(d); }
  const visti = [];
  let trovata = null;
  for (; ; d = dirname(d)) {
    if (cacheRadici.has(d)) { trovata = cacheRadici.get(d); break; }
    visti.push(d);
    if (existsSync(join(d, '.git'))) { trovata = d; break; }
    if (d === dirname(d)) break;
  }
  for (const v of visti) cacheRadici.set(v, trovata);
  return trovata;
}

/** slug del remote origin di una radice git (git config, sola lettura), o null */
export function slugDiRadice(radice) {
  if (!radice) return null;
  if (!cacheSlug.has(radice)) {
    let s = null;
    if (!percorsoIUD(radice)) {
      try {
        const url = execFileSync('git', ['-C', radice, 'config', '--get', 'remote.origin.url'], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] });
        s = slugDaUrl(url);
      } catch { s = null; }
    }
    cacheSlug.set(radice, s);
  }
  return cacheSlug.get(radice);
}

/**
 * Il repo di un path nel registro: null se il registro manca, se il path non sta in un repo git o se
 * il repo non ha un origin; altrimenti { slug, riga } (riga null = repo non nel registro).
 */
export function repoNelRegistro(percorso, registro) {
  if (!registro) return null;
  const slug = slugDiRadice(radiceGit(percorso));
  if (!slug) return null;
  return { slug, riga: registro.righe.get(slug) || null };
}

// ---------------------------------------------------------------------------------------------
// note corte

const nostroConfermato = (r) => r.gestione.toLowerCase() === 'noi' && r.stato.toLowerCase() === 'confermato';
const daConfermare = (r) => (r.stato.toLowerCase() === 'confermato' ? '' : `, ${pulito(r.stato, 20)}`);

/** la nota per `mr trova` (dopo «· chi: …»), o null quando non serve */
export function notaTrova(info) {
  if (!info) return null;
  if (!info.riga) return 'repo non nel registro: solo lettura e proposte';
  const r = info.riga;
  if (nostroConfermato(r)) return null;
  return `repo di ${pulito(r.proprietario, 30)}${daConfermare(r)}, unisce ${pulito(r.chi_unisce, CORTO) || '?'}`;
}

/** la nota per `mr impact` (intestazione; tra parentesi in coda a --riga), o null quando non serve */
export function notaImpact(info) {
  if (!info) return null;
  if (!info.riga) return 'repo non nel registro: solo lettura e proposte';
  const r = info.riga;
  if (nostroConfermato(r)) return null;
  return `repo di ${pulito(r.proprietario, 30)}${daConfermare(r)}: proponi, non mergiare`;
}

// ---------------------------------------------------------------------------------------------
// CLAUDE.md / AGENTS.md contro il registro

/**
 * «sì» | «no» | null. «Da verificare» vale come sì. No: una negazione in testa («no», «niente»,
 * «nessuna …») o «non pubblica» in qualunque punto. Sì: «sì» in testa o «pubblica» senza negazione.
 * Il resto («dipende», «vedi sotto») non si confronta: null (0.6-z54, rilievo 2).
 */
export function pubblicaClasse(s) {
  const t = String(s || '').toLowerCase().replace(/[*_`«»"]/g, '').trim();
  if (!t) return null;
  if (/^da verificare\b/.test(t)) return 'sì';
  if (/^(no|niente|nulla|nessun[oa]?)\b/.test(t) || /\bnon\s+(?:\S+\s+){0,2}pubblica/.test(t)) return 'no';
  if (/^s[iì](?!\p{L})/u.test(t) || /pubblica/.test(t)) return 'sì';
  return null;
}

/** chi unisce, ridotto al primo nome: null se il valore non si confronta (vuoto, misto, da chiedere) */
export function chiPrincipale(s) {
  let t = String(s || '').toLowerCase().replace(/[*_`«»"]/g, '').trim();
  t = t.replace(/^(solo|anche)\s+/, '');
  // «arch con l'ok di …», «arch dopo il sì di …»: conta chi unisce, non la condizione (0.6-z54, rilievo 1)
  t = t.split(/[,;(]|\s+(?:con|dopo|previo|avvisando|se|quando)\s/)[0].trim().replace(/\.$/, '');
  if (!t || t.includes(':') || /^da (chiedere|chiarire|verificare|decidere)/.test(t)) return null;
  return t;
}

const pulisciRiga = (l) => l.replace(/[*_`]/g, '').replace(/^\s*(?:[-+>]\s+|\d+[.)]\s+)*/, '').replace(/\s+/g, ' ').trim();
// la frase fissa del merge dello standard di arch («… mergia solo arch con ok di <chi>; …»)
const FRASE_MERGE = /mergia solo arch,? con (?:l')?ok di [^\s;,.]+/i;
const CAMPO_CHI = /^(?:chi unisce|chi mergia|chi fa il merge)\s*:\s*(.*)$/i;
const CAMPO_PUBBLICA = /^(?:cosa pubblica il merge|il merge pubblica)\s*:\s*(.*)$/i;

/**
 * I campi strutturati di un CLAUDE.md/AGENTS.md: [{campo, valore, n}] (n = riga, da 1).
 * campo «chi unisce» con valore «arch» quando c'è la frase fissa del merge.
 */
export function campiIstruzioni(testo) {
  const L = String(testo || '').split(/\r?\n/);
  const out = [];
  L.forEach((grezza, i) => {
    const l = pulisciRiga(grezza);
    if (FRASE_MERGE.test(l)) out.push({ campo: 'chi unisce', valore: 'arch', testo: 'frase fissa del merge', n: i + 1 });
    let m = l.match(CAMPO_CHI);
    if (m && m[1]) out.push({ campo: 'chi unisce', valore: m[1], testo: m[1], n: i + 1 });
    m = l.match(CAMPO_PUBBLICA);
    if (m) {
      let v = m[1];
      // «Cosa pubblica il merge:» con la risposta nelle righe sotto: vale la prima non vuota
      for (let k = i + 1; !v && k < L.length && k <= i + 3; k++) v = pulisciRiga(L[k]);
      if (v) out.push({ campo: 'cosa pubblica il merge', valore: v, testo: v, n: i + 1 });
    }
  });
  return out;
}

/**
 * Confronto con la riga del registro. file: [{path (da mostrare), testo}] alla radice del repo.
 * @returns {{ disaccordi: Array<{repo, campo, registro, istruzioni, dove}>, note: string[] }}
 */
export function confrontaIstruzioni(riga, file) {
  const disaccordi = [];
  const note = [];
  if (!riga) return { disaccordi, note };
  const nostro = riga.gestione.toLowerCase() === 'noi';
  // repo di un collega senza nostro CLAUDE.md: niente da chiedere (il nostro standard non va nei loro repo)
  if (!file.length) {
    if (nostro) note.push('nessun CLAUDE.md né AGENTS.md alla radice del repo: niente da confrontare');
    return { disaccordi, note };
  }
  const chiReg = chiPrincipale(riga.chi_unisce);
  const pubReg = pubblicaClasse(riga.merge_pubblica);
  let frase = false;
  for (const f of file) {
    for (const c of campiIstruzioni(f.testo)) {
      const dove = `${f.path}:${c.n}`;
      if (c.campo === 'chi unisce') {
        if (c.testo === 'frase fissa del merge') frase = true;
        const v = chiPrincipale(c.valore);
        if (!v) continue;
        if (!chiReg) { note.push(`${dove}: chi unisce nel registro non si confronta («${pulito(riga.chi_unisce, CORTO)}»)`); continue; }
        if (v !== chiReg) disaccordi.push({ repo: riga.repo, campo: 'chi unisce', registro: pulito(riga.chi_unisce, CORTO), istruzioni: pulito(c.testo, CORTO), dove });
      } else {
        const v = pubblicaClasse(c.valore);
        if (!v || !pubReg) continue;
        if (v !== pubReg) disaccordi.push({ repo: riga.repo, campo: 'cosa pubblica il merge', registro: `${pulito(riga.merge_pubblica, CORTO)}${/^da verificare/i.test(riga.merge_pubblica) ? ' (vale come sì)' : ''}`, istruzioni: pulito(c.testo, CORTO), dove });
      }
    }
  }
  if (nostro && !frase) note.push('la frase fissa del merge non c\'è (standard di arch): non è un disaccordo');
  return { disaccordi, note };
}
