/**
 * verifica.mjs — verifica automatica delle segnalazioni del giro (0.6-z45).
 *
 * Fa da sola i controlli che prima faceva a mano un subagente (`git show`, `git log`), solo git in sola
 * lettura (gitSicuro, nessun fetch), e dà a ogni segnalazione (un doc) un esito con un motivo breve:
 *   - `probabile vera`: una causa è un commit del repo stesso che toglie o sposta il nome, e l'ultima
 *     modifica del testo del doc è PRIMA di quel commit;
 *   - `probabile falso positivo`: nessuna affermazione ha una causa, oppure il doc è stato modificato nel
 *     testo DOPO la causa per tutte le affermazioni (l'autore l'ha toccato dopo: ha già visto la modifica);
 *   - `da verificare`: ogni altro caso, e il doc forse chiuso (data o cutover/migrazione/richiesta/spec/design
 *     nel nome o nel titolo, ultimo commit del doc più vecchio di 30 giorni rispetto alla causa).
 * L'ultima modifica del doc è quella di `mr date`: i commit di solo frontmatter (testo invariato) non contano.
 * Nessun contenuto esce: solo esito e motivo.
 */

import { gitSicuro } from '../../lib/git-sicuro.mjs';
import { commitsDelFile, soloFrontmatterGit, dateDaCommit } from './date.mjs';

export const ESITI_VERIFICA = ['probabile vera', 'da verificare', 'probabile falso positivo'];
const REGOLE_VUOTE = { sha: [], messaggi: [], errori: [] };
const PAROLE_CHIUSO = /\b(cutover|migrazion[ei]|richiest[ae]|spec|specs|specifiche|design)\b/i;
const DATA_NEL_NOME = /\d{4}-\d{2}-\d{2}/;
const GIORNI_CHIUSO = 30;

/** affermazioni di un testo di segnalazione: [{ hash, date, esterna, spostato }] (hash null se senza causa) */
export function affermazioniDaTesto(testo) {
  const out = [];
  for (const l of String(testo).split('\n')) {
    if (!/^- riga \d+/.test(l)) continue;
    const m = l.match(/causato da ([0-9a-f]{7,40}) (\d{4}-\d{2}-\d{2})(?: \(repo [^)]*\))?/);
    const c = l.match(/: \w+ `([^`]+)`/);
    out.push({
      nome: c ? c[1] : null,
      hash: m ? m[1] : null,
      date: m ? m[2] : null,
      esterna: m ? /\(repo [^)]*\)/.test(m[0]) : false,
      spostato: /\bspostato in\b/.test(l),
    });
  }
  return out;
}

/**
 * il doc ha cambiato le occorrenze del nome dopo il commit della causa? (`git log -S<nome> <causa>..<rev> -- <doc>`)
 * true/false; null se git non risponde (causa di un altro repo, commit non valido)
 */
function nomeToccatoDopo(root, rev, doc, a) {
  if (!a.nome || !a.hash) return null;
  try {
    const out = gitSicuro(root, ['log', '--format=%h', '--max-count=1', `-S${a.nome}`, `${a.hash}..${rev || 'HEAD'}`, '--', doc], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.trim().length > 0;
  } catch {
    return null;
  }
}

function giorni(a, b) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}

/**
 * ultima modifica del testo del doc (data ISO) e flag «chiuso»; null se git non risponde
 * @returns {{ ultima: string|null, titolo: string }}
 */
export function infoDoc(root, rev, doc) {
  let ultima = null;
  try {
    const commits = commitsDelFile(root, rev, doc);
    ultima = dateDaCommit(commits, REGOLE_VUOTE, soloFrontmatterGit(root, commits)).last_updated;
  } catch {
    ultima = null;
  }
  let titolo = '';
  try {
    const t = gitSicuro(root, ['show', `${rev || 'HEAD'}:${doc}`], { encoding: 'utf-8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    titolo = (t.match(/^#\s+(.+)$/m) || [])[1] || '';
  } catch {
    titolo = '';
  }
  return { ultima, titolo };
}

/**
 * esito di una segnalazione
 * @param {{ testo: string, doc: string }} row
 * @param {{ root: string, rev: string }} rd
 * @returns {{ esito: string, motivo: string }}
 */
export function verificaSegnalazione(row, rd) {
  const aff = affermazioniDaTesto(row.testo);
  const conCausa = aff.filter((a) => a.hash);
  if (!aff.length || !conCausa.length) return { esito: 'probabile falso positivo', motivo: 'nessuna affermazione con una causa nel repo' };
  const { ultima, titolo } = infoDoc(rd.root, rd.rev, row.doc);
  if (!ultima) return { esito: 'da verificare', motivo: 'storia del doc non leggibile' };
  const dataCausaMax = conCausa.map((a) => a.date).sort().pop();
  // doc forse chiuso: datato o di un tipo che finisce (cutover, richiesta, spec), fermo da più di 30 giorni prima della causa
  const nome = `${row.doc} ${titolo}`;
  if ((DATA_NEL_NOME.test(nome) || PAROLE_CHIUSO.test(nome)) && giorni(ultima, dataCausaMax) > GIORNI_CHIUSO) {
    return { esito: 'da verificare', motivo: `doc forse chiuso: proporre status done (fermo dal ${ultima}, causa del ${dataCausaMax})` };
  }
  const proprie = conCausa.filter((a) => !a.esterna);
  const prima = proprie.filter((a) => ultima < a.date);
  if (prima.length) {
    return { esito: 'probabile vera', motivo: `${prima.length} affermazioni con causa nel repo del doc, doc fermo dal ${ultima}, prima della causa (${prima[0].date})` };
  }
  // doc modificato dopo la causa: conta solo se ha toccato il nome di ogni affermazione (se l'autore ha
  // ritoccato il doc ma non quel nome, la deriva resta: collaudo del 11/12, 4 doc confermati a mano)
  if (conCausa.length === aff.length && conCausa.every((a) => ultima > a.date)) {
    const toccati = conCausa.map((a) => nomeToccatoDopo(rd.root, rd.rev, row.doc, a));
    if (toccati.every((x) => x === true)) {
      return { esito: 'probabile falso positivo', motivo: `doc aggiornato dopo la causa, sul nome stesso (doc ${ultima}, causa ${dataCausaMax})` };
    }
    return { esito: 'da verificare', motivo: `doc ritoccato dopo la causa (${ultima}), ma non sul nome: la deriva può restare` };
  }
  return { esito: 'da verificare', motivo: `doc ${ultima}, causa ${dataCausaMax}: date non decisive o causa in un altro repo` };
}

/** riga del report per una segnalazione */
export function rigaVerifica(v) {
  return `##### Verifica automatica: ${v.esito} — ${v.motivo}`;
}

/** conteggio per esito di una lista di { verifica } */
export function contaEsiti(list) {
  const c = { 'probabile vera': 0, 'da verificare': 0, 'probabile falso positivo': 0 };
  for (const x of list) if (x.verifica) c[x.verifica.esito]++;
  return c;
}
