/**
 * posta.mjs — `mr trova --posta`: la posta degli agenti cercabile, solo su richiesta (0.6-z50).
 *
 * Decisioni di il maintainer e revisione privacy di special (27/12):
 *   - opt-in: la posta si cerca solo con `--posta`, mai mescolata ai doc;
 *   - casella obbligatoria: `MR_CASELLA` deve essere una casella di `sessioni.tsv` (prima colonna;
 *     `MR_SESSIONI_TSV` per i test). Niente ripiego sul nome del repo;
 *   - si cerca in tutte le caselle. «Propri» i messaggi in cui la casella chiamante è destinataria
 *     (cartella) o mittente (nome del file); tutti gli altri sono «altrui». Prima i propri;
 *   - indice separato, `INDICE_POSTA.tsv` accanto a `INDICE_DOC.tsv` (file 600): per ogni messaggio
 *     solo casella, mittente, data e ora, hash4, numero d'ordine e cartella (nuovi/letti). MAI il nome
 *     del file né l'oggetto, che il nome contiene;
 *   - il testo si legge al momento della ricerca; il nome del file si ricostruisce elencando la cartella
 *     e scegliendo il file con data, mittente e hash dell'indice;
 *   - fuori: `allegati/`, `hof-archivio/`, file sciolti fuori da `nuovi/` e `letti/`, ciò che non è
 *     `.md`, `_diario` (e ogni cartella che inizia con `_`), la casella di il maintainer come destinataria,
 *     i nomi con «iud»;
 *   - uscita: propri con la riga, altrui senza riga e con «non aprirlo: chiedi alla casella». Mai path,
 *     nome del file, oggetto, titolo, sezione o testo della riga;
 *   - query con email, telefono, codice fiscale o IBAN (anche scritti a gruppi) rifiutata.
 *
 * Cosa resta scoperto: cercando un nome si sa chi ne ha scritto; è un freno contro l'uso distratto, non
 * una protezione (gli agenti girano con lo stesso utente del Mac e `MR_CASELLA` la dichiara chi chiama).
 */

import { existsSync, readFileSync, readdirSync, statSync, mkdirSync, writeFileSync, renameSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { percorsoIUD } from './iud.mjs';
import { cartellaIndice, datiSensibili, norm, parole, pulito } from './indicedoc.mjs';
import { idDellaQuery, idNelTesto, idNellaRiga } from './trovacorto.mjs';
import { ErroreUso } from './contratto.mjs';

export const INDICE_POSTA_FILE = 'INDICE_POSTA.tsv';
export const COLONNE_POSTA = ['casella', 'mittente', 'data', 'ora', 'hash', 'n', 'cartella'];
export const SESSIONI_TSV = join(homedir(), 'Documents', 'GL', '_code', '_arch', 'tool', 'posta', 'sessioni.tsv');
export const MAX_POSTA = 5;
export const MAX_POSTA_TUTTI = 20;
const CARTELLE = ['nuovi', 'letti'];
// destinataria esclusa: i messaggi a il maintainer restano suoi (quelli che manda restano cercabili)
const DESTINATARIE_ESCLUSE = new Set(['maintainer']);
const CASELLA_OK = /^[a-z0-9][a-z0-9._-]{0,39}$/i;

/** cartella della posta: MR_POSTA_DIR, altrimenti ~/Documents/GL/_posta */
export function cartellaPosta(env = process.env) {
  return env.MR_POSTA_DIR || join(homedir(), 'Documents', 'GL', '_posta');
}

/** caselle valide: prima colonna di sessioni.tsv (righe # commenti); Set vuoto se manca */
export function caselleValide(file = process.env.MR_SESSIONI_TSV || SESSIONI_TSV) {
  if (percorsoIUD(file)) return new Set();
  let testo;
  try { testo = readFileSync(file, 'utf-8'); } catch { return new Set(); }
  const out = new Set();
  for (const riga of testo.split('\n')) {
    if (!riga.trim() || riga.trimStart().startsWith('#')) continue;
    const c = riga.split('\t')[0].trim();
    if (CASELLA_OK.test(c)) out.add(c);
  }
  return out;
}

/** la casella chiamante, o un errore chiaro (exit 2 in main) */
export function casellaChiamante(env = process.env) {
  const c = String(env.MR_CASELLA ?? '').trim();
  const file = env.MR_SESSIONI_TSV || SESSIONI_TSV;
  if (!c) throw new ErroreUso('trova --posta: serve MR_CASELLA=<tua casella> (una casella di sessioni.tsv). Senza casella la posta non si cerca.');
  const valide = caselleValide(file);
  if (!valide.size) throw new ErroreUso(`trova --posta: elenco delle caselle non leggibile (${file}).`);
  if (!valide.has(c)) throw new ErroreUso(`trova --posta: «${pulito(c, 40)}» non è una casella di sessioni.tsv. Usa MR_CASELLA=<tua casella>.`);
  return c;
}

const HASH = /^[0-9a-f]{4}$/;
/**
 * parti del nome `AAAAMMGG-HHMMSS_<mittente>_<oggetto>-<hash4>.md` (l'hash manca nei messaggi più
 * vecchi). Ritorna solo data, ora, mittente e hash: l'oggetto non esce mai da qui.
 */
export function partiNome(nome) {
  const m = String(nome).match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})_([^_/]+)_.*\.md$/);
  if (!m) return null;
  const h = nome.match(/-([0-9a-z]{4})\.md$/);
  return {
    data: `${m[1]}-${m[2]}-${m[3]}`,
    ora: `${m[4]}:${m[5]}:${m[6]}`,
    mittente: m[7],
    hash: h && HASH.test(h[1]) ? h[1] : '',
  };
}

