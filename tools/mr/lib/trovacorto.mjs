/**
 * trovacorto.mjs — `mr trova` corto, «chi se ne occupa» e ricerca per id (0.6-z48).
 *
 * Di default `trova` stampa al massimo 3 risultati in 5 righe, una riga per doc con la casella della
 * posta che se ne occupa; `--tutti` dà l'output lungo di prima. Una query con un id (PR, sha, task
 * ClickUp, `wf-123`) cerca la stringa esatta nel testo dei doc e stampa `path:riga`, mai il testo.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { percorsoIUD } from './iud.mjs';
import { pulito, inOut, idNelTesto, idNellaRiga } from './indicedoc.mjs';

export { idNelTesto, idNellaRiga };

/** registro delle caselle di arch: cartella <TAB> caselle (separate da virgola) */
export const AGENTI_TSV = join(homedir(), 'Documents', 'GL', '_code', '_arch', 'tool', 'posta', 'agenti.tsv');
const RADICE_GL = join(homedir(), 'Documents', 'GL');

export const MAX_CORTO = 3;
export const MAX_ID = 5;
const RIGHE_MAX = 5;
const TITOLO_CORTO = 80;

// ---------------------------------------------------------------------------------------------
// chi se ne occupa

/** [{cartella, casella}] da agenti.tsv (MR_AGENTI_TSV per i test); [] se manca. Sola lettura. */
export function leggiCaselle(file = process.env.MR_AGENTI_TSV || AGENTI_TSV) {
  if (percorsoIUD(file)) return [];
  let testo;
  try { testo = readFileSync(file, 'utf-8'); } catch { return []; }
  const out = [];
  for (const riga of testo.split('\n')) {
    if (!riga.trim() || riga.startsWith('#')) continue;
    const [dir, caselle] = riga.split('\t');
    const tutte = String(caselle || '').split(',').map((c) => pulito(c, 40)).filter(Boolean);
    const casella = tutte[0];
    if (!dir || !casella) continue;
    out.push({ cartella: dir.trim().replace(/^~(?=\/|$)/, homedir()).replace(/\/+$/, ''), casella, tutte });
  }
  return out;
}

/** casella del prefisso di cartella più lungo, altrimenti l'owner del doc, altrimenti «?» */
export function casellaDi(v, caselle) {
  let meglio = null;
  for (const c of caselle) {
    if (v.percorso !== c.cartella && !v.percorso.startsWith(c.cartella + '/')) continue;
    if (!meglio || c.cartella.length > meglio.cartella.length) meglio = c;
  }
  const owner = pulito(v.owner, 40);
  // la radice di GL (~/Documents/GL) è assegnata a una casella sola in agenti.tsv, ma contiene doc di tutti:
  // lì l'owner dichiarato nel frontmatter vale più del prefisso (MR_GL_ROOT per i test)
  if (meglio && meglio.cartella === GL_ROOT() && owner) return owner;
  // cartella condivisa da più caselle (app-web, _arch, MR con mr-spike): se l'owner è una di quelle, vale l'owner
  if (meglio && owner && (meglio.tutte || []).includes(owner)) return owner;
  return meglio ? meglio.casella : owner || '?';
}

function GL_ROOT() {
  return (process.env.MR_GL_ROOT || join(homedir(), 'Documents', 'GL')).replace(/\/+$/, '');
}

/** percorso relativo a ~/Documents/GL, altrimenti al repo (repo/percorso) */
export function percorsoBreve(v) {
  if (v.percorso.startsWith(RADICE_GL + '/')) return v.percorso.slice(RADICE_GL.length + 1);
  const i = v.repo ? v.percorso.lastIndexOf(`/${v.repo}/`) : -1;
  return i < 0 ? v.percorso : v.percorso.slice(i + 1);
}

// ---------------------------------------------------------------------------------------------
// id

