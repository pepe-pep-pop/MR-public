/**
 * contratto.mjs — il contratto della riga di comando con chi chiama MR da programma (0.6-z55).
 *
 * Fonte: il punto di contatto tra MR e l'harness degli agenti (bozza di mr del 27/12, corretta da app-agenti e
 * agente-ricerca) e piano 0.7.1, passo 2, approvato da il maintainer il 27/12.
 *
 * - Ogni uscita `--json` ha in testa `formato`: il numero di versione del contratto. Un cambio
 *   incompatibile lo alza e si annuncia nelle note di rilascio.
 * - Codici di uscita: 0 fatto (anche senza risultati, anche troncato); 1 solo con `--fail`;
 *   2 argomenti non validi, path non trovato o ricerca rifiutata (ErroreUso); 3 guasto interno.
 * - `--max-righe <n>`: nessun elenco oltre n voci nel JSON, nessuna uscita testo oltre n righe.
 *   Il JSON tagliato dice `troncato: true`, `mancanti: <voci tolte>`, `motivo: "max-righe"`.
 * - `--timeout <ms>`: oltre il tempo MR si ferma ed esce con 0; il JSON dice `troncato: true`,
 *   `mancanti: null` (numero non noto), `motivo: "timeout"`.
 */

export const FORMATO = 1;
export const MAX_TIMEOUT_MS = 600000;

/** Un errore di chi chiama (argomenti, path, ricerca rifiutata): exit 2, non un guasto di MR. */
export class ErroreUso extends Error {
  constructor(message) {
    super(message);
    this.name = 'ErroreUso';
  }
}

export const eErroreUso = (err) => err instanceof ErroreUso || err?.name === 'ErroreUso';

/** JSON con `formato` in testa */
export function jsonOut(obj) {
  return JSON.stringify({ formato: FORMATO, ...obj }, null, 2);
}

/**
 * Taglia ogni elenco del JSON (a qualunque profondità) a `max` voci. Restituisce { valore, tolte }.
 * Gli oggetti restano interi: si accorciano solo gli array.
 */
export function tagliaElenchi(valore, max) {
  let tolte = 0;
  const giro = (v) => {
    if (Array.isArray(v)) {
      if (v.length > max) tolte += v.length - max;
      return v.slice(0, max).map(giro);
    }
    if (v && typeof v === 'object') {
      const o = {};
      for (const [k, x] of Object.entries(v)) o[k] = giro(x);
      return o;
    }
    return v;
  };
  const out = giro(valore);
  return { valore: out, tolte };
}

/**
 * L'uscita catturata, limitata a `max`: JSON → elenchi tagliati e `troncato`/`mancanti`/`motivo`
 * quando serve; testo → prime `max` righe, l'ultima dice quante ne mancano.
 */
export function limitaUscita(testo, max, json) {
  if (json) {
    let v;
    try { v = JSON.parse(testo); } catch { v = undefined; }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const { valore, tolte } = tagliaElenchi(v, max);
      return JSON.stringify(tolte ? { ...valore, troncato: true, mancanti: tolte, motivo: 'max-righe' } : valore, null, 2);
    }
    return testo;
  }
  const righe = testo.split('\n');
  if (righe.length <= max) return testo;
  const tenute = righe.slice(0, Math.max(max - 1, 0));
  const mancanti = righe.length - tenute.length;
  return [...tenute, `… altre ${mancanti} righe tagliate (--max-righe ${max})`].join('\n');
}

/** L'uscita di un comando fermato da --timeout. */
export function uscitaTimeout({ tool, command, ms, json, riga }) {
  if (json) return JSON.stringify({ formato: FORMATO, tool, command, troncato: true, mancanti: null, motivo: 'timeout', timeout_ms: ms }, null, 2);
  // impact --riga senza --json è per un hook: il silenzio è la risposta
  if (riga) return '';
  return `MR: tempo scaduto dopo ${ms} ms (--timeout), nessun risultato.`;
}

/** L'uscita di un guasto interno con --json (stdout); il messaggio vero va su stderr. */
export function uscitaGuasto({ tool, command }) {
  return JSON.stringify({ formato: FORMATO, tool, command, errore: 'guasto interno di MR' }, null, 2);
}