// «iud» come parola a sé nel nome (separata da _ - . o ai bordi): non «chiude», «giudizio»
const conIud = (s) => /(^|[^a-z0-9])iud([^a-z0-9]|$)/i.test(String(s));

/**
 * voci dell'indice della posta
 * @returns {{voci: object[], esclusi: Record<string, number>, caselle: number}}
 */
export function costruisciIndicePosta(dir = cartellaPosta(), { escluse = DESTINATARIE_ESCLUSE } = {}) {
  const fuori = new Set(escluse);
  const voci = [];
  const esclusi = {};
  const conta = (k, n = 1) => { if (n) esclusi[k] = (esclusi[k] || 0) + n; };
  if (percorsoIUD(dir) || !existsSync(dir)) return { voci, esclusi, caselle: 0 };
  let caselle = 0;
  for (const c of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!c.isDirectory()) { conta('file sciolti'); continue; }
    if (c.name.startsWith('_') || c.name.startsWith('.')) { conta('cartelle _ (diario)'); continue; }
    if (conIud(c.name)) { conta('iud'); continue; }
    const base = join(dir, c.name);
    const dentro = readdirSync(base, { withFileTypes: true });
    if (fuori.has(c.name)) {
      for (const s of CARTELLE) { try { conta('casella esclusa (destinataria)', readdirSync(join(base, s)).length); } catch { /* manca */ } }
      continue;
    }
    caselle++;
    for (const e of dentro) {
      if (CARTELLE.includes(e.name) && e.isDirectory()) continue;
      if (e.name === 'allegati') { conta('allegati/'); continue; }
      if (e.name === 'hof-archivio') { conta('hof-archivio/'); continue; }
      conta('file sciolti');
    }
    for (const s of CARTELLE) {
      let nomi;
      try { nomi = readdirSync(join(base, s), { withFileTypes: true }); } catch { continue; }
      const visti = new Map();
      for (const f of nomi.sort((a, b) => a.name.localeCompare(b.name))) {
        if (!f.isFile()) { conta('non .md'); continue; }
        if (!f.name.endsWith('.md')) { conta('non .md'); continue; }
        if (conIud(f.name)) { conta('iud'); continue; }
        const p = partiNome(f.name);
        if (!p) { conta('nome non riconosciuto'); continue; }
        if (conIud(p.mittente)) { conta('iud'); continue; }
        // numero d'ordine tra i file con la stessa data, mittente e hash (per i messaggi senza hash)
        const k = `${p.data}|${p.ora}|${p.mittente}|${p.hash}`;
        const n = (visti.get(k) || 0) + 1;
        visti.set(k, n);
        voci.push({ casella: c.name, mittente: p.mittente, data: p.data, ora: p.ora, hash: p.hash, n: String(n), cartella: s });
      }
    }
  }
  return { voci, esclusi, caselle };
}

export function toTsvPosta(voci) {
  return [COLONNE_POSTA.join('\t'), ...voci.map((v) => COLONNE_POSTA.map((k) => pulito(v[k])).join('\t'))].join('\n') + '\n';
}