// nomi con trattino e numero che non sono id (codifiche, standard)
const NON_ID = new Set(['utf', 'sha', 'iso', 'base', 'aes', 'rsa', 'es', 'md']);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const conCifreELettere = (t, cifre, lettere) => (t.match(/\d/g) || []).length >= cifre && (t.match(/[a-z]/g) || []).length >= lettere;

/** il token è un id? ritorna {id, re} (re sul testo, senza distinguere maiuscole) oppure null */
export function riconosciId(token) {
  const t = String(token);
  // #123 e repo#123: non dentro un numero più lungo (#1234)
  let m = t.match(/^((?:[A-Za-z0-9._/-]*[A-Za-z0-9])?)#(\d+)$/);
  if (m) {
    const re = new RegExp(`${m[1] ? `(?<![A-Za-z0-9._-])${escapeRe(m[1])}` : ''}#${m[2]}(?![A-Za-z0-9])`, 'i');
    if (!m[1]) return { id: t, re };
    // 0.6-z51: repo#N trova anche «#N», «PR N» o «repo #N» quando il nome del repo sta nello stesso testo
    // (doc o messaggio): nella posta si scrive raramente «app-web#993» attaccato
    const nome = m[1].split('/').pop();
    return {
      id: t, re,
      reN: new RegExp(`(?:#|(?<![A-Za-z0-9])PR\\s?#?)${m[2]}(?![A-Za-z0-9])`, 'i'),
      reRepo: new RegExp(`(?<![A-Za-z0-9])${escapeRe(nome)}(?![A-Za-z0-9])`, 'i'),
    };
  }
  // ClickUp «CU-…»: vale anche l'id nudo scritto nei doc (o in un link)
  m = t.match(/^cu-([a-z0-9]*\d[a-z0-9]*)$/i);
  if (m) return { id: t, re: new RegExp(`(?<![A-Za-z0-9])${escapeRe(m[1].length >= 6 ? m[1] : t)}(?![A-Za-z0-9])`, 'i') };
  // ClickUp nelle due forme reali
  if (/^86c[a-z0-9]{6}$/.test(t) || (/^\d[a-z0-9]{10}$/.test(t) && conCifreELettere(t, 3, 3))) return { id: t, re: new RegExp(`(?<![A-Za-z0-9])${t}(?![A-Za-z0-9])`, 'i') };
  // sha: uno sha corto vale anche come inizio di quello lungo
  if (/^[0-9a-f]{7,40}$/.test(t) && /\d/.test(t) && /[a-f]/.test(t)) return { id: t, re: new RegExp(`(?<![A-Za-z0-9])${t}[0-9a-f]*(?![A-Za-z0-9])`, 'i') };
  m = t.match(/^([A-Za-z]+)-(\d{2,})$/);
  if (m && !NON_ID.has(m[1].toLowerCase())) return { id: t, re: new RegExp(`(?<![A-Za-z0-9-])${t}(?![A-Za-z0-9])`, 'i') };
  return null;
}

/** gli id di una query e le altre parole: {ids: [{id, re}], resto: [..]} */
export function idDellaQuery(q) {
  const ids = [];
  const resto = [];
  for (const grezzo of String(q).split(/\s+/)) {
    const t = grezzo.replace(/^[([{«"'`<]+|[)\]}»"'`>,;:.!?]+$/g, '');
    if (!t) continue;
    const x = riconosciId(t);
    if (!x) resto.push(t);
    else if (!ids.some((y) => y.id === x.id)) ids.push(x);
  }
  return { ids, resto };
}

// ---------------------------------------------------------------------------------------------
// output corto

// 0.6-z50: i doc sotto _out/ escono come path:riga, senza titolo
// 0.6-z54: «· repo di …» dal registro di arch, solo quando serve (lib/registro.mjs, notaTrova)
const diChi = (v) => (v.registro ? ` · ${v.registro}` : '');
const rigaDoc = (v, i) => (inOut(v.percorso)
  ? `${i + 1}. ${pulito(percorsoBreve(v))}${v.riga ? `:${v.riga}` : ''} (_out, ${v.stato}) · chi: ${v.casella}${diChi(v)}`
  : `${i + 1}. ${pulito(v.titolo, TITOLO_CORTO)} — ${pulito(percorsoBreve(v))}${v.riga ? `:${v.riga}` : ''} (${pulito(v.type) || 'doc'}, ${v.stato}) · chi: ${v.casella}${diChi(v)}`);

/** la query come si riscrive nella shell, con i filtri */
function comandoTutti(argomenti, filtri) {
  const q = argomenti.map((a) => (/[\s#"'`$&|;<>()*?!\\]/.test(a) ? `'${a.replace(/'/g, "'\\''")}'` : a));
  const f = Object.entries(filtri).filter(([, v]) => v).map(([k, v]) => `--${k} ${v}`);
  return pulito(['mr trova', ...q, ...f, '--tutti'].join(' '));
}

/** nota unica in testa: solo se serve, per restare in 5 righe */
function nota(r, parziali) {
  if (r.rinnovo?.errore) return `⚠️ Rinnovo dell'indice fallito: cerco in quello del ${r.indice_del}.`;
  if (r.giorni > 7) return `⚠️ Indice vecchio di ${r.giorni} giorni: \`mr indice --write\`.`;
  if (parziali) return '⚠️ Risultati parziali: nessuno di questi ha tutte le parole.';
  if (r.rinnovo) return `Indice rigenerato: ${r.rinnovo.motivo}.`;
  return null;
}

/** i doc del formato corto: per titolo, poi dal testo; il testo va prima negli stessi casi dell'output lungo */
export function scegliCorti(r, max = MAX_CORTO) {
  const titoli = r.risultati;
  const testo = r.testo?.risultati ?? [];
  let lista = [...titoli, ...testo];
  if (testo.length && (r.testo.frasi.length || r.testo.motivo.startsWith('nessun doc'))) {
    const primi = r.testo.frasi.length ? r.testo.con_frase ?? testo.length : testo.length;
    lista = [...testo.slice(0, primi), ...titoli, ...testo.slice(primi)];
  }
  const visti = new Set();
  return lista.filter((v) => !visti.has(v.percorso) && visti.add(v.percorso)).slice(0, max);
}

/** output di default per parole: al massimo 3 risultati in 5 righe */
export function cortoToMarkdown(r, { argomenti, trovati, max = MAX_CORTO }) {
  const scelti = scegliCorti(r, Math.min(max, MAX_CORTO));
  if (!scelti.length) return 'Nessun doc, né nel titolo né nel testo: prova meno parole, o chiedi alla rubrica della posta.';
  const n = r.parole.length;
  const parziali = n > 1 && scelti.every((v) => (v.riga ? v.parole_nel_testo != null && v.parole_nel_testo < n : v.parole_trovate < n));
  const L = scelti.map(rigaDoc);
  const altri = [...trovati].filter((p) => !scelti.some((v) => v.percorso === p)).length;
  if (altri) L.push(`altri ${altri}: ${comandoTutti(argomenti, r.filtri)}`);
  const x = nota(r, parziali);
  if (x && L.length < RIGHE_MAX) L.unshift(x);
  return L.join('\n');
}

/** output della ricerca per id: path:riga, titolo e casella, mai il testo della riga */
export function idToMarkdown(r, { argomenti, tutti }) {
  const tot = r.testo.risultati;
  if (!tot.length) return `nessun doc contiene ${pulito(r.per_id.join(', '))} (la posta si cerca con --posta)`;
  const scelti = tutti ? tot : tot.slice(0, MAX_ID);
  const L = scelti.map((v) => `${pulito(percorsoBreve(v))}:${v.riga}${inOut(v.percorso) ? '' : ` — ${pulito(v.titolo, TITOLO_CORTO)}`} · chi: ${v.casella}${diChi(v)}`);
  if (tot.length > scelti.length) L.push(`altri ${tot.length - scelti.length}: ${comandoTutti(argomenti, r.filtri)}`);
  const x = nota(r, false);
  if (x) L.unshift(x);
  return L.join('\n');
}