export function leggiIndicePosta(file) {
  const righe = readFileSync(file, 'utf-8').split('\n').filter((l) => l && !l.startsWith('#'));
  const head = (righe.shift() || '').split('\t');
  if (head.join('\t') !== COLONNE_POSTA.join('\t')) throw new Error('intestazione dell\'indice della posta inattesa');
  return righe.map((l) => {
    const c = l.split('\t');
    return Object.fromEntries(COLONNE_POSTA.map((k, i) => [k, c[i] ?? '']));
  });
}

/** scrive l'indice della posta (temporaneo e rename, 600); ritorna il path */
export function scriviIndicePosta(voci, dir = cartellaIndice()) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, INDICE_POSTA_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, toTsvPosta(voci), { encoding: 'utf-8', mode: 0o600 });
  renameSync(tmp, file);
  try { chmodSync(file, 0o600); } catch { /* file system senza permessi posix */ }
  return file;
}

/**
 * l'indice della posta va rigenerato? Stessa logica dell'indice dei doc: manca, ha più di un giorno o
 * una cartella nuovi/letti è cambiata dopo (un messaggio arrivato o spostato cambia la mtime della
 * cartella), senza il limite dei 10 minuti dei doc. Solo stat.
 */
export function motivoRinnovoPosta(file, dir = cartellaPosta()) {
  if (!existsSync(file)) return 'mancava';
  const t = statSync(file).mtime.getTime();
  if (Date.now() - t > 86400000) return 'aveva più di un giorno';
  // niente limite dei 10 minuti (R2 di special, 27/12): un messaggio appena spostato in letti/ deve ritrovarsi,
  // e l'indice della posta si rifà in meno di 0,1 s
  try {
    for (const c of readdirSync(dir)) {
      if (c.startsWith('_') || c.startsWith('.') || conIud(c)) continue;
      for (const s of CARTELLE) {
        try { if (statSync(join(dir, c, s)).mtime.getTime() > t) return 'posta nuova o spostata dopo l\'indice'; } catch { /* manca */ }
      }
    }
  } catch { /* cartella della posta assente */ }
  return null;
}

/** il file di una voce, ricostruito elencando la cartella (mai salvato nell'indice); null se sparito */
export function fileDellaVoce(v, dir = cartellaPosta(), cache = new Map()) {
  const cart = join(dir, v.casella, v.cartella);
  let nomi = cache.get(cart);
  if (!nomi) {
    try { nomi = readdirSync(cart).filter((f) => f.endsWith('.md') && !conIud(f)).sort(); } catch { nomi = []; }
    cache.set(cart, nomi);
  }
  const pref = `${v.data.replace(/-/g, '')}-${v.ora.replace(/:/g, '')}_${v.mittente}_`;
  const candidati = nomi.filter((f) => {
    if (!f.startsWith(pref)) return false;
    const p = partiNome(f);
    return p && p.mittente === v.mittente && p.hash === v.hash;
  });
  const f = candidati[Number(v.n || 1) - 1];
  return f ? join(cart, f) : null;
}

/**
 * la query si può cercare nella posta? Rifiuta email, telefono, codice fiscale, IBAN o forme di segreto,
 * anche scritti a gruppi (controllo anche senza spazi, punti e trattini). Ritorna il motivo o null.
 */
export function queryRifiutata(q) {
  // NFKC: cifre a larghezza piena e simili tornano normali (M1 di special, 27/12)
  let s = String(q ?? '').normalize('NFKC');
  // gli sha (7-40 esadecimali con almeno una lettera e una cifra, parola intera) non sono segreti: si tolgono
  // prima dei controlli (R1 di special). Gli altri id no: «#3331234567» resta un telefono.
  // 0.6-z51: non come sha due lettere esadecimali seguite da sole cifre (IBAN tedesco o belga senza spazi)
  s = s.replace(/(?<![0-9a-z])(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{7,40}(?![0-9a-z])/gi, (w) => (/^[a-f]{2}\d{12,}$/i.test(w) ? w : ' '));
  if (datiSensibili(s)) return 'la ricerca contiene un dato personale o un segreto';
  const compatta = s.replace(/[\s.\-/()_,]+/g, '');
  const TEL = /(?:\+|00)\d{8,}|(?<!\d)3\d{8,9}(?!\d)|(?<!\d)0\d{8,10}(?!\d)/;
  const CF = /[A-Z]{6}\d{2}[A-EHLMPR-T]\d{2}[A-Z]\d{3}[A-Z]/i;
  if (TEL.test(compatta) || CF.test(compatta) || /@/.test(compatta)) return 'la ricerca contiene un dato personale (scritto a gruppi)';
  // IBAN a gruppi: solo se comincia a inizio parola e ha almeno 12 cifre (R1: «del 27 dicembre …» non è un IBAN)
  for (const m of s.matchAll(/(?<![A-Za-z0-9])[A-Za-z]{2}\d{2}(?:[\s.\-_,]?[A-Za-z0-9]){11,30}/g)) {
    if ((m[0].match(/\d/g) || []).length >= 12) return 'la ricerca contiene un dato personale (scritto a gruppi)';
  }
  return null;
}

/**
 * cerca nella posta: tutte le parole (minuscole, senza accenti) e gli id alla lettera nello stesso
 * messaggio. Per ogni messaggio: proprio o altrui e, solo per i propri, la prima riga con più parole.
 * @param {object[]} voci - indice della posta
 * @param {string} q
 * @param {{casella: string, dir?: string, leggi?: Function}} o
 */
export function cercaPosta(voci, q, { casella, dir = cartellaPosta(), leggi = (p) => readFileSync(p, 'utf-8') }) {
  const { ids, resto } = idDellaQuery(q);
  const ps = parole(resto.join(' '));
  if (!ids.length && !ps.length) throw new ErroreUso('trova --posta: indica almeno una parola o un id');
  const cache = new Map();
  const trovati = [];
  for (const v of voci) {
    const f = fileDellaVoce(v, dir, cache);
    if (!f || percorsoIUD(f)) continue;
    let testo;
    try { testo = leggi(f); } catch { continue; }
    if (!ids.every((x) => idNelTesto(x, testo))) continue;
    // norm (senza accenti) solo se serve: è la parte lenta su migliaia di messaggi
    const basso = testo.toLowerCase();
    if (!ps.every((p) => basso.includes(p)) && (!/[^\x00-\x7f]/.test(testo) || !ps.every((p) => norm(testo).includes(p)))) continue;
    const proprio = v.casella === casella || v.mittente === casella;
    let riga = null;
    if (proprio) {
      const righe = testo.replace(/\r\n?/g, '\n').split('\n');
      let meglio = -1;
      for (let i = 0; i < righe.length; i++) {
        const l = righe[i];
        const ln = norm(l);
        const k = ids.filter((x) => idNellaRiga(x, l)).length + ps.filter((p) => ln.includes(p)).length;
        if (k > meglio) { meglio = k; riga = i + 1; }
      }
    }
    trovati.push({ casella: v.casella, mittente: v.mittente, data: v.data, ora: v.ora, hash: v.hash, proprio, riga });
  }
  trovati.sort((a, b) => Number(b.proprio) - Number(a.proprio) || `${b.data} ${b.ora}`.localeCompare(`${a.data} ${a.ora}`) || a.casella.localeCompare(b.casella));
  return { parole: ps, per_id: ids.map((x) => x.id), totale: trovati.length, propri: trovati.filter((t) => t.proprio).length, risultati: trovati };
}

/** una riga di risultato: mai path, nome del file, oggetto o testo */
export function rigaPosta(t) {
  const quando = `${t.data} ${t.ora.slice(0, 5)}`;
  const h = t.hash || 'senza hash';
  const testa = `${pulito(t.casella, 40)} ← ${pulito(t.mittente, 40)}, ${quando}, ${h}`;
  return t.proprio ? `${testa}, riga ${t.riga}` : `${testa} — non aprirlo: chiedi alla casella ${pulito(t.casella, 40)}`;
}

export function postaToMarkdown(r, { tutti = false } = {}) {
  const max = tutti ? MAX_POSTA_TUTTI : MAX_POSTA;
  const scelti = r.risultati.slice(0, max);
  const L = [];
  if (r.rinnovo?.errore) L.push(`⚠️ Rinnovo dell'indice della posta fallito: cerco in quello del ${r.indice_del}.`);
  if (!scelti.length) {
    L.push(`posta: nessun messaggio (${r.messaggi_indice} nell'indice)`);
    return L.join('\n');
  }
  L.push(`posta: ${scelti.length} di ${r.totale} (propri: ${r.propri})`);
  L.push(...scelti.map(rigaPosta));
  if (r.totale > scelti.length && !tutti) L.push(`altri ${r.totale - scelti.length}: aggiungi --tutti (al massimo ${MAX_POSTA_TUTTI})`);
  return L.join('\n');
}
